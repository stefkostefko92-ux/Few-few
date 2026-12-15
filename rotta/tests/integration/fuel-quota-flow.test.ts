import { test, before, after, describe } from 'node:test';
import assert from 'node:assert/strict';
import { assertXsd } from '../xsd.js';
import { login, call, type Harness, type SeedCompany, type SeedUser } from './harness.js';
import { runPendingJobs } from '../../src/jobs/runner.js';
import { readTarGz } from '../../src/export/tar.js';
import {
  skip,
  startFuelWorld,
  fuelHelpers,
  seedFuelRules,
  type FuelWorld,
  type LineJson,
} from './fuel-quota-fixture.js';

/**
 * Потокът на дела на горивото (SPEC инв. 90; чл. 83-bis, ал. 5-bis DL 112/2008): статусът на всеки ред в
 * черновата, издаването със запис на дела, XML по XSD, едновременният запис и издаване и износът на договорите.
 * Правилата, от които зависи (масата на камиона, договорът без писмена форма, стойността на MIT за клас D, Q4
 * 2026), се сеят в `before` със същите заявки като в `fuel-quota.test.ts`, където са проверени сами.
 */

describe('горивото във фактурата (М30): потокът', { skip }, () => {
  let w: FuelWorld;
  let h: Harness;
  let A: SeedCompany;
  let mgr = '';
  let disp = '';
  let master: SeedUser;
  let customerId = '';
  let bareCustomerId = '';
  let trailerId = '';
  const { trip, draft, contract } = fuelHelpers(() => ({ h, A, mgr, disp, master }));

  before(async () => {
    w = await startFuelWorld();
    ({ h, A, mgr, disp, master, customerId, bareCustomerId, trailerId } = w);
    await seedFuelRules(w);
  });
  after(async () => {
    await h?.close();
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
