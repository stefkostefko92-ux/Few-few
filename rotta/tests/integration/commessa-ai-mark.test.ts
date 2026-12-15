import { test, before, after, describe } from 'node:test';
import assert from 'node:assert/strict';
import type { OrderInput, OrderModel } from '../../src/ai/vertex.js';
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
import { commessaBody, type CommessaJson } from './commesse-fixtures.js';

/**
 * Commessa от чернова на AI (SPEC инв. 108): знакът „Da bozza IA“ се записва само при създаване и не се сменя;
 * таванът на платформата брои всички фирми заедно.
 */

const skip = !enabled && 'нужен е TEST_DATABASE_URL към база *_test';

const ORDER: ModelOrder = {
  customerName: null,
  customerVat: null,
  reference: 'ORD-1',
  loadDate: '2027-01-10',
  deliveryDate: null,
  price: null,
  notes: null,
  stops: [],
  remarks: [],
};

describe('commessa from an AI draft: the mark and the platform cap (inv. 108)', { skip }, () => {
  let h: Harness;
  let A: SeedCompany;
  let B: SeedCompany;
  let customer = '';
  let calls = 0;
  const model: OrderModel = {
    id: 'claude-opus-5-5',
    extract: async (_input: OrderInput) => {
      calls++;
      return { order: ORDER, usage: { input: 10, output: 5 } };
    },
  };
  const draft = (cookie: string) =>
    call(h, 'POST', '/api/v1/commesse/draft', { cookie, body: { text: 'ordine' } });

  before(async () => {
    h = await startHarness(
      { aiOrdersDailyLimit: 100, aiPlatformDailyLimit: 2 },
      { orderModel: model },
    );
    A = await seedCompany(h, 'alfa');
    B = await seedCompany(h, 'beta');
    for (const c of [A, B]) {
      await h.db.moduleConsent.create({
        data: {
          companyId: c.id,
          module: 'AI_ORDERS',
          contractVersion: CONTRACT_VERSION,
          enabledAt: new Date(),
        },
      });
    }
    const disp = await login(h, A.users.DISPATCHER);
    const r = await call(h, 'POST', '/api/v1/customers', {
      cookie: disp,
      body: { name: 'Ceramiche Sassuolo', address: 'x' },
    });
    customer = (r.json.customer as { id: string }).id;
  });
  after(async () => {
    await h?.close();
  });

  test('108: aiDraft is stored on create, audited, returned and never changed', async () => {
    const disp = await login(h, A.users.DISPATCHER);
    const made = await call(h, 'POST', '/api/v1/commesse', {
      cookie: disp,
      body: { ...commessaBody(customer), aiDraft: true },
    });
    assert.equal(made.status, 201, JSON.stringify(made.json));
    const c = made.json.commessa as CommessaJson & { aiDraft: boolean };
    assert.equal(c.aiDraft, true);
    const log = await h.db.auditLog.findFirstOrThrow({
      where: { action: 'commessa.create', entityId: c.id },
    });
    assert.deepEqual(log.meta, { stops: 2, aiDraft: true });

    const plain = await call(h, 'POST', '/api/v1/commesse', {
      cookie: disp,
      body: commessaBody(customer),
    });
    assert.equal((plain.json.commessa as { aiDraft: boolean }).aiDraft, false);

    const put = await call(h, 'PUT', `/api/v1/commesse/${c.id}`, {
      cookie: disp,
      body: { ...commessaBody(customer), aiDraft: false },
    });
    assert.equal(put.status, 400, 'the mark is not an editable field');
    const edited = await call(h, 'PUT', `/api/v1/commesse/${c.id}`, {
      cookie: disp,
      body: { ...commessaBody(customer), reference: 'ORD-2' },
    });
    assert.equal(edited.status, 200, JSON.stringify(edited.json));
    assert.equal((edited.json.commessa as { aiDraft: boolean }).aiDraft, true);
  });

  test('108: the platform cap counts every company → 503 AI_PLATFORM_LIMIT', async () => {
    assert.equal((await draft(await login(h, A.users.DISPATCHER))).status, 200);
    assert.equal((await draft(await login(h, B.users.DISPATCHER))).status, 200);
    const before = calls;
    const r = await draft(await login(h, A.users.ADMIN));
    assert.equal(r.status, 503);
    assert.equal(r.json.error, 'AI_PLATFORM_LIMIT');
    assert.equal(calls, before, 'the refused request never reached the model');
  });
});
