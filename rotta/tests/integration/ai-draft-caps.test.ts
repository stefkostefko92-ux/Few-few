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
  ORIGIN,
  type Harness,
  type SeedCompany,
} from './harness.js';

/**
 * Commessa draft from a document (SPEC inv. 108): the company cap counts requests still in flight, a client that
 * goes away aborts the model call (and it is audited), and model text with NUL never reaches the database query.
 */

const skip = !enabled && 'нужен е TEST_DATABASE_URL към база *_test';

const ORDER: ModelOrder = {
  customerName: 'Rossi\u0000 Trasporti',
  customerVat: 'IT\u000001234567890',
  reference: 'ORD-1',
  loadDate: '2026-12-10',
  deliveryDate: null,
  price: null,
  notes: null,
  stops: [],
  remarks: [],
};

type Gate = { open: () => void; wait: Promise<void> };
const gate = (): Gate => {
  let open = () => {};
  const wait = new Promise<void>((r) => (open = r));
  return { open, wait };
};

describe('commessa draft: in-flight cap, abort, NUL (inv. 108)', { skip }, () => {
  let h: Harness;
  let A: SeedCompany;
  let admin = '';
  let disp = '';
  let held: Gate | null = null;
  const signals: (AbortSignal | undefined)[] = [];
  const model: OrderModel = {
    id: 'claude-opus-5-5',
    extract: async (_input: OrderInput, signal?: AbortSignal) => {
      signals.push(signal);
      if (held) {
        const g = held;
        await new Promise<void>((resolve, reject) => {
          void g.wait.then(resolve);
          signal?.addEventListener('abort', () => reject(new Error('aborted')), { once: true });
        });
      }
      return { order: ORDER, usage: { input: 10, output: 5 } };
    },
  };
  const draft = (cookie: string) =>
    call(h, 'POST', '/api/v1/commesse/draft', { cookie, body: { text: 'ordine' } });
  const audits = () =>
    h.db.auditLog.findMany({
      where: { companyId: A.id, action: 'commessa.ai_draft' },
      orderBy: { id: 'asc' },
    });
  const settle = async (until: () => Promise<boolean>) => {
    for (let i = 0; i < 100 && !(await until()); i++) {
      await new Promise((r) => setTimeout(r, 20));
    }
  };

  before(async () => {
    h = await startHarness({ aiOrdersDailyLimit: 3 }, { orderModel: model });
    A = await seedCompany(h, 'alfa');
    admin = await login(h, A.users.ADMIN);
    disp = await login(h, A.users.DISPATCHER);
    await h.db.moduleConsent.create({
      data: {
        companyId: A.id,
        module: 'AI_ORDERS',
        contractVersion: CONTRACT_VERSION,
        enabledAt: new Date(),
      },
    });
  });
  after(async () => {
    await h?.close();
  });

  test('NUL from the model: 200, no customer, audited ok', async () => {
    const r = await draft(admin);
    assert.equal(r.status, 200);
    const body = r.json as { draft: { customerId: string | null }; warnings: { code: string }[] };
    assert.equal(body.draft.customerId, null);
    assert.ok(body.warnings.some((w) => w.code === 'CUSTOMER_NOT_FOUND'));
    assert.equal(((await audits()).at(-1)?.meta as Record<string, unknown>).outcome, 'ok');
    assert.ok(signals.at(-1) instanceof AbortSignal, 'the model gets an abort signal');
  });

  test('client goes away → the model call is aborted and audited as CLIENT_CLOSED', async () => {
    held = gate();
    const ac = new AbortController();
    const pending = fetch(`${h.base}/api/v1/commesse/draft`, {
      method: 'POST',
      headers: { origin: ORIGIN, cookie: admin, 'content-type': 'application/json' },
      body: JSON.stringify({ text: 'ordine' }),
      signal: ac.signal,
    }).catch(() => null);
    const before = signals.length;
    await settle(async () => signals.length > before);
    ac.abort();
    await pending;
    await settle(async () => (await audits()).length === 2);
    assert.equal(signals.at(-1)?.aborted, true);
    assert.equal(
      ((await audits()).at(-1)?.meta as Record<string, unknown>).outcome,
      'CLIENT_CLOSED',
    );
    held = null;
  });

  test('requests in flight count toward the company cap', async () => {
    // Used: 2 of 3. One request held in flight → the next one is refused before the model is called.
    held = gate();
    const g = held;
    const first = draft(disp);
    const before = signals.length;
    await settle(async () => signals.length > before);
    const second = await draft(admin);
    assert.equal(second.status, 429);
    assert.equal(second.json.error, 'AI_DAILY_LIMIT');
    assert.equal(signals.length, before + 1, 'the refused request never reached the model');
    g.open();
    assert.equal((await first).status, 200);
    held = null;
    // After it finished the cap is reached by the audit rows alone.
    assert.equal((await draft(admin)).status, 429);
  });
});
