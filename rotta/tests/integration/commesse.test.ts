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

/** Commesse — поръчките на клиентите (SPEC инв. 84): достъп, номер, проверки, внос, отказ и триене. */

const skip = !enabled && 'нужен е TEST_DATABASE_URL към база *_test';
const romeYear = Number(
  new Intl.DateTimeFormat('en', { timeZone: 'Europe/Rome', year: 'numeric' }).format(new Date()),
);

describe('commesse (М22)', { skip }, () => {
  let h: Harness;
  let A: SeedCompany;
  let B: SeedCompany;
  let cA = '';
  let cB = '';

  before(async () => {
    h = await startHarness();
    A = await seedCompany(h, 'alfa');
    B = await seedCompany(h, 'beta');
    const mk = async (company: SeedCompany, name: string) =>
      (
        (
          await call(h, 'POST', '/api/v1/customers', {
            cookie: await login(h, company.users.DISPATCHER),
            body: { name, address: 'x' },
          })
        ).json.customer as { id: string }
      ).id;
    cA = await mk(A, 'Ceramiche Sassuolo');
    cB = await mk(B, 'Altro Cliente');
  });
  after(async () => {
    await h?.close();
  });

  test('84: DISPATCHER създава, VIEWER чете, но не пише; номерът е N/ГГГГ; одит', async () => {
    const disp = await login(h, A.users.DISPATCHER);
    const viewer = await login(h, A.users.VIEWER);
    assert.equal(
      (await call(h, 'POST', '/api/v1/commesse', { cookie: viewer, body: commessaBody(cA) }))
        .status,
      403,
    );
    const r = await call(h, 'POST', '/api/v1/commesse', { cookie: disp, body: commessaBody(cA) });
    assert.equal(r.status, 201, JSON.stringify(r.json));
    const c = r.json.commessa as CommessaJson;
    assert.equal(c.year, romeYear);
    assert.equal(c.code, `${c.number}/${romeYear}`);
    assert.equal(c.state, 'DA_PIANIFICARE');
    assert.deepEqual(
      c.stops.map((s) => [s.kind, s.seq]),
      [
        ['PICKUP', 1],
        ['DELIVERY', 2],
      ],
    );
    const list = await call(h, 'GET', '/api/v1/commesse', { cookie: viewer });
    assert.equal(list.status, 200);
    assert.ok((list.json.commesse as CommessaJson[]).some((x) => x.id === c.id));
    const one = await call(h, 'GET', `/api/v1/commesse/${c.id}`, { cookie: viewer });
    assert.equal((one.json.commessa as CommessaJson).id, c.id);
    assert.equal(
      await h.db.auditLog.count({
        where: { companyId: A.id, action: 'commessa.create', entityId: c.id },
      }),
      1,
    );
  });

  test('84: чужда фирма — 404 за commessa-та и за клиента; непознато поле — 400', async () => {
    const dispA = await login(h, A.users.DISPATCHER);
    const dispB = await login(h, B.users.DISPATCHER);
    const mine = (
      await call(h, 'POST', '/api/v1/commesse', { cookie: dispA, body: commessaBody(cA) })
    ).json.commessa as CommessaJson;
    assert.equal(
      (await call(h, 'GET', `/api/v1/commesse/${mine.id}`, { cookie: dispB })).status,
      404,
    );
    assert.equal(
      (
        await call(h, 'PUT', `/api/v1/commesse/${mine.id}`, {
          cookie: dispB,
          body: commessaBody(cB),
        })
      ).status,
      404,
    );
    assert.equal(
      (await call(h, 'POST', '/api/v1/commesse', { cookie: dispA, body: commessaBody(cB) })).status,
      404,
      'клиентът на друга фирма',
    );
    const listB = await call(h, 'GET', '/api/v1/commesse', { cookie: dispB });
    assert.ok(!(listB.json.commesse as CommessaJson[]).some((x) => x.id === mine.id));
    assert.equal(
      (
        await call(h, 'POST', '/api/v1/commesse', {
          cookie: dispA,
          body: { ...commessaBody(cA), companyId: B.id },
        })
      ).status,
      400,
    );
  });

  test('84: поне една DELIVERY; deliveryDate не е преди loadDate; цената в граници', async () => {
    const disp = await login(h, A.users.DISPATCHER);
    const send = (over: Record<string, unknown>) =>
      call(h, 'POST', '/api/v1/commesse', { cookie: disp, body: commessaBody(cA, over) });
    const noDelivery = await send({
      stops: [{ kind: 'PICKUP', name: 'Ceramiche', address: 'Via Radici 5' }],
    });
    assert.equal(noDelivery.status, 400);
    assert.equal(noDelivery.json.error, 'DELIVERY_REQUIRED');
    assert.equal((await send({ stops: [] })).status, 400);
    const dates = await send({ loadDate: '2026-12-05', deliveryDate: '2026-12-04' });
    assert.equal(dates.status, 400);
    assert.equal(dates.json.error, 'DATES');
    assert.equal((await send({ priceCents: -1 })).status, 400);
    assert.equal((await send({ priceCents: 10.5 })).status, 400);
  });

  test('84: номерата са поредни и уникални и при едновременни заявки', async () => {
    const disp = await login(h, A.users.DISPATCHER);
    const rs = await Promise.all(
      Array.from({ length: 6 }, () =>
        call(h, 'POST', '/api/v1/commesse', { cookie: disp, body: commessaBody(cA) }),
      ),
    );
    assert.ok(
      rs.every((r) => r.status === 201),
      JSON.stringify(rs.map((r) => r.json)),
    );
    const nums = rs.map((r) => (r.json.commessa as CommessaJson).number).sort((a, b) => a - b);
    assert.equal(new Set(nums).size, 6);
    assert.equal(nums[5]! - nums[0]!, 5, 'без дупки');
    const counter = await h.db.commessaCounter.findUniqueOrThrow({
      where: { companyId_year: { companyId: A.id, year: romeYear } },
    });
    assert.equal(counter.last, nums[5]);
  });

  test('84: промяна, отказ и триене — само на свободна commessa', async () => {
    const disp = await login(h, A.users.DISPATCHER);
    const c = (await call(h, 'POST', '/api/v1/commesse', { cookie: disp, body: commessaBody(cA) }))
      .json.commessa as CommessaJson;
    const upd = await call(h, 'PUT', `/api/v1/commesse/${c.id}`, {
      cookie: disp,
      body: commessaBody(cA, { reference: 'ORD-1b', priceCents: 31_000 }),
    });
    assert.equal(upd.status, 200, JSON.stringify(upd.json));
    assert.equal((upd.json.commessa as { reference: string }).reference, 'ORD-1b');
    assert.equal((upd.json.commessa as CommessaJson).number, c.number, 'номерът не се мени');

    const cancel = await call(h, 'POST', `/api/v1/commesse/${c.id}/cancel`, { cookie: disp });
    assert.equal(cancel.status, 200);
    assert.equal((cancel.json.commessa as CommessaJson).state, 'ANNULLATA');
    const edit = await call(h, 'PUT', `/api/v1/commesse/${c.id}`, {
      cookie: disp,
      body: commessaBody(cA),
    });
    assert.equal(edit.status, 409);
    assert.equal(edit.json.error, 'COMMESSA_CANCELLED');

    const del = await call(h, 'DELETE', `/api/v1/commesse/${c.id}`, { cookie: disp });
    assert.equal(del.status, 204, 'отказана, но никога в курс — може да се изтрие');
    assert.equal(await h.db.commessa.count({ where: { id: c.id } }), 0);
    assert.equal(
      await h.db.auditLog.count({
        where: { companyId: A.id, action: 'commessa.delete', entityId: c.id },
      }),
      1,
    );
  });

  test('84: вносът — проба, грешки по ред, после всичко наведнъж; клиентът е задължителен', async () => {
    const disp = await login(h, A.users.DISPATCHER);
    const before = await h.db.commessa.count({ where: { companyId: A.id } });
    const csv = [
      'data;riferimento;cliente;ritiro_nome;ritiro_indirizzo;consegna_nome;consegna_indirizzo;consegna_citta;prezzo',
      '2026-12-07;IMP-1;ceramiche sassuolo;Ceramiche;Via Radici 5;Rossi;Via Roma 1;Modena;100,00',
      '2026-12-07;IMP-1;ceramiche sassuolo;;;Bianchi;Via Po 2;Reggio;50,00',
      '2026-12-08;IMP-2;;;;Verdi;Via Emilia 3;Parma;',
      '2026-12-08;IMP-3;Sconosciuto;;;Neri;Via Emilia 4;Parma;',
    ].join('\n');
    const send = (body: string, q = '', cookie = disp) =>
      call(h, 'POST', `/api/v1/commesse/import${q}`, {
        cookie,
        raw: Buffer.from(body),
        type: 'text/csv',
      });
    assert.equal((await send(csv, '?dryRun=1', await login(h, A.users.VIEWER))).status, 403);
    const dry = await send(csv, '?dryRun=1');
    assert.equal(dry.status, 200, JSON.stringify(dry.json));
    assert.deepEqual(dry.json.errors, [
      { line: 4, field: 'cliente', code: 'REQUIRED' },
      { line: 5, field: 'cliente', code: 'CUSTOMER_NOT_FOUND' },
    ]);
    const bad = await send(csv);
    assert.equal(bad.status, 422);
    assert.equal(bad.json.error, 'IMPORT_ERRORS');
    assert.equal(
      await h.db.commessa.count({ where: { companyId: A.id } }),
      before,
      'всичко или нищо',
    );

    const good = csv.split('\n').slice(0, 3).join('\n');
    const preview = await send(good, '?dryRun=1');
    assert.deepEqual(preview.json.preview, [
      {
        loadDate: '2026-12-07',
        reference: 'IMP-1',
        customerName: 'ceramiche sassuolo',
        priceCents: 15_000,
        stops: 3,
      },
    ]);
    const ok = await send(good);
    assert.equal(ok.status, 201, JSON.stringify(ok.json));
    assert.deepEqual(ok.json, { commesse: 1, stops: 3 });
    const made = await h.db.commessa.findFirstOrThrow({
      where: { companyId: A.id, reference: 'IMP-1' },
      include: { stops: { orderBy: { seq: 'asc' } } },
    });
    assert.equal(made.customerId, cA);
    assert.equal(made.priceCents, 15_000);
    assert.equal(made.loadDate.toISOString().slice(0, 10), '2026-12-07');
    assert.deepEqual(
      made.stops.map((s) => s.kind),
      ['PICKUP', 'DELIVERY', 'DELIVERY'],
    );
    assert.equal(
      await h.db.auditLog.count({ where: { companyId: A.id, action: 'commessa.import' } }),
      1,
    );
  });

  test('84: списъкът се филтрира по състояние, клиент и търсене', async () => {
    const disp = await login(h, A.users.DISPATCHER);
    const c = (
      await call(h, 'POST', '/api/v1/commesse', {
        cookie: disp,
        body: commessaBody(cA, { reference: 'FILTRO-XYZ' }),
      })
    ).json.commessa as CommessaJson;
    const q = await call(h, 'GET', '/api/v1/commesse?q=filtro-xyz', { cookie: disp });
    assert.deepEqual(
      (q.json.commesse as CommessaJson[]).map((x) => x.id),
      [c.id],
    );
    const byState = await call(h, 'GET', '/api/v1/commesse?state=ANNULLATA', { cookie: disp });
    assert.ok((byState.json.commesse as CommessaJson[]).every((x) => x.state === 'ANNULLATA'));
    assert.equal(
      (await call(h, 'GET', '/api/v1/commesse?state=BOH', { cookie: disp })).status,
      400,
    );
    const byCustomer = await call(h, 'GET', `/api/v1/commesse?customerId=${cA}`, { cookie: disp });
    assert.ok((byCustomer.json.commesse as CommessaJson[]).length > 0);
  });
});
