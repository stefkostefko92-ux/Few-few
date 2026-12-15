import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { TrackSample } from '../src/domain/track.js';
import { buildTrackView } from '../src/services/track-view.js';

/**
 * Реконструкцията на пътя (SPEC инв. 83) има общ срок и спира с връзката на клиента; OSRM не може да пренасочи
 * координатите към друг адрес.
 */

const T0 = Date.parse('2026-12-03T08:00:00Z');
const samples: TrackSample[] = [0, 1, 2].map((i) => ({
  sessionId: 'S1',
  recordedAt: new Date(T0 + i * 300_000),
  lat: 44.5,
  lng: 11.3 + i * 0.0013,
}));

async function serve(handler: Parameters<typeof createServer>[1]): Promise<{
  url: string;
  hits: () => number;
  close: () => Promise<void>;
}> {
  let hits = 0;
  const server: Server = createServer((req, res) => {
    hits += 1;
    handler?.(req, res);
  });
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok));
  const { port } = server.address() as AddressInfo;
  return {
    url: `http://127.0.0.1:${port}`,
    hits: () => hits,
    close: () =>
      new Promise<void>((ok) => {
        server.closeAllConnections();
        server.close(() => ok());
      }),
  };
}

const input = (osrmUrl: string, extra: Partial<Parameters<typeof buildTrackView>[0]> = {}) => ({
  samples,
  breaks: [],
  samplingSeconds: 300,
  reconstruct: true,
  osrmUrl,
  ...extra,
});

test('83: OSRM, който пренасочва, не получава втори адрес — правите линии', async () => {
  const elsewhere = await serve((_req, res) => res.end('{}'));
  const osrm = await serve((_req, res) => {
    res.writeHead(302, { location: `${elsewhere.url}/route/v1/driving/x` });
    res.end();
  });
  try {
    const view = await buildTrackView(input(osrm.url));
    assert.equal(view.reconstruction, 'unavailable');
    assert.equal(osrm.hits(), 1);
    assert.equal(elsewhere.hits(), 0, 'координатите не стигат до адреса от пренасочването');
    assert.equal(view.segments.length, 1);
    assert.equal(view.segments[0]!.kind, 'straight');
  } finally {
    await Promise.all([osrm.close(), elsewhere.close()]);
  }
});

test('83: бавен OSRM — общият срок връща правите линии, без да чака отделните заявки', async () => {
  const osrm = await serve(() => {
    // не отговаря никога
  });
  try {
    const started = Date.now();
    const view = await buildTrackView(input(osrm.url, { deadlineMs: 200 }));
    assert.equal(view.reconstruction, 'unavailable');
    assert.ok(Date.now() - started < 3_000, 'общият срок, не 10 s на заявка');
  } finally {
    await osrm.close();
  }
});

test('83: клиентът е затворил връзката — OSRM не се пита', async () => {
  const osrm = await serve((_req, res) => res.end('{}'));
  try {
    const view = await buildTrackView(input(osrm.url, { signal: AbortSignal.abort() }));
    assert.equal(view.reconstruction, 'unavailable');
    assert.equal(osrm.hits(), 0);
  } finally {
    await osrm.close();
  }
});
