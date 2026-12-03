import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { renderHook } from '@testing-library/react';
import { QueryClient } from '@tanstack/react-query';
import { LIVE_THROTTLE_MS, useLiveEvents } from '@/lib/live';
import { onReportSignal } from '@/lib/reportSignals';

/**
 * Live signals refresh the positions at most once every 15 s; a break or the end of a session also refreshes them,
 * because it sends no position (SPEC inv. 80).
 */
class FakeSource {
  static last: FakeSource | null = null;
  static readonly CLOSED = 2;
  readyState = 1;
  onopen: (() => void) | null = null;
  onerror: (() => void) | null = null;
  private readonly listeners = new Map<string, ((e: MessageEvent<string>) => void)[]>();
  constructor(readonly url: string) {
    FakeSource.last = this;
  }
  addEventListener(type: string, fn: (e: MessageEvent<string>) => void): void {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), fn]);
  }
  close(): void {
    this.readyState = FakeSource.CLOSED;
  }
  send(type: string, data: unknown): void {
    const e = new MessageEvent<string>(type, { data: JSON.stringify(data) });
    for (const fn of this.listeners.get(type) ?? []) fn(e);
  }
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('EventSource', FakeSource);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const liveCalls = (spy: { mock: { calls: unknown[][] } }) =>
  spy.mock.calls.filter((c) => JSON.stringify(c[0]) === JSON.stringify({ queryKey: ['live'] }))
    .length;

test('a session signal (break, resume, stop) refreshes the live positions as well as the board', () => {
  const client = new QueryClient();
  const spy = vi.spyOn(client, 'invalidateQueries');
  renderHook(() => useLiveEvents(client, true));
  FakeSource.last!.send('session', { type: 'session', tripId: 't1' });
  expect(spy).toHaveBeenCalledWith({ queryKey: ['board'] });
  vi.advanceTimersByTime(0);
  expect(liveCalls(spy)).toBe(1);
});

test('the map’s own first read counts: the next refresh waits until 15 s after it', () => {
  const client = new QueryClient();
  client.setQueryData(['live'], { samplingSeconds: 300, live: [] });
  const spy = vi.spyOn(client, 'invalidateQueries');
  renderHook(() => useLiveEvents(client, true));
  vi.advanceTimersByTime(5_000);
  FakeSource.last!.send('position', { type: 'position', tripId: 't1' });
  FakeSource.last!.send('session', { type: 'session', tripId: 't1' });
  vi.advanceTimersByTime(LIVE_THROTTLE_MS - 5_000 - 1);
  expect(liveCalls(spy)).toBe(0);
  vi.advanceTimersByTime(1);
  expect(liveCalls(spy), 'one read for both signals').toBe(1);
});

test('a new driver report opens the popup; a take (taken: true) only refreshes the list', () => {
  const client = new QueryClient();
  const spy = vi.spyOn(client, 'invalidateQueries');
  const popped: string[] = [];
  const off = onReportSignal((id) => popped.push(id));
  renderHook(() => useLiveEvents(client, true));
  FakeSource.last!.send('report', { type: 'report', reportId: 'r1' });
  FakeSource.last!.send('report', { type: 'report', reportId: 'r2', taken: true });
  off();
  expect(popped).toEqual(['r1']);
  expect(
    spy.mock.calls.filter((c) => JSON.stringify(c[0]) === '{"queryKey":["reports"]}'),
  ).toHaveLength(2);
});
