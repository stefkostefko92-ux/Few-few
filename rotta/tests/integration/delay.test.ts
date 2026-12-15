import { test, before, after, describe } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import {
  enabled,
  startHarness,
  seedCompany,
  login,
  call,
  activateDevice,
  createTrip,
  type DeviceTokens,
  type Harness,
  type SeedCompany,
} from './harness.js';

/** Сигнал „закъснение“ от шофьора (SPEC инв. 57). */

const skip = !enabled && 'нужен е TEST_DATABASE_URL към база *_test';

interface OpResult {
  opId: string;
  status: string;
}

describe('закъснение (М6)', { skip }, () => {
  let h: Harness;
  let A: SeedCompany;
  let disp: string;
  let dev: DeviceTokens;
  let other: DeviceTokens;
  let driverId: string;

  before(async () => {
    h = await startHarness();
    A = await seedCompany(h, 'alfa');
    disp = await login(h, A.users.DISPATCHER);
    driverId = A.drivers[0]!.id;
    dev = await activateDevice(h, disp, driverId);
    other = await activateDevice(h, disp, A.drivers[1]!.id);
  });
  after(async () => {
    await h?.close();
  });

  const sync = (d: DeviceTokens, ops: unknown[]) =>
    call(h, 'POST', '/api/driver/v1/sync', { bearer: d.accessToken, origin: null, body: { ops } });
  const delay = (stopId: string, over: Record<string, unknown> = {}) => ({
    opId: randomUUID(),
    type: 'STOP_DELAY',
    stopId,
    reason: 'TRAFFIC',
    minutes: 40,
    note: 'Coda in A14 dopo Imola',
    reportedAt: '2026-12-02T07:10:00.000Z',
    ...over,
  });

  test('57: сигналът се записва веднъж, с ETA = час + минути, и влиза в одита', async () => {
    const t = await createTrip(h, disp, driverId);
    const op = delay(t.stopIds[1]!);
    const r = await sync(dev, [op]);
    assert.equal(r.status, 200, JSON.stringify(r.json));
    assert.equal((r.json.results as OpResult[])[0]!.status, 'APPLIED');
    const again = await sync(dev, [op]);
    assert.equal((again.json.results as OpResult[])[0]!.status, 'APPLIED');
    const stop = await h.db.stop.findUniqueOrThrow({ where: { id: t.stopIds[1]! } });
    assert.equal(stop.delayReason, 'TRAFFIC');
    assert.equal(stop.delayNote, 'Coda in A14 dopo Imola');
    assert.equal(stop.delayEtaAt?.toISOString(), '2026-12-02T07:50:00.000Z');
    assert.equal(
      await h.db.auditLog.count({ where: { action: 'stop.delay', entityId: stop.id } }),
      1,
      'повторът по opId не пише втори ред',
    );

    // A newer signal replaces the last one.
    await sync(dev, [delay(t.stopIds[1]!, { reason: 'CUSTOMER', minutes: 15, note: undefined })]);
    const newer = await h.db.stop.findUniqueOrThrow({ where: { id: t.stopIds[1]! } });
    assert.equal(newer.delayReason, 'CUSTOMER');
    assert.equal(newer.delayNote, null);
    assert.equal(newer.delayEtaAt?.toISOString(), '2026-12-02T07:25:00.000Z');
  });

  test('57: приключена спирка → CONFLICT, чужда → NOT_FOUND, лош вход → 400, бъдеще → часът на сървъра', async () => {
    const t = await createTrip(h, disp, driverId);
    await sync(dev, [
      {
        opId: randomUUID(),
        type: 'STOP_COMPLETE',
        stopId: t.stopIds[0],
        completedAt: new Date().toISOString(),
      },
    ]);
    const closed = await sync(dev, [delay(t.stopIds[0]!)]);
    assert.equal((closed.json.results as OpResult[])[0]!.status, 'CONFLICT');
    const foreign = await sync(other, [delay(t.stopIds[1]!)]);
    assert.equal((foreign.json.results as OpResult[])[0]!.status, 'NOT_FOUND');
    for (const bad of [
      { minutes: 3 },
      { minutes: 601 },
      { reason: 'ALIENS' },
      { note: 'x'.repeat(501) },
    ]) {
      const r = await sync(dev, [delay(t.stopIds[1]!, bad)]);
      assert.equal(r.status, 400, JSON.stringify(bad));
    }
    const future = new Date(Date.now() + 3_600_000).toISOString();
    await sync(dev, [delay(t.stopIds[1]!, { reportedAt: future, minutes: 10 })]);
    const stop = await h.db.stop.findUniqueOrThrow({ where: { id: t.stopIds[1]! } });
    assert.ok(
      stop.delayEtaAt!.getTime() <= Date.now() + 10 * 60_000 + 1000,
      'без бъдещ час от телефона',
    );
  });

  test('57: таблото показва сигнала на чакащата спирка; линкът за клиента — само ETA и delayed', async () => {
    const t = await createTrip(h, disp, driverId);
    await sync(dev, [delay(t.stopIds[1]!, { reportedAt: new Date().toISOString(), minutes: 120 })]);
    const board = await call(h, 'GET', '/api/v1/board?date=2026-12-02', { cookie: disp });
    assert.equal(board.status, 200);
    const trips = board.json.trips as { id: string; stops: { id: string; delay: unknown }[] }[];
    const s = trips.find((x) => x.id === t.tripId)!.stops.find((x) => x.id === t.stopIds[1]);
    assert.deepEqual(Object.keys(s!.delay as object).sort(), ['at', 'etaAt', 'note', 'reason']);
    assert.equal((s!.delay as { reason: string }).reason, 'TRAFFIC');

    const l = await call(h, 'POST', `/api/v1/trips/${t.tripId}/tracking-link`, { cookie: disp });
    const token = String(l.json.token);
    const pub = await call(h, 'GET', `/t/${token}`, { origin: null });
    assert.equal(pub.status, 200);
    const text = JSON.stringify(pub.json);
    assert.ok(!text.includes('TRAFFIC') && !text.includes('Coda'), 'без причина и бележка');
    const stop = (pub.json.stops as { seq: number; eta: string | null; delayed: boolean }[])[1]!;
    assert.equal(stop.delayed, true);
    assert.ok(Date.parse(stop.eta!) >= Date.now() + 119 * 60_000, 'ETA след закъснението');
  });
});
