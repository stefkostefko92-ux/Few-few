import { test, before, after, describe } from 'node:test';
import assert from 'node:assert/strict';
import { assertXsd } from '../xsd.js';
import {
  enabled,
  startHarness,
  seedCompany,
  createUser,
  currentTotp,
  login,
  call,
  type Harness,
  type SeedCompany,
  type SeedUser,
} from './harness.js';
import { runPendingJobs } from '../../src/jobs/runner.js';
import { readTarGz } from '../../src/export/tar.js';

/** Делът на горивото във фактурата (SPEC инв. 90; чл. 83-bis, ал. 5-bis DL 112/2008). */

const skip = !enabled && 'нужен е TEST_DATABASE_URL към база *_test';

interface FuelJson {
  status: string;
  fuelClass: string | null;
  bp: number | null;
  period: string | null;
  quotaCents: number | null;
}
interface LineJson {
  tripId: string | null;
  description: string;
  quantity: number;
  unitPriceCents: number;
  regime: string;
  fuelClass: string | null;
  fuel: FuelJson;
}

describe('горивото във фактурата (М30)', { skip }, () => {
  let h: Harness;
  let A: SeedCompany;
  let B: SeedCompany;
  let mgr = '';
  let disp = '';
  let masterCookie = '';
  let master: SeedUser;
  /** Повторен вход като при другите мастър записи: паролата и кодът (стъпката се нулира за теста). */
  const reauth = async () => {
    await h.db.user.update({ where: { id: master.id }, data: { totpLastStep: null } });
    return { password: master.password, totpCode: currentTotp(master) };
  };
  let customerId = '';
  let bareCustomerId = '';
  let trailerId = '';

  const newCustomer = async (name: string): Promise<string> => {
    const c = await call(h, 'POST', '/api/v1/customers', {
      cookie: disp,
      body: {
        name,
        vatNumber: 'IT09876543217',
        address: 'Via Radici in Piano 5',
        postalCode: '41049',
        city: 'Sassuolo',
        province: 'MO',
        sdiCode: 'M5UXCR1',
      },
    });
    assert.equal(c.status, 201, JSON.stringify(c.json));
    return (c.json.customer as { id: string }).id;
  };

  const trip = async (body: object): Promise<string> => {
    const r = await call(h, 'POST', '/api/v1/trips', {
      cookie: disp,
      body: {
        date: '2026-11-10',
        vehicleId: A.vehicleId,
        stops: [
          { kind: 'PICKUP', name: 'Carico', address: 'Via A 1', city: 'Sassuolo' },
          { kind: 'DELIVERY', name: 'Scarico', address: 'Via B 2', city: 'Modena' },
        ],
        ...body,
      },
    });
    assert.equal(r.status, 201, JSON.stringify(r.json));
    return (r.json.trip as { id: string }).id;
  };

  const draft = async (customer: string, tripIds: string[]) => {
    const r = await call(h, 'POST', '/api/v1/invoices', {
      cookie: mgr,
      body: { customerId: customer, tripIds },
    });
    assert.equal(r.status, 201, JSON.stringify(r.json));
    return r.json.invoice as { id: string; lines: LineJson[] };
  };

  const contract = (customer: string, body: object, cookie = mgr) =>
    call(h, 'POST', `/api/v1/customers/${customer}/contracts`, { cookie, body });

  before(async () => {
    h = await startHarness();
    A = await seedCompany(h, 'alfa');
    B = await seedCompany(h, 'beta');
    mgr = await login(h, A.users.MANAGER);
    disp = await login(h, A.users.DISPATCHER);
    master = await createUser(h, 'master@carbonstealth.test', {
      totp: true,
      platformAdmin: true,
    });
    masterCookie = await login(h, master);
    await h.db.company.update({
      where: { id: A.id },
      data: {
        legalName: 'Trasporti Alfa S.r.l.',
        vatNumber: 'IT01234567890',
        taxCode: '01234567890',
        address: 'Via Emilia 10',
        postalCode: '40100',
        city: 'Bologna',
        province: 'BO',
      },
    });
    customerId = await newCustomer('Ceramiche Sassuolo S.p.A.');
    bareCustomerId = await newCustomer('Cliente senza contratto S.r.l.');
    const t = await call(h, 'POST', '/api/v1/trailers', {
      cookie: disp,
      body: { plate: 'XA123BC' },
    });
    assert.equal(t.status, 201, JSON.stringify(t.json));
    trailerId = (t.json.item as { id: string }).id;
  });
  after(async () => {
    await h?.close();
  });

  test('90: масата на камиона — цяло число 500–60 000 kg; ремаркето не я приема', async () => {
    const patch = (body: object) =>
      call(h, 'PATCH', `/api/v1/vehicles/${A.vehicleId}`, { cookie: disp, body });
    for (const massKg of [499, 60_001, 1.5, '40000']) {
      assert.equal((await patch({ massKg })).status, 400, `massKg ${String(massKg)}`);
    }
    const ok = await patch({ massKg: 40_000 });
    assert.equal(ok.status, 200, JSON.stringify(ok.json));
    assert.equal((ok.json.item as { massKg: number }).massKg, 40_000);
    const tr = await call(h, 'PATCH', `/api/v1/trailers/${trailerId}`, {
      cookie: disp,
      body: { massKg: 30_000 },
    });
    assert.equal(tr.status, 400);
  });

  test('90: договорът с клиента — MANAGER+, чужд клиент 404, същата дата 409, триене', async () => {
    const body = { validFrom: '2026-01-01', written: false, elements: ['a', 'b', 'c'] };
    assert.equal((await contract(customerId, body, disp)).status, 403);
    for (const bad of [
      { ...body, elements: ['z'] },
      { ...body, elements: ['a', 'a'] },
      { ...body, validFrom: '2026-13-01' },
      { ...body, note: 'x'.repeat(501) },
      { ...body, extra: true },
    ]) {
      assert.equal((await contract(customerId, bad)).status, 400, JSON.stringify(bad));
    }
    const ok = await contract(customerId, body);
    assert.equal(ok.status, 201, JSON.stringify(ok.json));
    const again = await contract(customerId, { ...body, written: true });
    assert.equal(again.status, 409);
    assert.equal(again.json.error, 'CONTRACT_EXISTS');

    const otherMgr = await login(h, B.users.MANAGER);
    assert.equal((await contract(customerId, body, otherMgr)).status, 404);
    assert.equal(
      (await call(h, 'GET', `/api/v1/customers/${customerId}/contracts`, { cookie: otherMgr }))
        .status,
      404,
    );

    const tmp = await contract(customerId, {
      validFrom: '2025-06-01',
      written: true,
      elements: [],
    });
    assert.equal(tmp.status, 201);
    const tmpId = (tmp.json.contract as { id: string }).id;
    assert.equal(
      (
        await call(h, 'DELETE', `/api/v1/customers/${customerId}/contracts/${tmpId}`, {
          cookie: otherMgr,
        })
      ).status,
      404,
    );
    const del = await call(h, 'DELETE', `/api/v1/customers/${customerId}/contracts/${tmpId}`, {
      cookie: mgr,
    });
    assert.equal(del.status, 200);

    const list = await call(h, 'GET', `/api/v1/customers/${customerId}/contracts`, { cookie: mgr });
    assert.equal(list.status, 200);
    assert.deepEqual(
      (list.json.contracts as { validFrom: string; written: boolean; elements: string[] }[]).map(
        (c) => [c.validFrom, c.written, c.elements],
      ),
      [['2026-01-01', false, ['a', 'b', 'c']]],
    );
    const audits = await h.db.auditLog.findMany({
      where: { companyId: A.id, action: { in: ['contract.create', 'contract.delete'] } },
    });
    assert.equal(audits.length, 3);
  });

  test('90: стойностите на MIT — само платформеният админ; замяна по тримесечие и клас', async () => {
    const value = {
      year: 2026,
      quarter: 4,
      fuelClass: 'D',
      minBp: 2_100,
      maxBp: 2_600,
      sourceUrl: 'https://www.mit.gov.it/documentazione/esempio',
      publishedOn: '2026-12-01',
    };
    const put = async (body: object, cookie = masterCookie) =>
      call(h, 'PUT', '/api/v1/master/fuel-incidence', {
        cookie,
        body: { ...body, ...(await reauth()) },
      });
    assert.equal((await put(value, await login(h, A.users.OWNER))).status, 403);
    // Без повторен вход — 401, като всеки запис в мастър панела.
    const bare = await call(h, 'PUT', '/api/v1/master/fuel-incidence', {
      cookie: masterCookie,
      body: value,
    });
    assert.equal(bare.status, 401);
    assert.equal(bare.json.error, 'REAUTH_FAILED');
    const wrong = await call(h, 'PUT', '/api/v1/master/fuel-incidence', {
      cookie: masterCookie,
      body: { ...value, password: 'sbagliata', totpCode: currentTotp(master) },
    });
    assert.equal(wrong.status, 401);
    for (const bad of [
      { ...value, minBp: 3_000 },
      { ...value, maxBp: 10_001 },
      { ...value, quarter: 5 },
      { ...value, fuelClass: 'E' },
      { ...value, sourceUrl: 'http://www.mit.gov.it/x' },
      // zod приема схемата без значение на регистъра и без „//“; CHECK-ът в базата — не (беше 500).
      { ...value, sourceUrl: 'HTTPS://www.mit.gov.it/x' },
      { ...value, sourceUrl: 'https:www.mit.gov.it/x' },
    ]) {
      assert.equal((await put(bad)).status, 400, JSON.stringify(bad));
    }
    assert.equal((await put(value)).status, 200);
    assert.equal((await put({ ...value, minBp: 2_050 })).status, 200);
    const list = await call(h, 'GET', '/api/v1/master/fuel-incidence', { cookie: masterCookie });
    const items = list.json.items as { id: string; fuelClass: string; minBp: number }[];
    assert.equal(items.length, 1);
    assert.equal(items[0]?.minBp, 2_050);

    const extra = await put({ ...value, fuelClass: 'A', minBp: 700, maxBp: 900 });
    const extraId = (extra.json.item as { id: string }).id;
    const delBare = await call(h, 'DELETE', `/api/v1/master/fuel-incidence/${extraId}`, {
      cookie: masterCookie,
    });
    assert.equal(delBare.status, 401);
    const del = await call(h, 'DELETE', `/api/v1/master/fuel-incidence/${extraId}`, {
      cookie: masterCookie,
      body: await reauth(),
    });
    assert.equal(del.status, 200);
    const sets = await h.db.auditLog.findMany({
      where: { action: { in: ['fuel_incidence.set', 'fuel_incidence.delete'] } },
    });
    assert.equal(sets.length, 4);
    // Паролата и кодът от повторния вход не влизат в одита.
    for (const a of sets) assert.doesNotMatch(JSON.stringify(a.meta), /password|totpCode/);
  });

  test('90: черновата показва статуса на всеки ред; издаването записва дела и не спира', async () => {
    const before = await trip({ date: '2026-10-20', customerId, priceCents: 50_000 });
    const ok = await trip({ customerId, priceCents: 100_000 });
    const coupled = await trip({ date: '2026-11-12', trailerId, customerId, priceCents: 80_000 });
    const inv = await draft(customerId, [before, ok, coupled]);
    assert.deepEqual(
      inv.lines.map((l) => [l.tripId, l.fuel.status]),
      [
        [before, 'NOT_REQUIRED'],
        [ok, 'OK'],
        [coupled, 'CLASS_UNKNOWN'],
      ],
    );
    assert.deepEqual(inv.lines[1]?.fuel, {
      status: 'OK',
      fuelClass: 'D',
      bp: 2_050,
      period: '2026-Q4',
      quotaCents: 20_500,
    });

    // Класът на композицията се избира на реда.
    const put = await call(h, 'PUT', `/api/v1/invoices/${inv.id}`, {
      cookie: mgr,
      body: {
        issueDate: new Date().toISOString().slice(0, 10),
        lines: inv.lines.map((l) => ({
          tripId: l.tripId,
          description: l.description,
          quantity: l.quantity,
          unitPriceCents: l.unitPriceCents,
          regime: l.regime,
          fuelClass: l.tripId === coupled ? 'C' : l.fuelClass,
        })),
      },
    });
    assert.equal(put.status, 200, JSON.stringify(put.json));
    const lines = (put.json.invoice as { lines: LineJson[] }).lines;
    assert.deepEqual(lines[2]?.fuel, {
      status: 'MIT_MISSING',
      fuelClass: 'C',
      bp: null,
      period: '2026-Q4',
      quotaCents: null,
    });

    const issued = await call(h, 'POST', `/api/v1/invoices/${inv.id}/issue`, { cookie: mgr });
    assert.equal(issued.status, 200, JSON.stringify(issued.json));
    const stored = await h.db.invoiceLine.findMany({
      where: { invoiceId: inv.id },
      orderBy: { seq: 'asc' },
    });
    assert.deepEqual(
      stored.map((l) => [l.fuelStatus, l.fuelClass, l.fuelBp, l.fuelPeriod, l.fuelQuotaCents]),
      [
        ['NOT_REQUIRED', null, null, null, null],
        ['OK', 'D', 2_050, '2026-Q4', 20_500],
        ['MIT_MISSING', 'C', null, '2026-Q4', null],
      ],
    );
    const pending = await h.db.auditLog.findFirst({
      where: { companyId: A.id, action: 'invoice.fuel_pending', entityId: inv.id },
    });
    assert.deepEqual(pending?.meta, { lines: [{ seq: 3, status: 'MIT_MISSING' }] });

    const year = Number(new Date().toISOString().slice(0, 4));
    const list = await call(h, 'GET', `/api/v1/invoices?year=${year}`, { cookie: mgr });
    const row = (list.json.invoices as { id: string; fuelPending: boolean }[]).find(
      (i) => i.id === inv.id,
    );
    assert.equal(row?.fuelPending, true);

    const xml = (
      await call(h, 'GET', `/api/v1/invoices/${inv.id}/fatturapa.xml`, { cookie: mgr })
    ).body.toString('utf8');
    assertXsd(xml);
    assert.equal(xml.match(/<AltriDatiGestionali>/g)?.length, 1);
    assert.match(xml, /<RiferimentoNumero>205\.00<\/RiferimentoNumero>/);
    assert.match(xml, /di cui quota carburante EUR 205,00 \(art\. 83-bis c\. 5-bis DL 112\/2008/);
    // Сумите не се променят: 2300 € основа + 22 %.
    assert.match(xml, /<ImportoTotaleDocumento>2806\.00<\/ImportoTotaleDocumento>/);

    const okLine = stored[1];
    assert.ok(okLine);
    await assert.rejects(
      h.db.invoiceLine.update({ where: { id: okLine.id }, data: { fuelQuotaCents: 1 } }),
    );
    await assert.rejects(
      h.db.invoiceLine.update({ where: { id: okLine.id }, data: { fuelStatus: 'MIT_MISSING' } }),
    );
  });

  test('90: писмен договор → не е нужен; клиент без договор → CONTRACT_UNKNOWN', async () => {
    const written = await contract(customerId, {
      validFrom: '2026-11-15',
      written: true,
      elements: ['a', 'b', 'c', 'c-bis', 'd', 'e', 'e-bis'],
    });
    assert.equal(written.status, 201);
    const early = await trip({ date: '2026-11-14', customerId, priceCents: 10_000 });
    const late = await trip({ date: '2026-11-20', customerId, priceCents: 10_000 });
    const inv = await draft(customerId, [early, late]);
    assert.deepEqual(
      inv.lines.map((l) => l.fuel.status),
      ['OK', 'NOT_REQUIRED'],
    );

    const bare = await trip({ date: '2026-11-20', customerId: bareCustomerId, priceCents: 10_000 });
    const inv2 = await draft(bareCustomerId, [bare]);
    assert.equal(inv2.lines[0]?.fuel.status, 'CONTRACT_UNKNOWN');
  });

  test('90: запис на черновата и издаване едновременно — едното чака другото, без 500', async () => {
    // Издаването вече пише във всеки ред; без заключване на фактурата записът може да даде deadlock.
    for (let i = 0; i < 4; i++) {
      const t = await trip({ date: '2026-11-21', customerId, priceCents: 10_000 });
      const inv = await draft(customerId, [t]);
      const body = {
        issueDate: new Date().toISOString().slice(0, 10),
        lines: inv.lines.map((l) => ({
          tripId: l.tripId,
          description: `${l.description} (${i})`,
          quantity: l.quantity,
          unitPriceCents: l.unitPriceCents,
          regime: l.regime,
          fuelClass: l.fuelClass,
        })),
      };
      const [saved, issued] = await Promise.all([
        call(h, 'PUT', `/api/v1/invoices/${inv.id}`, { cookie: mgr, body }),
        call(h, 'POST', `/api/v1/invoices/${inv.id}/issue`, { cookie: mgr }),
      ]);
      assert.ok(
        [200, 409].includes(saved.status),
        `PUT ${saved.status} ${JSON.stringify(saved.json)}`,
      );
      assert.equal(issued.status, 200, JSON.stringify(issued.json));
      if (saved.status === 409) assert.equal(saved.json.error, 'NOT_DRAFT');
    }
  });

  test('90: договорите влизат в пълния износ', async () => {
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
    ) as { transportContracts: { customerId: string }[] };
    assert.equal(data.transportContracts.filter((c) => c.customerId === customerId).length, 2);
  });
});
