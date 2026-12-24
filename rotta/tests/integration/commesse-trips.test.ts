import { test, before, after, describe } from 'node:test';
import assert from 'node:assert/strict';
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
import { runPendingJobs } from '../../src/jobs/runner.js';
import { readTarGz } from '../../src/export/tar.js';

/** Commesse в курса (SPEC инв. 84): копиране на спирките, конкуренция, махане, отказан курс, телефон, износ. */

const skip = !enabled && 'нужен е TEST_DATABASE_URL към база *_test';

interface TripJson {
  id: string;
  status: string;
  stops: {
    id: string;
    seq: number;
    name: string;
    kind: string;
    commessaId: string | null;
    status: string;
  }[];
}

describe('commesse в курса (М22)', { skip }, () => {
  let h: Harness;
  let A: SeedCompany;
  let B: SeedCompany;
  let cA = '';
  let disp = '';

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
  const newTrip = async (body: Record<string, unknown> = {}) => {
    const r = await call(h, 'POST', '/api/v1/trips', {
      cookie: disp,
      body: { date: '2026-12-04', driverId: A.drivers[0]!.id, ...body },
    });
    return r;
  };
  const getCommessa = async (id: string) =>
    (await call(h, 'GET', `/api/v1/commesse/${id}`, { cookie: disp })).json
      .commessa as CommessaJson;

  before(async () => {
    h = await startHarness();
    A = await seedCompany(h, 'alfa');
    B = await seedCompany(h, 'beta');
    disp = await login(h, A.users.DISPATCHER);
    cA = (
      (
        await call(h, 'POST', '/api/v1/customers', {
          cookie: disp,
          body: { name: 'Ceramiche', address: 'x' },
        })
      ).json.customer as { id: string }
    ).id;
  });
  after(async () => {
    await h?.close();
  });

  test('84: нов курс с commesse — спирките след ръчните, в подадения ред, със commessaId; одит', async () => {
    const c1 = await newCommessa('Uno');
    const c2 = await newCommessa('Due');
    const r = await newTrip({
      vehicleId: A.vehicleId,
      stops: [{ kind: 'PICKUP', name: 'Deposito', address: 'Via Emilia 1' }],
      commessaIds: [c2.id, c1.id],
    });
    assert.equal(r.status, 201, JSON.stringify(r.json));
    const trip = r.json.trip as TripJson;
    assert.deepEqual(
      trip.stops.map((s) => [s.seq, s.name, s.commessaId]),
      [
        [1, 'Deposito', null],
        [2, 'Due carico', c2.id],
        [3, 'Due scarico', c2.id],
        [4, 'Uno carico', c1.id],
        [5, 'Uno scarico', c1.id],
      ],
    );
    for (const c of [c1, c2]) {
      const now = await getCommessa(c.id);
      assert.equal(now.tripId, trip.id);
      assert.equal(now.state, 'PIANIFICATA');
    }
    assert.ok(
      (await h.db.auditLog.count({
        where: { companyId: A.id, action: 'trip.commesse.add', entityId: trip.id },
      })) >= 1,
    );
  });

  test('84: заета, отказана, чужда или повторена commessa — нищо не се записва', async () => {
    const taken = await newCommessa('Presa');
    assert.equal((await newTrip({ commessaIds: [taken.id] })).status, 201);
    const trips = await h.db.trip.count({ where: { companyId: A.id } });

    const again = await newTrip({ commessaIds: [taken.id] });
    assert.equal(again.status, 409);
    assert.equal(again.json.error, 'COMMESSA_TAKEN');

    const off = await newCommessa('Annullata');
    await call(h, 'POST', `/api/v1/commesse/${off.id}/cancel`, { cookie: disp });
    const cancelled = await newTrip({ commessaIds: [off.id] });
    assert.equal(cancelled.status, 409);
    assert.equal(cancelled.json.error, 'COMMESSA_CANCELLED');

    const free = await newCommessa('Libera');
    const dup = await newTrip({ commessaIds: [free.id, free.id] });
    assert.equal(dup.status, 400);

    const dispB = await login(h, B.users.DISPATCHER);
    const foreign = await call(h, 'POST', '/api/v1/trips', {
      cookie: dispB,
      body: { date: '2026-12-04', commessaIds: [free.id] },
    });
    assert.equal(foreign.status, 404);

    assert.equal(await h.db.trip.count({ where: { companyId: A.id } }), trips, 'без нов курс');
    assert.equal((await getCommessa(free.id)).tripId, null);
  });

  test('84: добавяне към курс — спирките продължават реда; курс в ход → TRIP_STARTED', async () => {
    const base = await newTrip({
      stops: [
        { kind: 'PICKUP', name: 'A', address: 'Via 1' },
        { kind: 'DELIVERY', name: 'B', address: 'Via 2' },
      ],
    });
    const tripId = (base.json.trip as TripJson).id;
    const c = await newCommessa('Tre');
    const add = await call(h, 'POST', `/api/v1/trips/${tripId}/commesse`, {
      cookie: disp,
      body: { commessaIds: [c.id] },
    });
    assert.equal(add.status, 200, JSON.stringify(add.json));
    assert.deepEqual(
      (add.json.trip as TripJson).stops.map((s) => [s.seq, s.name]),
      [
        [1, 'A'],
        [2, 'B'],
        [3, 'Tre carico'],
        [4, 'Tre scarico'],
      ],
    );
    assert.equal(
      (
        await call(h, 'POST', `/api/v1/trips/${tripId}/commesse`, {
          cookie: await login(h, A.users.VIEWER),
          body: { commessaIds: [c.id] },
        })
      ).status,
      403,
    );

    await h.db.trip.update({ where: { id: tripId }, data: { status: 'IN_PROGRESS' } });
    const late = await newCommessa('Tardi');
    const started = await call(h, 'POST', `/api/v1/trips/${tripId}/commesse`, {
      cookie: disp,
      body: { commessaIds: [late.id] },
    });
    assert.equal(started.status, 409);
    assert.equal(started.json.error, 'TRIP_STARTED');
    assert.equal((await getCommessa(late.id)).tripId, null);
  });

  test('84: две едновременни заявки за една commessa — само едната успява', async () => {
    const t1 = ((await newTrip()).json.trip as TripJson).id;
    const t2 = ((await newTrip()).json.trip as TripJson).id;
    const c = await newCommessa('Gara');
    const rs = await Promise.all(
      [t1, t2].map((t) =>
        call(h, 'POST', `/api/v1/trips/${t}/commesse`, {
          cookie: disp,
          body: { commessaIds: [c.id] },
        }),
      ),
    );
    assert.deepEqual(
      rs.map((r) => r.status).sort(),
      [200, 409],
      JSON.stringify(rs.map((r) => r.json)),
    );
    assert.equal(
      await h.db.stop.count({ where: { commessaId: c.id } }),
      2,
      'спирките са копирани само веднъж',
    );
  });

  test('84: махане от курса — спирките се трият, commessa-та е свободна; приключена спирка → STOP_CLOSED', async () => {
    const c = await newCommessa('Via');
    const trip = (await newTrip({ commessaIds: [c.id] })).json.trip as TripJson;
    const viewer = await login(h, A.users.VIEWER);
    assert.equal(
      (await call(h, 'DELETE', `/api/v1/trips/${trip.id}/commesse/${c.id}`, { cookie: viewer }))
        .status,
      403,
    );
    const out = await call(h, 'DELETE', `/api/v1/trips/${trip.id}/commesse/${c.id}`, {
      cookie: disp,
    });
    assert.equal(out.status, 200, JSON.stringify(out.json));
    assert.equal((out.json.trip as TripJson).stops.length, 0);
    const now = await getCommessa(c.id);
    assert.equal(now.tripId, null);
    assert.equal(now.state, 'DA_PIANIFICARE');
    assert.equal(
      await h.db.auditLog.count({
        where: { companyId: A.id, action: 'trip.commesse.remove', entityId: trip.id },
      }),
      1,
    );

    const d = await newCommessa('Fatta');
    const t2 = (await newTrip({ commessaIds: [d.id] })).json.trip as TripJson;
    await h.db.stop.update({ where: { id: t2.stops[0]!.id }, data: { status: 'DONE' } });
    const closed = await call(h, 'DELETE', `/api/v1/trips/${t2.id}/commesse/${d.id}`, {
      cookie: disp,
    });
    assert.equal(closed.status, 409);
    assert.equal(closed.json.error, 'STOP_CLOSED');
    assert.equal(
      await h.db.stop.count({ where: { commessaId: d.id } }),
      2,
      'приключената спирка остава',
    );
    assert.equal((await getCommessa(d.id)).state, 'IN_CORSO');
  });

  test('84: отказан курс освобождава commesse със спирки само PENDING; заключената остава', async () => {
    const free = await newCommessa('Libera2');
    const busy = await newCommessa('Occupata');
    const trip = (await newTrip({ commessaIds: [free.id, busy.id] })).json.trip as TripJson;
    const busyStop = trip.stops.find((s) => s.commessaId === busy.id)!;
    await h.db.stop.update({ where: { id: busyStop.id }, data: { status: 'DONE' } });
    const p = await call(h, 'PATCH', `/api/v1/trips/${trip.id}`, {
      cookie: disp,
      body: { status: 'CANCELLED' },
    });
    assert.equal(p.status, 200, JSON.stringify(p.json));
    assert.equal((await getCommessa(free.id)).tripId, null);
    assert.equal((await getCommessa(busy.id)).tripId, trip.id);
    assert.equal(
      await h.db.stop.count({ where: { tripId: trip.id, commessaId: free.id } }),
      2,
      'спирките остават в отказания курс като история',
    );

    // Свободната пак влиза в нов курс — със свое копие на спирките.
    const next = await newTrip({ commessaIds: [free.id] });
    assert.equal(next.status, 201);
    assert.equal(await h.db.stop.count({ where: { commessaId: free.id } }), 4);

    // Била е в курс — не се трие, а промяна и отказ искат commessa извън курс.
    const del = await call(h, 'DELETE', `/api/v1/commesse/${free.id}`, { cookie: disp });
    assert.equal(del.status, 409);
    assert.equal(del.json.error, 'COMMESSA_LINKED');
    const put = await call(h, 'PUT', `/api/v1/commesse/${free.id}`, {
      cookie: disp,
      body: commessaBody(cA),
    });
    assert.equal(put.status, 409);
    assert.equal(put.json.error, 'COMMESSA_IN_TRIP');
    const cancel = await call(h, 'POST', `/api/v1/commesse/${free.id}/cancel`, { cookie: disp });
    assert.equal(cancel.status, 409);
    assert.equal(cancel.json.error, 'COMMESSA_IN_TRIP');
  });

  test('84, 86: телефонът вижда номера, референцията и името на клиента на commessa-та, но не цената', async () => {
    const c = await newCommessa('Telefono', { reference: 'ORD-TEL', priceCents: 99_900 });
    const trip = (await newTrip({ commessaIds: [c.id] })).json.trip as TripJson;
    const dev = await activateDevice(h, disp, A.drivers[0]!.id);
    const r = await call(h, 'GET', '/api/driver/v1/trips', {
      bearer: dev.accessToken,
      origin: null,
    });
    assert.equal(r.status, 200);
    const t = (r.json.trips as { id: string; stops: Record<string, unknown>[] }[]).find(
      (x) => x.id === trip.id,
    );
    assert.ok(t);
    assert.deepEqual(t.stops[0]!.commessa, {
      id: c.id,
      number: c.number,
      year: c.year,
      reference: 'ORD-TEL',
      customer: { name: 'Ceramiche' },
    });
    const text = JSON.stringify(r.json);
    assert.ok(!text.includes('99900'), 'цената на commessa-та');
    assert.ok(!text.includes(cA), 'id-то на клиента на commessa-та');
  });

  test('84: commesse влизат в износа по Data Act', async () => {
    const c = await newCommessa('Export');
    const owner = await login(h, A.users.OWNER);
    const ex = await call(h, 'POST', '/api/v1/exports', { cookie: owner, body: {} });
    assert.equal(ex.status, 202);
    await runPendingJobs({ db: h.db, config: h.config });
    const st = await call(h, 'GET', `/api/v1/exports/${String(ex.json.id)}`, { cookie: owner });
    const dl = await call(h, 'POST', `/api/v1/exports/${String(ex.json.id)}/download`, {
      cookie: owner,
      body: { token: st.json.downloadToken },
    });
    const data = JSON.parse(
      readTarGz(dl.body)
        .find((f) => f.name === 'data.json')!
        .data.toString('utf8'),
    ) as { commesse: { id: string }[]; commessaStops: { commessaId: string }[] };
    assert.ok(data.commesse.some((x) => x.id === c.id));
    assert.ok(data.commessaStops.some((x) => x.commessaId === c.id));
  });
});
