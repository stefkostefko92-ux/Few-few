import { test, before, after, describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  enabled,
  startHarness,
  seedCompany,
  login,
  createTrip,
  type Harness,
  type SeedCompany,
} from './harness.js';
import { api, customerOf, enableApi, insertKey, orderBody } from './api-fixture.js';

/** Поръчките, клиентите и POD през публичното API (SPEC инв. 104). */

const skip = !enabled && 'нужен е TEST_DATABASE_URL към база *_test';
const DAY = 86_400_000;

describe('публичното API: поръчки, клиенти, POD (инв. 104)', { skip }, () => {
  let h: Harness;
  let A: SeedCompany;
  let B: SeedCompany;
  let disp = '';
  let orders = { id: '', token: '' };
  let trips = { id: '', token: '' };
  let pod = { id: '', token: '' };
  let cA = '';
  let cB = '';

  before(async () => {
    h = await startHarness();
    A = await seedCompany(h, 'alfa');
    B = await seedCompany(h, 'beta');
    disp = await login(h, A.users.DISPATCHER);
    await enableApi(h, A.id, A.users.OWNER.id);
    await enableApi(h, B.id, B.users.OWNER.id);
    orders = await insertKey(h, A.id, ['orders:write']);
    trips = await insertKey(h, A.id, ['trips:read']);
    pod = await insertKey(h, A.id, ['pod:read']);
    cA = (await customerOf(h, A.id)).id;
    cB = (await customerOf(h, B.id, 'Altro Srl')).id;
  });
  after(async () => {
    await h?.close();
  });

  test('104: customers — only the company’s own, only id, name and VAT; needs orders:write', async () => {
    const r = await api(h, 'GET', '/customers', orders.token);
    assert.equal(r.status, 200, JSON.stringify(r.json));
    assert.deepEqual(r.json.customers, [
      { id: cA, name: 'Cliente Srl', vatNumber: 'IT01234567890' },
    ]);
    const denied = await api(h, 'GET', '/customers', trips.token);
    assert.equal(denied.status, 403);
    assert.equal(denied.json.error, 'SCOPE');
  });

  test('104: POST /orders — 201 commessa without an author, audit with the key; a repeated externalId → 200, same one', async () => {
    const made = await api(h, 'POST', '/orders', orders.token, orderBody(cA, 'ERP-1'));
    assert.equal(made.status, 201, JSON.stringify(made.json));
    const order = made.json.order as Record<string, unknown>;
    assert.equal(order.externalId, 'ERP-1');
    assert.equal(order.state, 'DA_PIANIFICARE');
    assert.match(String(order.code), /^\d+\/\d{4}$/);
    const row = await h.db.commessa.findUniqueOrThrow({ where: { id: String(order.id) } });
    assert.equal(row.createdById, null);
    assert.equal(row.companyId, A.id);
    const log = await h.db.auditLog.findFirstOrThrow({
      where: { companyId: A.id, action: 'commessa.create', entityId: row.id },
    });
    assert.equal(log.actorUserId, null);
    assert.equal((log.meta as Record<string, unknown>).apiKeyId, orders.id);

    const again = await api(h, 'POST', '/orders', orders.token, orderBody(cA, 'ERP-1'));
    assert.equal(again.status, 200);
    assert.equal(again.headers.get('idempotent-replayed'), 'true');
    assert.equal((again.json.order as Record<string, unknown>).id, order.id);
    assert.equal(await h.db.commessa.count({ where: { companyId: A.id, externalId: 'ERP-1' } }), 1);

    // Едновременно с един и същ externalId: една нова, останалите — същата.
    const race = await Promise.all(
      Array.from({ length: 5 }, () =>
        api(h, 'POST', '/orders', orders.token, orderBody(cA, 'ERP-R')),
      ),
    );
    assert.deepEqual(race.map((r) => r.status).sort(), [200, 200, 200, 200, 201]);
    assert.equal(new Set(race.map((r) => (r.json.order as { id: string }).id)).size, 1);

    // Без externalId — всяка заявка е нова.
    const n1 = await api(h, 'POST', '/orders', orders.token, orderBody(cA));
    const n2 = await api(h, 'POST', '/orders', orders.token, orderBody(cA));
    assert.equal(n1.status, 201);
    assert.equal(n2.status, 201);
    assert.notEqual((n1.json.order as { id: string }).id, (n2.json.order as { id: string }).id);
  });

  test('104: POST /orders refuses a foreign customer, unknown fields, no delivery, a long externalId, a missing scope', async () => {
    assert.equal((await api(h, 'POST', '/orders', orders.token, orderBody(cB))).status, 404);
    const extra = { ...orderBody(cA), driverId: A.drivers[0]!.id };
    assert.equal((await api(h, 'POST', '/orders', orders.token, extra)).status, 400);
    const noDelivery = {
      ...orderBody(cA),
      stops: [{ kind: 'PICKUP', name: 'Magazzino', address: 'Via Emilia 1' }],
    };
    const nd = await api(h, 'POST', '/orders', orders.token, noDelivery);
    assert.equal(nd.status, 400);
    assert.equal(nd.json.error, 'DELIVERY_REQUIRED');
    const long = await api(h, 'POST', '/orders', orders.token, orderBody(cA, 'x'.repeat(65)));
    assert.equal(long.status, 400);
    const scope = await api(h, 'POST', '/orders', trips.token, orderBody(cA));
    assert.equal(scope.status, 403);
  });

  test('104: GET /orders/:id — own with the state, foreign 404, no driver', async () => {
    const made = await api(h, 'POST', '/orders', orders.token, orderBody(cA, 'ERP-GET'));
    const id = (made.json.order as { id: string }).id;
    const r = await api(h, 'GET', `/orders/${id}`, orders.token);
    assert.equal(r.status, 200);
    const order = r.json.order as Record<string, unknown>;
    assert.equal(order.state, 'DA_PIANIFICARE');
    assert.equal(order.trip, null);
    assert.equal((order.stops as unknown[]).length, 2);
    const kB = await insertKey(h, B.id, ['orders:write']);
    const foreign = await api(h, 'POST', '/orders', kB.token, orderBody(cB, 'ERP-B'));
    const fid = (foreign.json.order as { id: string }).id;
    assert.equal((await api(h, 'GET', `/orders/${fid}`, orders.token)).status, 404);
    assert.equal((await api(h, 'GET', '/orders/not-a-uuid', orders.token)).status, 404);
  });

  test('104: pod.pdf — only a done delivery, audit with the key; pickup and pending 404; needs pod:read', async () => {
    const t = await createTrip(h, disp, A.drivers[0]!.id);
    const [pickup, delivery] = t.stopIds as [string, string];
    assert.equal((await api(h, 'GET', `/stops/${delivery}/pod.pdf`, pod.token)).status, 404);
    await h.db.stop.updateMany({
      where: { id: { in: [pickup, delivery] } },
      data: { status: 'DONE', completedAt: new Date() },
    });
    const r = await api(h, 'GET', `/stops/${delivery}/pod.pdf`, pod.token);
    assert.equal(r.status, 200);
    assert.match(r.headers.get('content-type') ?? '', /application\/pdf/);
    assert.equal(r.body.subarray(0, 4).toString(), '%PDF');
    const log = await h.db.auditLog.findFirstOrThrow({
      where: { companyId: A.id, action: 'pod.download', entityId: delivery },
    });
    assert.equal(log.actorUserId, null);
    assert.equal((log.meta as Record<string, unknown>).apiKeyId, pod.id);
    assert.equal((await api(h, 'GET', `/stops/${pickup}/pod.pdf`, pod.token)).status, 404);
    assert.equal((await api(h, 'GET', `/stops/${delivery}/pod.pdf`, trips.token)).status, 403);
  });

  test('104: expired subscription — writes 402, reading works', async () => {
    await h.db.company.update({
      where: { id: A.id },
      data: { trialUntil: new Date(Date.now() - DAY), paidUntil: null },
    });
    try {
      const w = await api(h, 'POST', '/orders', orders.token, orderBody(cA));
      assert.equal(w.status, 402);
      assert.equal(w.json.error, 'SUBSCRIPTION_EXPIRED');
      assert.equal((await api(h, 'GET', '/customers', orders.token)).status, 200);
    } finally {
      await h.db.company.update({
        where: { id: A.id },
        data: { trialUntil: new Date(Date.now() + 30 * DAY) },
      });
    }
  });
});
