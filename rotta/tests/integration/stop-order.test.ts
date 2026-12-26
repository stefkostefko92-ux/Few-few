import { test, before, after, describe } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import {
  enabled,
  startHarness,
  seedCompany,
  login,
  call,
  createTrip,
  type Harness,
  type SeedCompany,
} from './harness.js';

/** Редът на спирките (SPEC инв. 99): предложение без запис, задължителният ред, прозорците, грешките. */

const skip = !enabled && 'нужен е TEST_DATABASE_URL към база *_test';

interface Cost {
  distanceM: number;
  durationS: number;
  lateStops: number;
  lateS: number;
}
interface Plan {
  changed: boolean;
  order: string[];
  before: Cost | null;
  after: Cost | null;
  precedenceFixed: boolean;
  windows: boolean;
  start: string;
  end: string;
}

describe('редът на спирките (М35)', { skip }, () => {
  let h: Harness;
  let A: SeedCompany;
  let disp = '';
  let tables = 0;
  let close: () => Promise<void> = async () => undefined;

  before(async () => {
    // Фалшив OSRM: точките са на права по дължината; 0,1° = 10 km = 10 минути. lng 99 — без път.
    const server = createServer((req, res) => {
      tables++;
      const coords = (req.url ?? '').split('?')[0]!.split('/').at(-1)!.split(';');
      const xs = coords.map((c) => Number(c.split(',')[0]));
      const cell = (k: number) =>
        xs.map((a) =>
          xs.map((b) => (a === 99 || b === 99 ? (a === b ? 0 : null) : Math.abs(a - b) * k)),
        );
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ code: 'Ok', durations: cell(6_000), distances: cell(100_000) }));
    });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()));
    const { port } = server.address() as AddressInfo;
    close = () => new Promise<void>((r) => server.close(() => r()));
    h = await startHarness({ routing: { osrmUrl: `http://127.0.0.1:${port}`, geocoder: null } });
    A = await seedCompany(h, 'alfa');
    disp = await login(h, A.users.DISPATCHER);
  });
  after(async () => {
    await h?.close();
    await close();
  });

  /** Курс с товарене и разтоварвания по дължината `xs` (в този ред). */
  async function trip(xs: number[]) {
    const { tripId, stopIds } = await createTrip(h, disp, A.drivers[0]!.id, xs.length);
    for (const [i, id] of stopIds.entries()) {
      await h.db.stop.update({ where: { id }, data: { lat: 44.5, lng: xs[i]! } });
    }
    return { tripId, stopIds };
  }
  const optimize = (tripId: string, body: Record<string, unknown> = {}, cookie = disp) =>
    call(h, 'POST', `/api/v1/trips/${tripId}/optimize`, { cookie, body });

  test('99: a proposal only — nothing is written; the pickup stays first, the deliveries run straight', async () => {
    // Товарене в 10,0; разтоварвания в 10,5 · 10,1 · 10,3.
    const { tripId, stopIds } = await trip([10, 10.5, 10.1, 10.3]);
    const viewer = await login(h, A.users.VIEWER);
    assert.equal((await optimize(tripId, {}, viewer)).status, 403);
    const before = await h.db.stop.findMany({ where: { tripId }, orderBy: { seq: 'asc' } });
    const r = await optimize(tripId);
    assert.equal(r.status, 200, JSON.stringify(r.json));
    const plan = r.json.plan as Plan;
    assert.equal(plan.changed, true);
    assert.deepEqual(plan.order, [stopIds[0], stopIds[2], stopIds[3], stopIds[1]]);
    assert.equal(plan.after!.distanceM, 50_000);
    assert.equal(plan.before!.distanceM, 50_000 + 40_000 + 20_000);
    assert.equal(plan.windows, false, 'no start time — no windows');
    assert.equal(plan.start, 'FREE');
    assert.equal(plan.end, 'FREE');
    const after = await h.db.stop.findMany({ where: { tripId }, orderBy: { seq: 'asc' } });
    assert.deepEqual(
      after.map((s) => [s.id, s.seq, s.version]),
      before.map((s) => [s.id, s.seq, s.version]),
      'the stops are untouched',
    );
    const foreign = await call(h, 'POST', `/api/v1/trips/${tripId}/optimize`, {
      cookie: await login(h, (await seedCompany(h, 'beta')).users.DISPATCHER),
      body: {},
    });
    assert.equal(foreign.status, 404);
  });

  test('99: the order from the editor is the “before”; a different set of stops → STOPS_CHANGED', async () => {
    const { tripId, stopIds } = await trip([10, 10.1, 10.2]);
    const same = await optimize(tripId, { order: stopIds });
    assert.equal((same.json.plan as Plan).changed, false);
    const shuffled = await optimize(tripId, { order: [stopIds[0], stopIds[2], stopIds[1]] });
    const plan = shuffled.json.plan as Plan;
    assert.equal(plan.changed, true);
    assert.deepEqual(plan.order, stopIds);
    const missing = await optimize(tripId, { order: [stopIds[0], stopIds[1]] });
    assert.equal(missing.status, 409);
    assert.equal(missing.json.error, 'STOPS_CHANGED');
  });

  test('99: done stops stay first and the run starts at the last one; the return to base is the end', async () => {
    const { tripId, stopIds } = await trip([10, 10.6, 10.2, 10.4]);
    await h.db.stop.update({
      where: { id: stopIds[0]! },
      data: { status: 'DONE', completedAt: new Date(Date.now() - 3_600_000) },
    });
    await h.db.stop.update({
      where: { id: stopIds[1]! },
      data: { status: 'DONE', completedAt: new Date() },
    });
    await h.db.stop.create({
      data: {
        companyId: A.id,
        tripId,
        seq: 99,
        kind: 'RETURN',
        name: 'Sede',
        address: 'Via Emilia 1',
        lat: 44.5,
        lng: 10,
      },
    });
    const r = await optimize(tripId);
    assert.equal(r.status, 200, JSON.stringify(r.json));
    const plan = r.json.plan as Plan;
    assert.equal(plan.start, 'LAST_DONE');
    assert.equal(plan.end, 'DEPOT');
    // Приключените стоят на местата си (10,0 и 10,6), после от 10,6 надолу към базата в 10,0.
    assert.deepEqual(plan.order, [stopIds[0], stopIds[1], stopIds[3], stopIds[2]]);
  });

  test('99: done stops keep their place; saving the proposal leaves every seq unique', async () => {
    // Товарене 10,0 (приключено); разтоварвания 10,6 · 10,2 (приключено, последно) · 10,3. Краят е свободен.
    const { tripId, stopIds } = await trip([10, 10.6, 10.2, 10.3]);
    await h.db.stop.update({
      where: { id: stopIds[0]! },
      data: { status: 'DONE', completedAt: new Date(Date.now() - 3_600_000) },
    });
    await h.db.stop.update({
      where: { id: stopIds[2]! },
      data: { status: 'DONE', completedAt: new Date() },
    });
    const plan = (await optimize(tripId)).json.plan as Plan;
    assert.equal(plan.start, 'LAST_DONE');
    // От 10,2: първо 10,3, после 10,6 — в местата на чакащите, приключените стоят където са.
    assert.deepEqual(plan.order, [stopIds[0], stopIds[3], stopIds[2], stopIds[1]]);
    const stops = await h.db.stop.findMany({ where: { tripId } });
    const byId = new Map(stops.map((s) => [s.id, s]));
    // Както редакторът: само чакащите, `seq` е мястото в целия списък.
    const saved = await call(h, 'PUT', `/api/v1/trips/${tripId}`, {
      cookie: disp,
      body: {
        date: '2026-12-02',
        driverId: A.drivers[0]!.id,
        stops: plan.order.flatMap((id, i) => {
          const s = byId.get(id)!;
          return s.status === 'PENDING'
            ? [{ id, kind: s.kind, name: s.name, address: s.address, seq: i + 1 }]
            : [];
        }),
      },
    });
    assert.equal(saved.status, 200, JSON.stringify(saved.json));
    const after = await h.db.stop.findMany({ where: { tripId }, orderBy: { seq: 'asc' } });
    assert.equal(new Set(after.map((s) => s.seq)).size, after.length, 'no two stops share a seq');
    assert.deepEqual(
      after.map((s) => s.id),
      plan.order,
    );
    const again = (await optimize(tripId)).json.plan as Plan;
    assert.equal(again.changed, false, 'the saved order is already the proposal');
  });

  test('99: windows count once the start is known — a deadline beats the km', async () => {
    const { tripId, stopIds } = await trip([10, 10.1, 10.6]);
    await h.db.trip.update({ where: { id: tripId }, data: { startMinute: 8 * 60 } });
    // Начало 08:00 в Рим (2026-12-02, UTC+1), престой 30 мин., време × 1,15. Спирката в 10,6 е до 09:50:
    // направо — в 09:39; през 10,1 — в 10:09.
    await h.db.stop.update({
      where: { id: stopIds[2]! },
      data: { windowTo: new Date('2026-12-02T08:50:00Z') },
    });
    const plan = (await optimize(tripId)).json.plan as Plan;
    assert.equal(plan.windows, true);
    assert.deepEqual(plan.order, [stopIds[0], stopIds[2], stopIds[1]]);
    assert.equal(plan.after!.lateStops, 0);
    assert.equal(plan.before!.lateStops, 1);
  });

  test('99: missing coordinates, no road, a closed trip and too few stops', async () => {
    const a = await trip([10, 10.1, 10.2]);
    await h.db.stop.update({ where: { id: a.stopIds[2]! }, data: { lat: null, lng: null } });
    const noCoords = await optimize(a.tripId);
    assert.equal(noCoords.status, 409);
    assert.deepEqual(noCoords.json, { error: 'NO_COORDS', count: 1 });

    const b = await trip([10, 99, 10.2]);
    const noRoad = await optimize(b.tripId);
    assert.equal(noRoad.status, 409);
    assert.equal(noRoad.json.error, 'NO_ROUTE');

    await h.db.trip.update({ where: { id: b.tripId }, data: { status: 'CANCELLED' } });
    assert.equal((await optimize(b.tripId)).json.error, 'TRIP_CLOSED');

    const c = await trip([10, 10.1]);
    await h.db.stop.update({
      where: { id: c.stopIds[0]! },
      data: { status: 'DONE', completedAt: new Date() },
    });
    const seen = tables;
    const one = (await optimize(c.tripId)).json.plan as Plan;
    assert.equal(one.changed, false);
    assert.equal(one.before, null);
    assert.equal(tables, seen, 'one stop to move — OSRM is not asked');
  });

  test('99: at most 20 proposals a minute per person → 429 RATE_LIMITED', async () => {
    const manager = await login(h, A.users.MANAGER);
    const { tripId } = await trip([10, 10.1]);
    for (let i = 0; i < 20; i++) {
      assert.equal((await optimize(tripId, {}, manager)).status, 200, `call ${i + 1}`);
    }
    const over = await optimize(tripId, {}, manager);
    assert.equal(over.status, 429);
    assert.equal(over.json.error, 'RATE_LIMITED');
    assert.equal((await optimize(tripId)).status, 200, 'another person is not slowed down');
  });
});
