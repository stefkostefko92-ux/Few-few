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
  type Harness,
  type SeedCompany,
} from './harness.js';
import { commessaBody, type CommessaJson } from './commesse-fixtures.js';

/** „Rientro in sede“ (SPEC инв. 89): адресът на базата, последната спирка, приключването и какво не я вижда. */

const skip = !enabled && 'нужен е TEST_DATABASE_URL към база *_test';

interface TripStop {
  id: string;
  seq: number;
  kind: string;
  name: string;
  address: string;
  city: string | null;
  customerId: string | null;
  status: string;
}
interface TripJson {
  id: string;
  status: string;
  stops: TripStop[];
}

const two = [
  { kind: 'PICKUP', name: 'Ceramiche', address: 'Via Radici 5', city: 'Sassuolo' },
  { kind: 'DELIVERY', name: 'Rossi', address: 'Via Roma 1', city: 'Modena' },
];
const depot = {
  address: 'Via dell’Industria 12',
  postalCode: '40138',
  city: 'Bologna',
  province: 'BO',
  country: 'IT',
};

describe('Rientro in sede (М26)', { skip }, () => {
  let h: Harness;
  let A: SeedCompany;
  let B: SeedCompany;
  let admin = '';
  let disp = '';
  let customerId = '';

  const tripOf = (r: { json: Record<string, unknown> }) => r.json.trip as TripJson;
  const kinds = (t: TripJson) => [...t.stops].sort((a, b) => a.seq - b.seq).map((s) => s.kind);
  const lastOf = (t: TripJson) => [...t.stops].sort((a, b) => a.seq - b.seq).at(-1)!;
  const setDepot = (body: Record<string, unknown>, cookie = admin) =>
    call(h, 'PUT', '/api/v1/company-depot', { cookie, body });
  const newTrip = (body: Record<string, unknown> = {}) =>
    call(h, 'POST', '/api/v1/trips', {
      cookie: disp,
      body: { date: '2026-12-10', stops: two, ...body },
    });
  const getTrip = async (id: string) =>
    tripOf(await call(h, 'GET', `/api/v1/trips/${id}`, { cookie: disp }));
  const newCommessa = async () => {
    const r = await call(h, 'POST', '/api/v1/commesse', {
      cookie: disp,
      body: commessaBody(customerId, { reference: `R-${randomUUID().slice(0, 6)}` }),
    });
    assert.equal(r.status, 201, JSON.stringify(r.json));
    return r.json.commessa as CommessaJson;
  };

  before(async () => {
    h = await startHarness();
    A = await seedCompany(h, 'alfa');
    B = await seedCompany(h, 'beta');
    admin = await login(h, A.users.ADMIN);
    disp = await login(h, A.users.DISPATCHER);
    const c = await call(h, 'POST', '/api/v1/customers', {
      cookie: disp,
      body: { name: 'Ceramiche Sassuolo', address: 'Via Radici 5' },
    });
    customerId = (c.json.customer as { id: string }).id;
  });
  after(async () => {
    await h?.close();
  });

  test('89: адресът на базата — четат всички, пише ADMIN+, с проверка и одит', async () => {
    const viewer = await login(h, A.users.VIEWER);
    const empty = await call(h, 'GET', '/api/v1/company-depot', { cookie: viewer });
    assert.equal(empty.status, 200, JSON.stringify(empty.json));
    assert.deepEqual(empty.json.depot, {
      address: null,
      postalCode: null,
      city: null,
      province: null,
      country: 'IT',
      autoReturn: false,
    });
    assert.equal((await setDepot(depot, disp)).status, 403, 'DISPATCHER не пише');
    assert.equal((await setDepot(depot, await login(h, A.users.MANAGER))).status, 403);

    const wrong = await setDepot({ ...depot, postalCode: '4013', province: 'Bologna' });
    assert.equal(wrong.status, 400);
    assert.deepEqual(
      [...new Set((wrong.json.issues as string[]).map((i) => i.split(':')[0]))].sort(),
      ['postalCode', 'province'],
    );
    const noAddress = await setDepot({ address: null, autoReturn: true });
    assert.equal(noAddress.status, 422);
    assert.equal(noAddress.json.error, 'DEPOT_MISSING', 'без адрес няма автоматично връщане');

    const ok = await setDepot({ ...depot, autoReturn: false });
    assert.equal(ok.status, 200, JSON.stringify(ok.json));
    assert.deepEqual(ok.json.depot, { ...depot, autoReturn: false });
    assert.equal(
      await h.db.auditLog.count({ where: { companyId: A.id, action: 'company.depot' } }),
      1,
    );
    const other = await call(h, 'GET', '/api/v1/company-depot', {
      cookie: await login(h, B.users.VIEWER),
    });
    assert.equal(other.json.depot && (other.json.depot as { address: unknown }).address, null);
  });

  test('89: POST /trips — флагът, autoReturn и DEPOT_MISSING; видът RETURN от клиента → 400', async () => {
    await setDepot({ ...depot, autoReturn: false });
    const off = await newTrip();
    assert.equal(off.status, 201, JSON.stringify(off.json));
    assert.deepEqual(kinds(tripOf(off)), ['PICKUP', 'DELIVERY'], 'autoReturn е изключен');

    const asked = await newTrip({ returnToBase: true });
    assert.equal(asked.status, 201, JSON.stringify(asked.json));
    assert.deepEqual(kinds(tripOf(asked)), ['PICKUP', 'DELIVERY', 'RETURN']);
    const home = lastOf(tripOf(asked));
    assert.equal(home.name, 'Trasporti alfa');
    assert.equal(home.address, depot.address);
    assert.equal(home.city, 'Bologna');
    assert.equal(home.customerId, null);

    await setDepot({ ...depot, autoReturn: true });
    assert.deepEqual(kinds(tripOf(await newTrip())), ['PICKUP', 'DELIVERY', 'RETURN']);
    assert.deepEqual(
      kinds(tripOf(await newTrip({ returnToBase: false }))),
      ['PICKUP', 'DELIVERY'],
      'изричното „не“ важи',
    );

    const hand = await newTrip({
      stops: [...two, { kind: 'RETURN', name: 'Casa', address: 'Via X 1' }],
    });
    assert.equal(hand.status, 400, 'Rientro не се пише като вид');

    await h.db.company.update({ where: { id: A.id }, data: { depotAddress: null } });
    const missing = await newTrip({ returnToBase: true });
    assert.equal(missing.status, 422);
    assert.equal(missing.json.error, 'DEPOT_MISSING');
    assert.deepEqual(
      kinds(tripOf(await newTrip())),
      ['PICKUP', 'DELIVERY'],
      'autoReturn без адрес — без Rientro',
    );
    await setDepot({ ...depot, autoReturn: true });
  });

  test('89: Rientro остава последна — нова спирка, commesse, запис от редактора', async () => {
    await setDepot({ ...depot, autoReturn: true });
    const t = tripOf(await newTrip());
    const add = await call(h, 'POST', `/api/v1/trips/${t.id}/stops`, {
      cookie: disp,
      body: { kind: 'DELIVERY', name: 'Bianchi', address: 'Via Po 2', city: 'Reggio Emilia' },
    });
    assert.equal(add.status, 201, JSON.stringify(add.json));
    assert.deepEqual(kinds(await getTrip(t.id)), ['PICKUP', 'DELIVERY', 'DELIVERY', 'RETURN']);

    const k = await newCommessa();
    const withK = await call(h, 'POST', `/api/v1/trips/${t.id}/commesse`, {
      cookie: disp,
      body: { commessaIds: [k.id] },
    });
    assert.equal(withK.status, 200, JSON.stringify(withK.json));
    assert.equal(lastOf(tripOf(withK)).kind, 'RETURN');
    assert.equal(tripOf(withK).stops.filter((s) => s.kind === 'RETURN').length, 1);

    const now = await getTrip(t.id);
    const keep = [...now.stops]
      .filter((s) => s.kind !== 'RETURN')
      .sort((a, b) => a.seq - b.seq)
      .map((s, i) => ({ id: s.id, kind: s.kind, name: s.name, address: s.address, seq: i + 1 }));
    const saved = await call(h, 'PUT', `/api/v1/trips/${t.id}`, {
      cookie: disp,
      body: {
        date: '2026-12-10',
        stops: [
          ...keep,
          { kind: 'DELIVERY', name: 'Verdi', address: 'Via Emilia 9', seq: keep.length + 1 },
        ],
      },
    });
    assert.equal(saved.status, 200, JSON.stringify(saved.json));
    assert.equal(
      lastOf(tripOf(saved)).kind,
      'RETURN',
      'новата спирка от редактора е преди Rientro',
    );

    const home = lastOf(tripOf(saved));
    const patched = await call(h, 'PATCH', `/api/v1/stops/${home.id}`, {
      cookie: disp,
      body: { kind: 'DELIVERY' },
    });
    assert.equal(patched.status, 409);
    assert.equal(patched.json.error, 'RETURN_FIXED');
    const asCargo = await call(h, 'PUT', `/api/v1/trips/${t.id}`, {
      cookie: disp,
      body: {
        date: '2026-12-10',
        stops: [{ id: home.id, kind: 'DELIVERY', name: 'X', address: 'Y', seq: 1 }],
      },
    });
    assert.equal(asCargo.status, 409, 'и не през записа от редактора');
    assert.equal(asCargo.json.error, 'RETURN_FIXED');
  });

  test('89: редакторът маха и връща Rientro; затворената не се маха', async () => {
    const t = tripOf(await newTrip({ returnToBase: true }));
    const body = (returnToBase?: boolean) => ({
      date: '2026-12-10',
      stops: [...t.stops]
        .filter((s) => s.kind !== 'RETURN')
        .map((s) => ({ id: s.id, kind: s.kind, name: s.name, address: s.address, seq: s.seq })),
      ...(returnToBase === undefined ? {} : { returnToBase }),
    });
    const off = await call(h, 'PUT', `/api/v1/trips/${t.id}`, { cookie: disp, body: body(false) });
    assert.equal(off.status, 200, JSON.stringify(off.json));
    assert.deepEqual(kinds(tripOf(off)), ['PICKUP', 'DELIVERY']);
    const same = await call(h, 'PUT', `/api/v1/trips/${t.id}`, { cookie: disp, body: body() });
    assert.deepEqual(kinds(tripOf(same)), ['PICKUP', 'DELIVERY'], 'без флага — без промяна');
    const on = await call(h, 'PUT', `/api/v1/trips/${t.id}`, { cookie: disp, body: body(true) });
    assert.deepEqual(kinds(tripOf(on)), ['PICKUP', 'DELIVERY', 'RETURN']);
    const again = await call(h, 'PATCH', `/api/v1/trips/${t.id}`, {
      cookie: disp,
      body: { returnToBase: true },
    });
    assert.equal(again.status, 200, JSON.stringify(again.json));
    assert.equal(tripOf(again).stops.filter((s) => s.kind === 'RETURN').length, 1, 'не се удвоява');

    const home = lastOf(tripOf(again));
    await h.db.stop.update({ where: { id: home.id }, data: { status: 'DONE' } });
    const closed = await call(h, 'PATCH', `/api/v1/trips/${t.id}`, {
      cookie: disp,
      body: { returnToBase: false },
    });
    assert.equal(closed.status, 409);
    assert.equal(closed.json.error, 'STOP_CLOSED');
  });

  test('89: махнатата Rientro беше последната чакаща — курсът приключва', async () => {
    const t = tripOf(await newTrip({ returnToBase: true }));
    await h.db.stop.updateMany({
      where: { tripId: t.id, kind: { not: 'RETURN' } },
      data: { status: 'DONE' },
    });
    await h.db.trip.update({ where: { id: t.id }, data: { status: 'IN_PROGRESS' } });
    const off = await call(h, 'PATCH', `/api/v1/trips/${t.id}`, {
      cookie: disp,
      body: { returnToBase: false },
    });
    assert.equal(off.status, 200, JSON.stringify(off.json));
    assert.deepEqual(kinds(tripOf(off)), ['PICKUP', 'DELIVERY']);
    assert.equal(tripOf(off).status, 'COMPLETED', 'няма какво да чака');

    const open = tripOf(await newTrip({ returnToBase: true }));
    const kept = await call(h, 'PATCH', `/api/v1/trips/${open.id}`, {
      cookie: disp,
      body: { returnToBase: false },
    });
    assert.equal(tripOf(kept).status, 'PLANNED', 'чакащи спирки — курсът остава');
  });

  test('89: затворен курс не получава Rientro', async () => {
    const t = tripOf(await newTrip({ returnToBase: false }));
    for (const status of ['COMPLETED', 'CANCELLED'] as const) {
      await h.db.trip.update({ where: { id: t.id }, data: { status } });
      const r = await call(h, 'PATCH', `/api/v1/trips/${t.id}`, {
        cookie: disp,
        body: { returnToBase: true },
      });
      assert.equal(r.status, 409, status);
      assert.equal(r.json.error, 'TRIP_CLOSED');
    }
    assert.equal(await h.db.stop.count({ where: { tripId: t.id, kind: 'RETURN' } }), 0);
  });

  test('89: Piano и CSV — новият курс завършва с Rientro; втора commessa не я удвоява', async () => {
    await setDepot({ ...depot, autoReturn: true });
    const driverId = A.drivers[1]!.id;
    const plan = (id: string) =>
      call(h, 'POST', '/api/v1/planning/commesse', {
        cookie: disp,
        body: { commessaIds: [id], date: '2026-12-11', driverId, startMinute: 480 },
      });
    const first = await plan((await newCommessa()).id);
    assert.equal(first.status, 201, JSON.stringify(first.json));
    assert.deepEqual(kinds(tripOf(first)), ['PICKUP', 'DELIVERY', 'RETURN']);
    const second = await plan((await newCommessa()).id);
    assert.equal(tripOf(second).id, tripOf(first).id, 'същият курс на деня');
    assert.deepEqual(kinds(tripOf(second)), ['PICKUP', 'DELIVERY', 'PICKUP', 'DELIVERY', 'RETURN']);

    const csv = [
      'data;riferimento;cliente;ritiro_nome;ritiro_indirizzo;consegna_nome;consegna_indirizzo;consegna_citta;prezzo',
      '2026-12-12;CSV-1;Ceramiche Sassuolo;Ceramiche;Via Radici 5;Rossi;Via Roma 1;Modena;450,00',
    ].join('\n');
    const imported = await call(h, 'POST', '/api/v1/trips/import', {
      cookie: disp,
      raw: Buffer.from(csv),
      type: 'text/csv',
    });
    assert.equal(imported.status, 201, JSON.stringify(imported.json));
    const trip = await h.db.trip.findFirstOrThrow({
      where: { companyId: A.id, reference: 'CSV-1' },
      include: { stops: { orderBy: { seq: 'asc' } } },
    });
    assert.deepEqual(
      trip.stops.map((s) => s.kind),
      ['PICKUP', 'DELIVERY', 'RETURN'],
    );
  });

  test('89: шофьорът отбелязва пристигането — курсът приключва; линкът тръгва от последната доставка', async () => {
    await setDepot({ ...depot, autoReturn: true });
    const driverId = A.drivers[0]!.id;
    const t = tripOf(await newTrip({ driverId, date: '2026-12-04' }));
    const link = await call(h, 'POST', `/api/v1/trips/${t.id}/tracking-link`, { cookie: disp });
    assert.equal(link.status, 201, JSON.stringify(link.json));
    const token = String(link.json.token);
    const publicView = await call(h, 'GET', `/t/${token}`, { origin: null });
    assert.deepEqual(
      (publicView.json.stops as { kind: string }[]).map((s) => s.kind),
      ['PICKUP', 'DELIVERY'],
      'Rientro не е на линка',
    );

    const dev = await activateDevice(h, disp, driverId);
    const close = (stopId: string) =>
      call(h, 'POST', '/api/driver/v1/sync', {
        bearer: dev.accessToken,
        origin: null,
        body: {
          ops: [
            {
              opId: randomUUID(),
              type: 'STOP_COMPLETE',
              stopId,
              outcomeCode: 'DONE',
              completedAt: new Date().toISOString(),
            },
          ],
        },
      });
    const [pick, drop, home] = [...t.stops].sort((a, b) => a.seq - b.seq);
    for (const s of [pick!, drop!]) {
      const r = await close(s.id);
      assert.equal((r.json.results as { status: string }[])[0]?.status, 'APPLIED');
    }
    const afterCargo = await h.db.trip.findUniqueOrThrow({
      where: { id: t.id },
      include: { links: true },
    });
    assert.notEqual(afterCargo.status, 'COMPLETED', 'Rientro още чака');
    assert.ok(afterCargo.links[0]?.expiresAt, '24-те часа тръгват от последната доставка');

    const r = await close(home!.id);
    assert.equal((r.json.results as { status: string }[])[0]?.status, 'APPLIED');
    const done = await h.db.trip.findUniqueOrThrow({ where: { id: t.id } });
    assert.equal(done.status, 'COMPLETED');
    assert.equal(
      await h.db.job.count({
        where: { kind: 'POD_EMAIL', payload: { path: ['stopId'], equals: home!.id } },
      }),
      0,
      'без POD по имейл',
    );
  });
});
