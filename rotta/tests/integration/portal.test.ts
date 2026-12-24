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

/** Порталът на възложителя (SPEC инв. 73) и вносът от CSV (инв. 74). */

const skip = !enabled && 'нужен е TEST_DATABASE_URL към база *_test';
const today = new Date().toISOString().slice(0, 10);

describe('портал и внос (М14)', { skip }, () => {
  let h: Harness;
  let A: SeedCompany;
  let B: SeedCompany;
  let c1 = '';
  let c2 = '';
  let url = '';

  before(async () => {
    h = await startHarness();
    A = await seedCompany(h, 'alfa');
    B = await seedCompany(h, 'beta');
    const disp = await login(h, A.users.DISPATCHER);
    const mk = async (name: string) =>
      (
        (await call(h, 'POST', '/api/v1/customers', { cookie: disp, body: { name, address: 'x' } }))
          .json.customer as { id: string }
      ).id;
    c1 = await mk('Ceramiche Sassuolo');
    c2 = await mk('Magazzino <Rossi>');
  });
  after(async () => {
    await h?.close();
  });

  test('74: внос — проба, грешки по ред, после всичко наведнъж; клиентът по име', async () => {
    const disp = await login(h, A.users.DISPATCHER);
    const csv = [
      'data;riferimento;cliente;ritiro_nome;ritiro_indirizzo;consegna_nome;consegna_indirizzo;consegna_citta;prezzo',
      `${today};BO-1;ceramiche sassuolo;Ceramiche;Via Radici 5;Magazzino <Rossi>;Via Roma 1;Modena;450,00`,
      `${today};BO-2;Sconosciuto;;;Bianchi;Via Po 2;Reggio;10`,
    ].join('\n');
    const send = (body: string, q = '', cookie = disp) =>
      call(h, 'POST', `/api/v1/trips/import${q}`, {
        cookie,
        raw: Buffer.from(body),
        type: 'text/csv',
      });
    assert.equal((await send(csv, '?dryRun=1', await login(h, A.users.VIEWER))).status, 403);
    const dry = await send(csv, '?dryRun=1');
    assert.equal(dry.status, 200, JSON.stringify(dry.json));
    assert.deepEqual(dry.json.errors, [{ line: 3, field: 'cliente', code: 'CUSTOMER_NOT_FOUND' }]);
    const bad = await send(csv);
    assert.equal(bad.status, 422);
    assert.equal(bad.json.error, 'IMPORT_ERRORS');
    assert.equal(await h.db.trip.count({ where: { companyId: A.id } }), 0, 'всичко или нищо');

    const good = csv.split('\n').slice(0, 2).join('\n');
    const preview = await send(good, '?dryRun=1');
    assert.deepEqual(preview.json.preview, [
      {
        date: today,
        reference: 'BO-1',
        customerName: 'ceramiche sassuolo',
        priceCents: 45_000,
        stops: 2,
      },
    ]);
    const ok = await send(good);
    assert.equal(ok.status, 201, JSON.stringify(ok.json));
    assert.deepEqual(ok.json, { trips: 1, stops: 2 });
    const trip = await h.db.trip.findFirstOrThrow({
      where: { companyId: A.id },
      include: { stops: { orderBy: { seq: 'asc' } } },
    });
    assert.equal(trip.customerId, c1);
    assert.equal(trip.priceCents, 45_000);
    assert.deepEqual(
      trip.stops.map((s) => s.kind),
      ['PICKUP', 'DELIVERY'],
    );
    await h.db.stop.update({ where: { id: trip.stops[1]!.id }, data: { customerId: c2 } });
    assert.equal(
      await h.db.auditLog.count({ where: { companyId: A.id, action: 'trip.import' } }),
      1,
    );
  });

  test('73: линкът — DISPATCHER+, показва се веднъж, в базата е хешът; нов линк отменя стария', async () => {
    const disp = await login(h, A.users.DISPATCHER);
    assert.equal(
      (
        await call(h, 'POST', `/api/v1/customers/${c1}/portal-link`, {
          cookie: await login(h, A.users.VIEWER),
        })
      ).status,
      403,
    );
    assert.equal(
      (
        await call(h, 'POST', `/api/v1/customers/${c1}/portal-link`, {
          cookie: await login(h, B.users.OWNER),
        })
      ).status,
      404,
    );
    const first = await call(h, 'POST', `/api/v1/customers/${c1}/portal-link`, { cookie: disp });
    assert.equal(first.status, 201);
    const second = await call(h, 'POST', `/api/v1/customers/${c1}/portal-link`, { cookie: disp });
    url = second.json.url as string;
    assert.match(url, /\/c\/[A-Za-z0-9_-]{43}$/);
    const old = new URL(first.json.url as string).pathname;
    assert.equal((await call(h, 'GET', old, { origin: null })).status, 404, 'старият е отменен');
    const token = url.split('/c/')[1]!;
    const rows = await h.db.customerPortalLink.findMany({ where: { customerId: c1 } });
    assert.ok(
      rows.every((r) => !JSON.stringify(r).includes(token)),
      'токенът не е в базата',
    );
    const state = await call(h, 'GET', `/api/v1/customers/${c1}/portal-link`, { cookie: disp });
    assert.ok((state.json.link as { expiresAt: string }).expiresAt > new Date().toISOString());
  });

  test('73: страницата — само своите курсове, без шофьор и цена, екранирана, CSP с nonce', async () => {
    const path = new URL(url).pathname;
    const json = await call(h, 'GET', path, { origin: null });
    assert.equal(json.status, 200);
    const body = json.body.toString('utf8');
    assert.ok(!/priceCents|driver|45000|lat|lng/.test(body), body);
    // Браузър на български — порталът пак е на италиански: езикът е само от ?lang=.
    const html = await fetch(h.base + path, {
      headers: { accept: 'text/html', 'accept-language': 'bg-BG,bg;q=0.9' },
    });
    const page = await html.text();
    assert.equal(html.status, 200);
    assert.match(html.headers.get('content-security-policy') ?? '', /style-src 'nonce-/);
    assert.match(page, /<html lang="it">/, 'италиански по подразбиране');
    const en = await fetch(`${h.base}${path}?lang=en`, { headers: { accept: 'text/html' } });
    assert.match(await en.text(), /Your shipments/);
    assert.match(page, /Magazzino &lt;Rossi&gt;/, 'екраниран');
    assert.doesNotMatch(page, /<script/);
    assert.equal(html.headers.get('cache-control'), 'no-store');
    assert.equal((await call(h, 'GET', '/c/short', { origin: null })).status, 404);

    const bg = await fetch(`${h.base}${path}?lang=bg`, {
      headers: { accept: 'text/html', 'accept-language': 'en' },
    });
    const bgPage = await bg.text();
    assert.match(bgPage, /<html lang="bg">/, '?lang=bg');
    assert.match(bgPage, /Вашите пратки/);
    const gone = await fetch(`${h.base}/c/${'x'.repeat(43)}`, {
      headers: { accept: 'text/html', 'accept-language': 'en' },
    });
    assert.equal(gone.status, 404);
    assert.match(gone.headers.get('content-type') ?? '', /text\/html/);
    assert.match(gone.headers.get('content-security-policy') ?? '', /default-src 'none'/);
    assert.match(await gone.text(), /<html lang="it">/, 'и страницата за грешка — на италиански');
    const goneEn = await fetch(`${h.base}/c/${'x'.repeat(43)}?lang=en`, {
      headers: { accept: 'text/html' },
    });
    assert.match(await goneEn.text(), /Link not valid/);
  });

  test('73: POD — само доставена доставка на този клиент; другият клиент вижда само своята спирка', async () => {
    const path = new URL(url).pathname;
    const delivery = await h.db.stop.findFirstOrThrow({
      where: { companyId: A.id, kind: 'DELIVERY' },
    });
    assert.equal(
      (await call(h, 'GET', `${path}/pod/${delivery.id}`, { origin: null })).status,
      404,
      'още не е доставена',
    );
    await h.db.stop.update({
      where: { id: delivery.id },
      data: { status: 'DONE', completedAt: new Date() },
    });
    const pod = await call(h, 'GET', `${path}/pod/${delivery.id}`, { origin: null });
    assert.equal(pod.status, 200);
    assert.equal(pod.body.subarray(0, 5).toString(), '%PDF-');
    assert.ok(pod.body.includes('Prova di consegna'), 'по подразбиране — италиански');
    const en = await call(h, 'GET', `${path}/pod/${delivery.id}?lang=en`, { origin: null });
    assert.ok(en.body.includes('Proof of delivery'), 'на езика на портала');

    const disp = await login(h, A.users.DISPATCHER);
    const l2 = await call(h, 'POST', `/api/v1/customers/${c2}/portal-link`, { cookie: disp });
    const p2 = new URL(l2.json.url as string).pathname;
    const v2 = await call(h, 'GET', p2, { origin: null });
    const stops = (v2.json.trips as { stops: { kind: string }[] }[])[0]!.stops;
    assert.deepEqual(
      stops.map((s) => s.kind),
      ['DELIVERY'],
      'само своята спирка',
    );
    await call(h, 'DELETE', `/api/v1/customers/${c2}/portal-link`, { cookie: disp });
    assert.equal((await call(h, 'GET', p2, { origin: null })).status, 404, 'отменен');
  });
});
