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
  type DeviceTokens,
  type Harness,
  type SeedCompany,
} from './harness.js';
import { commessaBody, type CommessaJson } from './commesse-fixtures.js';

/** Детайлът на спирката (SPEC инв. 86): изискванията, метрите от пода, „Letta“ и „Per conto di“. */

const skip = !enabled && 'нужен е TEST_DATABASE_URL към база *_test';

interface StopJson {
  id: string;
  seq: number;
  name: string;
  version: number;
  needs: string[];
  loadingDm: number | null;
  readAt: string | null;
  readVersion: number | null;
}
interface TripJson {
  id: string;
  stops: StopJson[];
}

describe('детайлът на спирката (М22)', { skip }, () => {
  let h: Harness;
  let A: SeedCompany;
  let disp = '';
  let cA = '';
  let dev: DeviceTokens;
  let other: DeviceTokens;

  const delivery = (name: string, over: Record<string, unknown> = {}) => ({
    kind: 'DELIVERY',
    name,
    address: 'Via Roma 1',
    city: 'Modena',
    ...over,
  });
  const newTrip = async (stops: Record<string, unknown>[], over: Record<string, unknown> = {}) =>
    call(h, 'POST', '/api/v1/trips', {
      cookie: disp,
      body: { date: '2026-12-08', driverId: A.drivers[0]!.id, stops, ...over },
    });
  const tripOf = async (id: string) =>
    (await call(h, 'GET', `/api/v1/trips/${id}`, { cookie: disp })).json.trip as TripJson;
  const read = async (
    d: DeviceTokens,
    stopId: string,
    version: number,
    readAt = new Date().toISOString(),
    opId: string = randomUUID(),
  ) => {
    const r = await call(h, 'POST', '/api/driver/v1/sync', {
      bearer: d.accessToken,
      origin: null,
      body: { ops: [{ opId, type: 'STOP_READ', stopId, version, readAt }] },
    });
    assert.equal(r.status, 200, JSON.stringify(r.json));
    return (r.json.results as { status: string }[])[0]!.status;
  };
  const stopRow = (id: string) => h.db.stop.findUniqueOrThrow({ where: { id } });

  before(async () => {
    h = await startHarness();
    A = await seedCompany(h, 'alfa');
    await seedCompany(h, 'beta');
    disp = await login(h, A.users.DISPATCHER);
    cA = (
      (
        await call(h, 'POST', '/api/v1/customers', {
          cookie: disp,
          body: { name: 'Brighi Infissi', address: 'Via Emilia 9' },
        })
      ).json.customer as { id: string }
    ).id;
    dev = await activateDevice(h, disp, A.drivers[0]!.id);
    other = await activateDevice(h, disp, A.drivers[1]!.id);
  });
  after(async () => {
    await h?.close();
  });

  test('86: изискванията и метрите — в реда на списъка, без повторения; граници → 400; CHECK в базата', async () => {
    const r = await newTrip([
      delivery('Rossi', { needs: ['FORKLIFT', 'TAIL_LIFT', 'FORKLIFT'], loadingDm: 65 }),
    ]);
    assert.equal(r.status, 201, JSON.stringify(r.json));
    const s = (r.json.trip as TripJson).stops[0]!;
    assert.deepEqual(s.needs, ['TAIL_LIFT', 'FORKLIFT']);
    assert.equal(s.loadingDm, 65);
    const plain = (await newTrip([delivery('Bianchi')])).json.trip as TripJson;
    assert.deepEqual(plain.stops[0]!.needs, []);
    assert.equal(plain.stops[0]!.loadingDm, null);

    for (const bad of [
      { needs: ['HELICOPTER'] },
      { loadingDm: 137 },
      { loadingDm: 0 },
      { loadingDm: 6.5 },
    ]) {
      const x = await newTrip([delivery('X', bad)]);
      assert.equal(x.status, 400, JSON.stringify(bad));
    }
    const patch = await call(h, 'PATCH', `/api/v1/stops/${s.id}`, {
      cookie: disp,
      body: { needs: ['REFRIGERATED'], loadingDm: null },
    });
    assert.equal(patch.status, 200, JSON.stringify(patch.json));
    const row = await stopRow(s.id);
    assert.deepEqual(row.needs, ['REFRIGERATED']);
    assert.equal(row.loadingDm, null);
    await assert.rejects(h.db.stop.update({ where: { id: s.id }, data: { loadingDm: 200 } }));
  });

  test('86: commessa носи изискванията и метрите и ги дава на спирките в курса', async () => {
    const body = commessaBody(cA);
    body.stops = [
      { kind: 'PICKUP', name: 'Brighi carico', address: 'Via Emilia 9', city: 'Forlì' },
      delivery('Cantiere', { needs: ['CRANE', 'TAIL_LIFT'], loadingDm: 60 }),
    ];
    const c = await call(h, 'POST', '/api/v1/commesse', { cookie: disp, body });
    assert.equal(c.status, 201, JSON.stringify(c.json));
    const k = c.json.commessa as CommessaJson & {
      stops: { needs: string[]; loadingDm: number | null }[];
    };
    assert.deepEqual(k.stops[1]!.needs, ['TAIL_LIFT', 'CRANE']);
    assert.equal(k.stops[1]!.loadingDm, 60);
    const row = await h.db.commessaStop.findFirstOrThrow({ where: { commessaId: k.id, seq: 2 } });
    await assert.rejects(
      h.db.commessaStop.update({ where: { id: row.id }, data: { loadingDm: 137 } }),
    );

    const t = (await newTrip([], { commessaIds: [k.id] })).json.trip as TripJson;
    assert.deepEqual(t.stops[1]!.needs, ['TAIL_LIFT', 'CRANE']);
    assert.equal(t.stops[1]!.loadingDm, 60);
  });

  test('86: вносът на commesse чете metri_pianale и caratteristiche; грешна стойност → 422, нищо не е записано', async () => {
    const send = (csv: string) =>
      call(h, 'POST', '/api/v1/commesse/import', {
        cookie: disp,
        raw: Buffer.from(csv),
        type: 'text/csv',
      });
    const head =
      'data;riferimento;cliente;consegna_nome;consegna_indirizzo;metri_pianale;caratteristiche';
    const before = await h.db.commessa.count({ where: { companyId: A.id } });
    const bad = await send(
      `${head}\n2026-12-08;IMP-2;Brighi Infissi;Cantiere;Via Po 1;6;elicottero`,
    );
    assert.equal(bad.status, 422, JSON.stringify(bad.json));
    assert.equal(await h.db.commessa.count({ where: { companyId: A.id } }), before);
    const ok = await send(
      `${head}\n2026-12-08;IMP-1;Brighi Infissi;Cantiere;Via Po 1;6,5;"sponda, trespallet"`,
    );
    assert.equal(ok.status, 201, JSON.stringify(ok.json));
    const stop = await h.db.commessaStop.findFirstOrThrow({
      where: { companyId: A.id, commessa: { reference: 'IMP-1' } },
    });
    assert.equal(stop.loadingDm, 65);
    assert.deepEqual(stop.needs, ['TAIL_LIFT', 'PALLET_JACK']);
  });

  test('86: телефонът получава изискванията, метрите и името на клиента на commessa-та — без цената и id-то', async () => {
    const body = commessaBody(cA, { reference: 'BRI-7', priceCents: 12_345 });
    body.stops = [delivery('Cantiere', { needs: ['PALLET_JACK'], loadingDm: 40 })];
    const k = (await call(h, 'POST', '/api/v1/commesse', { cookie: disp, body })).json
      .commessa as CommessaJson;
    const t = (await newTrip([], { commessaIds: [k.id] })).json.trip as TripJson;
    const r = await call(h, 'GET', '/api/driver/v1/trips', {
      bearer: dev.accessToken,
      origin: null,
    });
    assert.equal(r.status, 200);
    const trip = (r.json.trips as { id: string; stops: Record<string, unknown>[] }[]).find(
      (x) => x.id === t.id,
    );
    assert.ok(trip);
    const s = trip.stops[0]!;
    assert.deepEqual(s.needs, ['PALLET_JACK']);
    assert.equal(s.loadingDm, 40);
    assert.deepEqual(s.commessa, {
      id: k.id,
      number: k.number,
      year: k.year,
      reference: 'BRI-7',
      customer: { name: 'Brighi Infissi' },
    });
    const text = JSON.stringify(trip);
    assert.ok(!text.includes('12345'), 'цената на commessa-та');
    assert.ok(!text.includes(cA), 'id-то на клиента');
    assert.ok(!text.includes('Via Emilia 9'), 'адресът на клиента');
  });

  test('86: STOP_READ пише видяната версия — не в бъдещето, не назад, не над текущата; без одит', async () => {
    const t = (await newTrip([delivery('Uno'), delivery('Due')])).json.trip as TripJson;
    const [s1, s2] = t.stops;
    assert.equal(s1!.readAt, null);
    assert.equal(s1!.readVersion, null);

    const opId = randomUUID();
    const future = new Date(Date.now() + 3_600_000).toISOString();
    assert.equal(await read(dev, s1!.id, 0, future, opId), 'APPLIED');
    let row = await stopRow(s1!.id);
    assert.equal(row.readVersion, 0);
    assert.ok(row.readAt && row.readAt.getTime() <= Date.now(), 'часът не е в бъдещето');
    const firstAt = row.readAt.getTime();
    assert.equal(await read(dev, s1!.id, 0, future, opId), 'APPLIED', 'същата операция');
    assert.equal((await stopRow(s1!.id)).readAt?.getTime(), firstAt);

    const edit = await call(h, 'PATCH', `/api/v1/stops/${s1!.id}`, {
      cookie: disp,
      body: { notes: 'Citofono 3' },
    });
    assert.equal(edit.status, 200);
    let office = (await tripOf(t.id)).stops[0]!;
    assert.equal(office.version, 1);
    assert.equal(office.readVersion, 0, 'прочетена преди промяната');

    assert.equal(await read(dev, s1!.id, 5), 'APPLIED');
    assert.equal((await stopRow(s1!.id)).readVersion, 0, 'версия над текущата не се пише');

    const at = '2026-12-01T07:12:00.000Z';
    assert.equal(await read(dev, s1!.id, 1, at), 'APPLIED');
    row = await stopRow(s1!.id);
    assert.equal(row.readVersion, 1);
    assert.equal(row.readAt?.toISOString(), at);
    assert.equal(await read(dev, s1!.id, 0, '2026-12-02T09:00:00.000Z'), 'APPLIED');
    assert.equal(
      (await stopRow(s1!.id)).readAt?.toISOString(),
      at,
      'по-стара версия не връща назад',
    );
    office = (await tripOf(t.id)).stops[0]!;
    assert.equal(office.readVersion, office.version);

    assert.equal(await read(other, s1!.id, 1), 'NOT_FOUND', 'спирка на друг шофьор');

    const done = await call(h, 'POST', '/api/driver/v1/sync', {
      bearer: dev.accessToken,
      origin: null,
      body: {
        ops: [
          {
            opId: randomUUID(),
            type: 'STOP_COMPLETE',
            stopId: s2!.id,
            completedAt: new Date().toISOString(),
          },
        ],
      },
    });
    assert.equal(done.status, 200);
    assert.equal(await read(dev, s2!.id, 1), 'APPLIED');
    assert.equal((await stopRow(s2!.id)).readAt, null, 'приключена спирка не се пипа');

    assert.equal(
      await h.db.auditLog.count({
        where: { companyId: A.id, action: { startsWith: 'stop.read' } },
      }),
      0,
    );
  });

  test('86: записът на курса не пипа непроменена спирка — прочетеното остава прочетено', async () => {
    const t = (await newTrip([delivery('Uno'), delivery('Due')])).json.trip as TripJson;
    const [s1, s2] = t.stops;
    assert.equal(await read(dev, s1!.id, 0), 'APPLIED');
    const put = (stops: Record<string, unknown>[], notes = 'x') =>
      call(h, 'PUT', `/api/v1/trips/${t.id}`, {
        cookie: disp,
        body: { date: '2026-12-08', driverId: A.drivers[0]!.id, notes, stops },
      });
    const same = (s: StopJson, seq: number, over: Record<string, unknown> = {}) => ({
      id: s.id,
      seq,
      ...delivery(s.name),
      needs: [],
      loadingDm: null,
      ...over,
    });

    const r1 = await put([same(s1!, 1), same(s2!, 2)], 'Nuove note');
    assert.equal(r1.status, 200, JSON.stringify(r1.json));
    assert.equal((await stopRow(s1!.id)).version, 0, 'нищо не е сменено');
    assert.equal((await stopRow(s2!.id)).version, 0);

    await put([same(s1!, 1), same(s2!, 2, { name: 'Due bis' })]);
    assert.equal((await stopRow(s1!.id)).version, 0);
    assert.equal((await stopRow(s2!.id)).version, 1, 'сменената спирка');

    await put([same(s2!, 1, { name: 'Due bis' }), same(s1!, 2)]);
    const moved = await stopRow(s1!.id);
    assert.equal(moved.version, 1, 'друго място в реда е промяна');
    assert.equal(moved.readVersion, 0);
  });

  test('86: друг шофьор не е чел спирките — смяната на шофьора забравя прочитането', async () => {
    const t = (await newTrip([delivery('Uno')])).json.trip as TripJson;
    const s1 = t.stops[0]!;
    assert.equal(await read(dev, s1.id, 0), 'APPLIED');

    const moved = await call(h, 'PATCH', `/api/v1/trips/${t.id}`, {
      cookie: disp,
      body: { driverId: A.drivers[1]!.id },
    });
    assert.equal(moved.status, 200, JSON.stringify(moved.json));
    let row = await stopRow(s1.id);
    assert.equal(row.readAt, null, 'PATCH с нов шофьор');
    assert.equal(row.readVersion, null);
    assert.equal(await read(dev, s1.id, 0), 'NOT_FOUND', 'предишният шофьор вече не е в курса');

    assert.equal(await read(other, s1.id, 0), 'APPLIED');
    const notes = await call(h, 'PATCH', `/api/v1/trips/${t.id}`, {
      cookie: disp,
      body: { notes: 'Stesso autista' },
    });
    assert.equal(notes.status, 200);
    assert.equal((await stopRow(s1.id)).readVersion, 0, 'същият шофьор — прочитането остава');

    const back = await call(h, 'PUT', `/api/v1/trips/${t.id}`, {
      cookie: disp,
      body: {
        date: '2026-12-08',
        driverId: A.drivers[0]!.id,
        stops: [{ id: s1.id, seq: 1, ...delivery('Uno') }],
      },
    });
    assert.equal(back.status, 200, JSON.stringify(back.json));
    row = await stopRow(s1.id);
    assert.equal(row.readAt, null, 'PUT с нов шофьор');
    assert.equal(row.version, 0, 'спирката не е сменена');
  });
});
