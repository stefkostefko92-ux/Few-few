import { test, before, after, describe } from 'node:test';
import assert from 'node:assert/strict';
import { AiError, type OrderInput, type OrderModel } from '../../src/ai/vertex.js';
import { CONTRACT_VERSION } from '../../src/contract/document.js';
import type { ModelOrder } from '../../src/domain/ai-order-schema.js';
import {
  enabled,
  startHarness,
  seedCompany,
  login,
  call,
  type Harness,
  type SeedCompany,
} from './harness.js';

/**
 * Commessa draft from a document (SPEC inv. 108): module gate, roles, input checks, nothing persisted, customer
 * matching only inside the company, audit without content, provider refusals and the caps.
 */

const skip = !enabled && 'нужен е TEST_DATABASE_URL към база *_test';
const VAT = '01234567890';

const ORDER: ModelOrder = {
  customerName: 'Rossi Trasporti',
  customerVat: `IT${VAT}`,
  reference: 'ORD-9',
  loadDate: '2026-12-10',
  deliveryDate: '2026-12-11',
  price: '450.00',
  notes: 'SECRET-NOTE-42',
  stops: [
    {
      kind: 'PICKUP',
      name: 'Rossi',
      address: 'Via Po 5',
      city: 'Torino',
      postalCode: '10100',
      province: 'TO',
      country: 'IT',
      date: null,
      timeFrom: '08:00',
      timeTo: null,
      goods: 'Bancali',
      packages: 3,
      weightKg: 800,
      palletType: null,
      palletTypeName: null,
      pallets: null,
      dangerousGoods: null,
      notes: null,
    },
    {
      kind: 'DELIVERY',
      name: 'Verdi',
      address: 'Via Roma 1',
      city: 'Milano',
      postalCode: null,
      province: null,
      country: null,
      date: null,
      timeFrom: null,
      timeTo: null,
      goods: null,
      packages: null,
      weightKg: null,
      palletType: null,
      palletTypeName: null,
      pallets: null,
      dangerousGoods: null,
      notes: null,
    },
  ],
  remarks: ['Prezzo IVA esclusa'],
};

describe('commessa draft from a document (inv. 108)', { skip }, () => {
  let h: Harness;
  let A: SeedCompany;
  let B: SeedCompany;
  let owner = '';
  let admin = '';
  let disp = '';
  let viewer = '';
  let bOwner = '';
  const seen: OrderInput[] = [];
  let behave: () => Promise<{
    order: ModelOrder;
    usage: { input: number; output: number };
  }> = async () => ({ order: ORDER, usage: { input: 900, output: 200 } });
  const model: OrderModel = {
    id: 'claude-opus-5-5',
    extract: async (input) => {
      seen.push(input);
      return behave();
    },
  };

  const pdf = (body: Buffer, cookie: string) =>
    call(h, 'POST', '/api/v1/commesse/draft', { cookie, raw: body, type: 'application/pdf' });
  const text = (body: unknown, cookie: string) =>
    call(h, 'POST', '/api/v1/commesse/draft', { cookie, body });
  const onModule = (companyId: string) =>
    h.db.moduleConsent.create({
      data: {
        companyId,
        module: 'AI_ORDERS',
        contractVersion: CONTRACT_VERSION,
        enabledAt: new Date(),
      },
    });
  const audits = (companyId: string) =>
    h.db.auditLog.findMany({
      where: { companyId, action: 'commessa.ai_draft' },
      orderBy: { id: 'asc' },
    });

  before(async () => {
    h = await startHarness({}, { orderModel: model });
    A = await seedCompany(h, 'alfa');
    B = await seedCompany(h, 'beta');
    owner = await login(h, A.users.OWNER);
    admin = await login(h, A.users.ADMIN);
    disp = await login(h, A.users.DISPATCHER);
    viewer = await login(h, A.users.VIEWER);
    bOwner = await login(h, B.users.OWNER);
    await h.db.customer.create({
      data: { companyId: B.id, name: 'Rossi Trasporti', vatNumber: VAT },
    });
  });
  after(async () => {
    await h?.close();
  });

  test('module off → 409 MODULE_OFF and the model is never called', async () => {
    const r = await text({ text: 'ordine' }, owner);
    assert.equal(r.status, 409);
    assert.equal(r.json.error, 'MODULE_OFF');
    assert.equal(seen.length, 0);
  });

  test('VIEWER → 403', async () => {
    await onModule(A.id);
    await onModule(B.id);
    const r = await text({ text: 'ordine' }, viewer);
    assert.equal(r.status, 403);
  });

  test('customer of another company is never matched', async () => {
    const r = await text({ text: 'ordine Rossi' }, owner);
    assert.equal(r.status, 200, JSON.stringify(r.json));
    const draft = r.json.draft as { customerId: string | null };
    assert.equal(draft.customerId, null);
    assert.deepEqual(r.json.warnings, [{ code: 'CUSTOMER_NOT_FOUND' }]);
  });

  test('PDF: the draft comes back, nothing is saved, the audit has no content', async () => {
    const own = await h.db.customer.create({
      data: { companyId: A.id, name: 'Rossi Trasporti S.r.l.', vatNumber: `IT ${VAT}` },
    });
    const before = await h.db.commessa.count();
    const body = Buffer.concat([Buffer.from('%PDF-1.7\n'), Buffer.alloc(2000, 0x41)]);
    const r = await pdf(body, owner);
    assert.equal(r.status, 200, JSON.stringify(r.json));
    const draft = r.json.draft as { customerId: string; priceCents: number; stops: unknown[] };
    assert.equal(draft.customerId, own.id);
    assert.equal(draft.priceCents, 45000);
    assert.equal(draft.stops.length, 2);
    assert.deepEqual(r.json.notes, ['Prezzo IVA esclusa']);
    assert.equal(r.json.model, 'claude-opus-5-5');
    const last = seen.at(-1);
    assert.equal(last?.kind, 'pdf');
    assert.ok(last?.kind === 'pdf' && last.data.equals(body));
    assert.equal(await h.db.commessa.count(), before);
    const rows = await audits(A.id);
    const meta = rows.at(-1)?.meta as Record<string, unknown>;
    assert.deepEqual(Object.keys(meta).sort(), [
      'bytes',
      'input',
      'inputTokens',
      'outcome',
      'outputTokens',
      'stops',
      'warnings',
    ]);
    assert.equal(meta.input, 'pdf');
    assert.equal(meta.bytes, body.length);
    assert.equal(meta.outcome, 'ok');
    const metas = JSON.stringify(rows.map((x) => x.meta));
    assert.equal(metas.includes('SECRET-NOTE-42'), false);
    assert.equal(metas.includes('Rossi'), false);
  });

  test('text: the email body goes to the model as text', async () => {
    const r = await text({ text: '  Ordine 9: ritiro a Torino  ' }, owner);
    assert.equal(r.status, 200);
    const last = seen.at(-1);
    assert.deepEqual(last, { kind: 'text', text: 'Ordine 9: ritiro a Torino' });
  });

  test('bad inputs → 400 and no model call', async () => {
    const n = seen.length;
    assert.equal((await pdf(Buffer.from('hello'), owner)).json.error, 'NOT_PDF');
    assert.equal((await pdf(Buffer.alloc(0), owner)).status, 400);
    assert.equal((await text({ text: 'x'.repeat(20_001) }, owner)).status, 400);
    assert.equal((await text({ text: '   ' }, owner)).status, 400);
    assert.equal((await text({ text: 'x', extra: 1 }, owner)).status, 400);
    assert.equal(seen.length, n);
  });

  test('PDF over 10 MB → 413', async () => {
    const big = Buffer.concat([Buffer.from('%PDF-'), Buffer.alloc(10 * 1024 * 1024)]);
    assert.equal((await pdf(big, admin)).status, 413);
  });

  test('provider refusal → 422 AI_REFUSED, audited with the code', async () => {
    behave = async () => {
      throw new AiError('AI_REFUSED', 422);
    };
    const r = await text({ text: 'ordine' }, admin);
    assert.equal(r.status, 422);
    assert.equal(r.json.error, 'AI_REFUSED');
    const meta = (await audits(A.id)).at(-1)?.meta as Record<string, unknown>;
    assert.equal(meta.outcome, 'AI_REFUSED');
    behave = async () => ({ order: ORDER, usage: { input: 1, output: 1 } });
  });

  test('daily company cap → 429 AI_DAILY_LIMIT, other companies unaffected', async () => {
    const used = (await audits(A.id)).length;
    const left = h.config.aiOrdersDailyLimit - used;
    await h.db.auditLog.createMany({
      data: Array.from({ length: left }, () => ({
        companyId: A.id,
        action: 'commessa.ai_draft',
        entity: 'Commessa',
      })),
    });
    const n = seen.length;
    const r = await text({ text: 'ordine' }, admin);
    assert.equal(r.status, 429);
    assert.equal(r.json.error, 'AI_DAILY_LIMIT');
    assert.equal(seen.length, n);
    assert.equal((await text({ text: 'ordine' }, bOwner)).status, 200);
  });

  test('per-user limit: 10 in 10 minutes → 429 RATE_LIMITED', async () => {
    const statuses: number[] = [];
    for (let i = 0; i < 11; i++) statuses.push((await text({ text: '' }, disp)).status);
    assert.deepEqual(statuses.slice(0, 10), Array(10).fill(400));
    assert.equal(statuses[10], 429);
  });
});

describe('commessa draft without the Vertex setting (inv. 108)', { skip }, () => {
  let h: Harness;
  after(async () => {
    await h?.close();
  });

  test('module on, no setting → 503 AI_NOT_CONFIGURED', async () => {
    h = await startHarness();
    const A = await seedCompany(h, 'gamma');
    await h.db.moduleConsent.create({
      data: {
        companyId: A.id,
        module: 'AI_ORDERS',
        contractVersion: CONTRACT_VERSION,
        enabledAt: new Date(),
      },
    });
    const r = await call(h, 'POST', '/api/v1/commesse/draft', {
      cookie: await login(h, A.users.DISPATCHER),
      body: { text: 'ordine' },
    });
    assert.equal(r.status, 503);
    assert.equal(r.json.error, 'AI_NOT_CONFIGURED');
    assert.equal(await h.db.auditLog.count({ where: { action: 'commessa.ai_draft' } }), 0);
  });
});
