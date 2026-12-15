import { test, before, after, describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  enabled,
  startHarness,
  seedCompany,
  login,
  call,
  type Harness,
  type SeedCompany,
} from './harness.js';
import { commessaBody, type CommessaJson } from './commesse-fixtures.js';

/** Планът по часове (SPEC инв. 85): началото на курса, краят, commessa върху шофьор и час. */

const skip = !enabled && 'нужен е TEST_DATABASE_URL към база *_test';

interface PlannedTrip {
  id: string;
  date: string;
  status: string;
  driverId: string | null;
  vehicleId: string | null;
  startMinute: number | null;
  customerId: string | null;
  priceCents: number | null;
  stops: { seq: number; name: string; commessaId: string | null }[];
}

const two = [
  { kind: 'PICKUP', name: 'Carico', address: 'Via Radici 5', city: 'Sassuolo' },
  { kind: 'DELIVERY', name: 'Scarico', address: 'Via Roma 1', city: 'Modena' },
];

describe('планът по часове (М22)', { skip }, () => {
  let h: Harness;
  let A: SeedCompany;
  let B: SeedCompany;
  let disp = '';
  let cA = '';
  let cA2 = '';
  let d1 = '';
  let d2 = '';

  const customer = async (name: string) =>
    (
      (await call(h, 'POST', '/api/v1/customers', { cookie: disp, body: { name, address: 'x' } }))
        .json.customer as { id: string }
    ).id;
  const newCommessa = async (name: string, over: Record<string, unknown> = {}) => {
    const body = commessaBody(cA, over);
    body.stops = [
      { kind: 'PICKUP', name: `${name} carico`, address: 'Via Radici 5', city: 'Sassuolo' },
      { kind: 'DELIVERY', name: `${name} scarico`, address: 'Via Roma 1', city: 'Modena' },
    ];
    const r = await call(h, 'POST', '/api/v1/commesse', { cookie: disp, body });
    assert.equal(r.status, 201, JSON.stringify(r.json));
    return r.json.commessa as CommessaJson;
  };
  const plan = (body: Record<string, unknown>, cookie = disp) =>
    call(h, 'POST', '/api/v1/planning/commesse', { cookie, body });
  const tripOf = (r: { json: Record<string, unknown> }) => r.json.trip as PlannedTrip;
  const dayTrips = (driverId: string | null, date: string) =>
    h.db.trip.count({
      where: { companyId: A.id, driverId, date: new Date(`${date}T00:00:00Z`) },
    });

  before(async () => {
    h = await startHarness();
    A = await seedCompany(h, 'alfa');
    B = await seedCompany(h, 'beta');
    disp = await login(h, A.users.DISPATCHER);
    cA = await customer('Ceramiche');
    cA2 = await customer('Mobilificio');
    d1 = A.drivers[0]!.id;
    d2 = A.drivers[1]!.id;
    const given = await call(h, 'POST', `/api/v1/vehicles/${A.vehicleId}/assignments`, {
      cookie: disp,
      body: { driverId: d1, fromDate: '2026-12-01' },
    });
    assert.equal(given.status, 201, JSON.stringify(given.json));
  });
  after(async () => {
    await h?.close();
  });

  test('85: startMinute — POST, PATCH и в списъка с durationS; извън 0–1439 → 400 и CHECK', async () => {
    const r = await call(h, 'POST', '/api/v1/trips', {
      cookie: disp,
      body: { date: '2026-12-09', driverId: d2, startMinute: 480, stops: two },
    });
    assert.equal(r.status, 201, JSON.stringify(r.json));
    const id = tripOf(r).id;
    assert.equal(tripOf(r).startMinute, 480);
    for (const bad of [1440, -1, 61.5, '08:00']) {
      const p = await call(h, 'PATCH', `/api/v1/trips/${id}`, {
        cookie: disp,
        body: { startMinute: bad },
      });
      assert.equal(p.status, 400, `startMinute ${String(bad)}`);
    }
    const p = await call(h, 'PATCH', `/api/v1/trips/${id}`, {
      cookie: disp,
      body: { startMinute: 615 },
    });
    assert.equal(p.status, 200);
    assert.equal(tripOf(p).startMinute, 615);

    const list = await call(h, 'GET', '/api/v1/trips?from=2026-12-07&to=2026-12-13', {
      cookie: disp,
    });
    const row = (list.json.trips as { id: string; startMinute: number; durationS: number }[]).find(
      (x) => x.id === id,
    );
    assert.equal(row?.startMinute, 615);
    assert.equal(row?.durationS, 7200, 'две спирки без маршрут — 2 ч');

    await h.db.trip.update({ where: { id }, data: { status: 'IN_PROGRESS' } });
    const started = await call(h, 'PATCH', `/api/v1/trips/${id}`, {
      cookie: disp,
      body: { startMinute: null },
    });
    assert.equal(started.status, 200, 'часът е план — сменя се и в започнал курс');
    await assert.rejects(h.db.trip.update({ where: { id }, data: { startMinute: 2000 } }));
  });

  test('85: commessa на шофьор без курс → нов курс с часа, камиона му и предложението за фактурата', async () => {
    const k1 = await newCommessa('K1', { priceCents: 42_000 });
    const r = await plan({
      commessaIds: [k1.id],
      date: '2026-12-10',
      driverId: d1,
      startMinute: 480,
    });
    assert.equal(r.status, 201, JSON.stringify(r.json));
    assert.equal(r.json.created, true);
    const t = tripOf(r);
    assert.equal(t.date.slice(0, 10), '2026-12-10');
    assert.equal(t.driverId, d1);
    assert.equal(t.vehicleId, A.vehicleId, 'камионът по разпределението (инв. 77)');
    assert.equal(t.startMinute, 480);
    assert.equal(t.status, 'PLANNED');
    assert.equal(t.customerId, cA);
    assert.equal(t.priceCents, 42_000);
    assert.deepEqual(
      t.stops.map((s) => [s.seq, s.commessaId]),
      [
        [1, k1.id],
        [2, k1.id],
      ],
    );
    const created = await h.db.auditLog.findFirst({
      where: { companyId: A.id, action: 'trip.create', entityId: t.id },
    });
    assert.deepEqual((created?.meta as { via?: string } | null)?.via, 'planning');
    assert.equal(
      await h.db.auditLog.count({
        where: { companyId: A.id, action: 'trip.commesse.add', entityId: t.id },
      }),
      1,
    );
    // Планът назовава курса без референция по номера на commessa-та — списъкът носи номерата.
    const list = await call(h, 'GET', '/api/v1/trips?date=2026-12-10', { cookie: disp });
    const row = (list.json.trips as { id: string; commesse: unknown }[]).find((x) => x.id === t.id);
    assert.deepEqual(row?.commesse, [{ number: k1.number, year: k1.year }]);
  });

  test('85: втора commessa в същия ден → в същия курс; сборът следва, докато офисът не смени цената', async () => {
    const k2 = await newCommessa('K2', { priceCents: 31_500 });
    const r = await plan({
      commessaIds: [k2.id],
      date: '2026-12-10',
      driverId: d1,
      startMinute: 900,
    });
    assert.equal(r.status, 200, JSON.stringify(r.json));
    assert.equal(r.json.created, false);
    const t = tripOf(r);
    assert.equal(await dayTrips(d1, '2026-12-10'), 1);
    assert.equal(t.startMinute, 480, 'часът на курса остава');
    assert.equal(t.priceCents, 73_500);
    assert.deepEqual(
      t.stops.map((s) => s.seq),
      [1, 2, 3, 4],
    );

    const edited = await call(h, 'PATCH', `/api/v1/trips/${t.id}`, {
      cookie: disp,
      body: { priceCents: 80_000 },
    });
    assert.equal(edited.status, 200);
    const k3 = await newCommessa('K3', { priceCents: 10_000 });
    const again = await plan({
      commessaIds: [k3.id],
      date: '2026-12-10',
      driverId: d1,
      startMinute: 480,
    });
    assert.equal(again.status, 200);
    assert.equal(tripOf(again).priceCents, 80_000, 'сменената от офиса цена не се пипа');

    const other = await newCommessa('Altro', { customerId: cA2 });
    const mixed = await plan({
      commessaIds: [other.id],
      date: '2026-12-10',
      driverId: d1,
      startMinute: 480,
    });
    assert.equal(mixed.status, 200);
    assert.equal(tripOf(mixed).customerId, cA, 'възложителят също не се пипа след смяна');
  });

  test('85: часът избира курса, чийто интервал го съдържа; без час — получава подадения', async () => {
    const mk = async (startMinute: number | null) =>
      tripOf(
        await call(h, 'POST', '/api/v1/trips', {
          cookie: disp,
          body: { date: '2026-12-11', driverId: d2, startMinute, stops: two },
        }),
      ).id;
    const morning = await mk(360);
    const afternoon = await mk(840);
    const late = await plan({
      commessaIds: [(await newCommessa('Tardi')).id],
      date: '2026-12-11',
      driverId: d2,
      startMinute: 900,
    });
    assert.equal(tripOf(late).id, afternoon, '15:00 е в 14:00–16:00');
    const noon = await plan({
      commessaIds: [(await newCommessa('Mezzogiorno')).id],
      date: '2026-12-11',
      driverId: d2,
      startMinute: 720,
    });
    assert.equal(tripOf(noon).id, morning, '12:00 не е в нито един — най-ранният');

    const loose = tripOf(
      await call(h, 'POST', '/api/v1/trips', {
        cookie: disp,
        body: { date: '2026-12-15', driverId: d2, stops: two },
      }),
    ).id;
    const placed = await plan({
      commessaIds: [(await newCommessa('Senza ora')).id],
      date: '2026-12-15',
      driverId: d2,
      startMinute: 540,
    });
    assert.equal(tripOf(placed).id, loose);
    assert.equal(tripOf(placed).startMinute, 540);
  });

  test('85: започнал курс не приема — нов курс; „Da assegnare“ — винаги нов курс без камион', async () => {
    await h.db.trip.updateMany({
      where: { companyId: A.id, driverId: d1, date: new Date('2026-12-10T00:00:00Z') },
      data: { status: 'IN_PROGRESS' },
    });
    const r = await plan({
      commessaIds: [(await newCommessa('Dopo')).id],
      date: '2026-12-10',
      driverId: d1,
      startMinute: 1020,
    });
    assert.equal(r.status, 201);
    assert.equal(await dayTrips(d1, '2026-12-10'), 2);

    const loose = [];
    for (const name of ['Libera 1', 'Libera 2']) {
      const x = await plan({
        commessaIds: [(await newCommessa(name)).id],
        date: '2026-12-10',
        driverId: null,
        startMinute: null,
      });
      assert.equal(x.status, 201);
      assert.equal(tripOf(x).driverId, null);
      assert.equal(tripOf(x).vehicleId, null);
      assert.equal(tripOf(x).startMinute, null);
      loose.push(tripOf(x).id);
    }
    assert.notEqual(loose[0], loose[1]);
  });

  test('85: шофьор без камион по разпределението → курс без камион', async () => {
    const r = await plan({
      commessaIds: [(await newCommessa('Senza mezzo')).id],
      date: '2026-12-16',
      driverId: d2,
      startMinute: 300,
    });
    assert.equal(r.status, 201);
    assert.equal(tripOf(r).vehicleId, null);
  });

  test('85: два едновременни пуска за същия шофьор и ден → един курс', async () => {
    const [ka, kb] = [await newCommessa('Pari'), await newCommessa('Dispari')];
    const both = await Promise.all([
      plan({ commessaIds: [ka.id], date: '2026-12-12', driverId: d2, startMinute: 480 }),
      plan({ commessaIds: [kb.id], date: '2026-12-12', driverId: d2, startMinute: 600 }),
    ]);
    assert.deepEqual(both.map((x) => x.status).sort(), [200, 201]);
    assert.equal(tripOf(both[0]!).id, tripOf(both[1]!).id);
    assert.equal(await dayTrips(d2, '2026-12-12'), 1);
  });

  test('85: грешка не записва нищо; роли, чужд шофьор, непознато поле', async () => {
    const taken = await newCommessa('Presa');
    assert.equal(
      (await plan({ commessaIds: [taken.id], date: '2026-12-13', driverId: null, startMinute: 0 }))
        .status,
      201,
    );
    const free = await newCommessa('Libera');
    const before = await h.db.trip.count({ where: { companyId: A.id } });
    const clash = await plan({
      commessaIds: [free.id, taken.id],
      date: '2026-12-14',
      driverId: d1,
      startMinute: 480,
    });
    assert.equal(clash.status, 409);
    assert.equal(clash.json.error, 'COMMESSA_TAKEN');
    assert.equal(await h.db.trip.count({ where: { companyId: A.id } }), before, 'без нов курс');
    assert.equal(
      (await h.db.commessa.findUniqueOrThrow({ where: { id: free.id } })).tripId,
      null,
      'и първата остава свободна',
    );

    const ok = { commessaIds: [free.id], date: '2026-12-14', driverId: d1, startMinute: 480 };
    const viewer = await login(h, A.users.VIEWER);
    assert.equal((await plan(ok, viewer)).status, 403);
    assert.equal((await plan({ ...ok, driverId: B.drivers[0]!.id })).status, 404);
    const dispB = await login(h, B.users.DISPATCHER);
    assert.equal((await plan({ ...ok, driverId: null }, dispB)).status, 404, 'чужда commessa');
    assert.equal((await plan({ ...ok, extra: 1 })).status, 400);
    assert.equal((await plan({ ...ok, startMinute: 1440 })).status, 400);
    assert.equal((await plan({ ...ok, commessaIds: [] })).status, 400);
    assert.equal((await plan({ ...ok, commessaIds: [free.id, free.id] })).status, 400);
    assert.equal((await plan({ ...ok, date: '14/12/2026' })).status, 400);
    assert.equal(await h.db.trip.count({ where: { companyId: A.id } }), before);
  });
});
