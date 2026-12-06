import { test, before, after, describe, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { Writable } from 'node:stream';
import { createLogger } from '../../src/logger.js';
import { purgeExpired } from '../../src/services/maintenance.js';
import { deliverWebhooks } from '../../src/webhooks/deliver.js';
import { WebhookSendError, type WebhookRequest } from '../../src/webhooks/transport.js';
import {
  enabled,
  startHarness,
  seedCompany,
  login,
  call,
  createTrip,
  type Harness,
  type SeedCompany,
} from './harness.js';
import { disableApi, enableApi, reauth } from './api-fixture.js';

/** Доставката на уебхуците от работника (SPEC инв. 105): подпис, повторни опити, спиране, срок. */

const skip = !enabled && 'нужен е TEST_DATABASE_URL към база *_test';
const MIN = 60_000;
const logger = createLogger(new Writable({ write: (_c, _e, cb) => cb() }));

describe('уебхуци: доставката (инв. 105)', { skip }, () => {
  let h: Harness;
  let A: SeedCompany;
  let admin = '';
  let disp = '';
  let hookId = '';
  let secret = '';
  const sent: WebhookRequest[] = [];

  const reply =
    (status: number | WebhookSendError) =>
    async (r: WebhookRequest): Promise<{ status: number }> => {
      sent.push(r);
      if (status instanceof WebhookSendError) throw status;
      return { status };
    };
  const run = (status: number | WebhookSendError, now = new Date()) =>
    deliverWebhooks({ db: h.db, config: h.config, logger, transport: reply(status) }, now);
  const pending = () =>
    h.db.webhookDelivery.findMany({ where: { endpointId: hookId, status: 'PENDING' } });

  before(async () => {
    h = await startHarness();
    A = await seedCompany(h, 'alfa');
    admin = await login(h, A.users.ADMIN);
    disp = await login(h, A.users.DISPATCHER);
    await enableApi(h, A.id, A.users.OWNER.id);
    const r = await call(h, 'POST', '/api/v1/webhooks', {
      cookie: admin,
      body: {
        url: 'https://erp.example.com/hooks/rotta',
        events: ['trip.created', 'stop.status_changed'],
        ...(await reauth(h, A.users.ADMIN)),
      },
    });
    assert.equal(r.status, 201, JSON.stringify(r.json));
    hookId = (r.json.webhook as { id: string }).id;
    secret = String(r.json.secret);
  });
  beforeEach(async () => {
    sent.length = 0;
    await h.db.webhookDelivery.deleteMany({ where: { endpointId: hookId } });
    await h.db.webhookEndpoint.update({
      where: { id: hookId },
      data: {
        active: true,
        disabledAt: null,
        disabledReason: null,
        failureCount: 0,
        url: 'https://erp.example.com/hooks/rotta',
      },
    });
  });
  after(async () => {
    await h?.close();
  });

  test('105: 2xx — signed POST with the headers, body {id,type,createdAt,data} without names; once', async () => {
    const t = await createTrip(h, disp, A.drivers[0]!.id);
    const out = await run(204);
    assert.equal(out.delivered, 1);
    assert.equal(sent.length, 1);
    const req = sent[0]!;
    assert.equal(req.url, 'https://erp.example.com/hooks/rotta');
    assert.equal(req.headers['content-type'], 'application/json');
    assert.equal(req.headers['user-agent'], 'Rotta-Webhooks/1');
    assert.equal(req.headers['rotta-event-type'], 'trip.created');
    const body = JSON.parse(req.body) as Record<string, unknown>;
    assert.deepEqual(Object.keys(body), ['id', 'type', 'createdAt', 'data']);
    assert.equal(req.headers['rotta-event-id'], body.id);
    assert.equal((body.data as { tripId: string }).tripId, t.tripId);
    for (const hidden of ['Autista1', 'Via Roma', 'Cliente 1'])
      assert.ok(!req.body.includes(hidden));
    const m = /^t=(\d+),v1=([0-9a-f]{64})$/.exec(req.headers['rotta-signature'] ?? '');
    assert.ok(m, req.headers['rotta-signature']);
    const expect = createHmac('sha256', secret).update(`${m[1]}.${req.body}`).digest('hex');
    assert.equal(m[2], expect);
    const d = await h.db.webhookDelivery.findFirstOrThrow({ where: { endpointId: hookId } });
    assert.equal(d.status, 'DELIVERED');
    assert.equal(d.attempts, 1);
    assert.equal(d.lastStatus, 204);
    assert.ok(d.deliveredAt);
    await run(200);
    assert.equal(sent.length, 1);
  });

  test('105: failures back off 1 min, 5 min …; 3xx is a failure; the error is a kind only; the 7th ends it', async () => {
    await createTrip(h, disp, A.drivers[0]!.id);
    const t0 = new Date();
    await run(500, t0);
    let [d] = await pending();
    assert.equal(d!.attempts, 1);
    assert.equal(d!.lastStatus, 500);
    assert.equal(d!.lastError, 'HTTP_500');
    assert.equal(d!.nextAttemptAt.getTime(), t0.getTime() + MIN);
    await run(500, new Date(t0.getTime() + 30_000));
    assert.equal(sent.length, 1);
    await run(302, new Date(t0.getTime() + MIN));
    [d] = await pending();
    assert.equal(d!.attempts, 2);
    assert.equal(d!.lastError, 'HTTP_302');
    assert.equal(d!.nextAttemptAt.getTime(), t0.getTime() + MIN + 5 * MIN);
    await run(new WebhookSendError('TIMEOUT'), new Date(t0.getTime() + 6 * MIN));
    [d] = await pending();
    assert.equal(d!.lastError, 'TIMEOUT');
    assert.equal(d!.lastStatus, null);
    await h.db.webhookDelivery.update({ where: { id: d!.id }, data: { attempts: 6 } });
    await run(503, new Date(t0.getTime() + 3 * 86_400_000));
    const last = await h.db.webhookDelivery.findUniqueOrThrow({ where: { id: d!.id } });
    assert.equal(last.status, 'FAILED');
    assert.equal(last.attempts, 7);
    const hook = await h.db.webhookEndpoint.findUniqueOrThrow({ where: { id: hookId } });
    assert.equal(hook.failureCount, 1);
  });

  test('105: 5 failed deliveries in a row disable the endpoint, audit, cancel the rest; a success resets', async () => {
    for (let i = 0; i < 6; i += 1) await createTrip(h, disp, A.drivers[0]!.id);
    const rows = await pending();
    assert.equal(rows.length, 6);
    await h.db.webhookEndpoint.update({ where: { id: hookId }, data: { failureCount: 3 } });
    await run(200);
    assert.equal(
      (await h.db.webhookEndpoint.findUniqueOrThrow({ where: { id: hookId } })).failureCount,
      0,
    );

    for (let i = 0; i < 6; i += 1) await createTrip(h, disp, A.drivers[0]!.id);
    const due = await pending();
    await h.db.webhookDelivery.updateMany({
      where: { id: { in: due.slice(0, 5).map((d) => d.id) } },
      data: { attempts: 6 },
    });
    await h.db.webhookDelivery.update({
      where: { id: due[5]!.id },
      data: { nextAttemptAt: new Date(Date.now() + 3_600_000) },
    });
    await run(500);
    const hook = await h.db.webhookEndpoint.findUniqueOrThrow({ where: { id: hookId } });
    assert.equal(hook.active, false);
    assert.equal(hook.disabledReason, 'FAILURES');
    assert.ok(hook.disabledAt);
    const rest = await h.db.webhookDelivery.findUniqueOrThrow({ where: { id: due[5]!.id } });
    assert.equal(rest.status, 'CANCELLED');
    const log = await h.db.auditLog.findFirst({
      where: { companyId: A.id, action: 'webhook.disabled', entityId: hookId },
    });
    assert.ok(log);
    assert.equal(log.actorUserId, null);
  });

  test('105: module off → pending cancelled, nothing sent; private address at send time → BLOCKED_ADDRESS', async () => {
    await createTrip(h, disp, A.drivers[0]!.id);
    await disableApi(h, A.id);
    await run(200);
    await enableApi(h, A.id, A.users.OWNER.id);
    assert.equal(sent.length, 0);
    const [d] = await h.db.webhookDelivery.findMany({ where: { endpointId: hookId } });
    assert.equal(d!.status, 'CANCELLED');

    await createTrip(h, disp, A.drivers[0]!.id);
    await h.db.webhookEndpoint.update({
      where: { id: hookId },
      data: { url: 'https://127.0.0.1/x' },
    });
    await run(200);
    assert.equal(sent.length, 0);
    const [p] = await pending();
    assert.equal(p!.lastError, 'BLOCKED_ADDRESS');
    assert.equal(p!.attempts, 1);
  });

  test('105: a secret that does not decrypt → SECRET, counted as a failure like any other', async () => {
    await h.db.webhookDelivery.deleteMany({ where: { endpointId: hookId } });
    const ep = await h.db.webhookEndpoint.findUniqueOrThrow({ where: { id: hookId } });
    await h.db.webhookEndpoint.update({
      where: { id: hookId },
      data: { url: 'https://erp.example.com/hooks', secretEnc: 'v1.rotto' },
    });
    try {
      await createTrip(h, disp, A.drivers[0]!.id);
      await run(200);
      assert.equal(sent.length, 0);
      const [p] = await pending();
      assert.equal(p!.lastError, 'SECRET');
      assert.equal(p!.attempts, 1);
    } finally {
      await h.db.webhookEndpoint.update({
        where: { id: hookId },
        data: { secretEnc: ep.secretEnc, url: ep.url },
      });
    }
  });

  test('105: two workers at once send each delivery once (SKIP LOCKED); retry starts over', async () => {
    for (let i = 0; i < 4; i += 1) await createTrip(h, disp, A.drivers[0]!.id);
    await Promise.all([run(200), run(200), run(200)]);
    assert.equal(sent.length, 4);
    assert.equal(new Set(sent.map((r) => r.headers['rotta-event-id'])).size, 4);

    const d = await h.db.webhookDelivery.findFirstOrThrow({ where: { endpointId: hookId } });
    await h.db.webhookDelivery.update({
      where: { id: d.id },
      data: { status: 'FAILED', attempts: 7 },
    });
    const path = `/api/v1/webhooks/${hookId}/deliveries`;
    const list = await call(h, 'GET', path, { cookie: admin });
    assert.equal(list.status, 200);
    assert.equal((list.json.deliveries as unknown[]).length, 4);
    const again = await call(h, 'POST', `${path}/${d.id}/retry`, { cookie: admin });
    assert.equal(again.status, 200, JSON.stringify(again.json));
    const back = await h.db.webhookDelivery.findUniqueOrThrow({ where: { id: d.id } });
    assert.equal(back.status, 'PENDING');
    assert.equal(back.attempts, 0);
    const twice = await call(h, 'POST', `${path}/${d.id}/retry`, { cookie: admin });
    assert.equal(twice.status, 409);
  });

  test('105: the OWNER turns API off → waiting deliveries (also in backoff) are CANCELLED, none leave after it is back on', async () => {
    await createTrip(h, disp, A.drivers[0]!.id);
    const t0 = new Date();
    await run(503, t0);
    assert.equal((await pending()).length, 1, 'in backoff after the first failure');
    const owner = await login(h, A.users.OWNER);
    try {
      const off = await call(h, 'POST', '/api/v1/modules/API/disable', {
        cookie: owner,
        body: await reauth(h, A.users.OWNER),
      });
      assert.equal(off.status, 200, JSON.stringify(off.json));
      assert.equal((await pending()).length, 0);
    } finally {
      await enableApi(h, A.id, A.users.OWNER.id);
    }
    sent.length = 0;
    await run(200, new Date(t0.getTime() + 2 * MIN));
    assert.equal(sent.length, 0, 'old events never leave after the module is back on');
  });

  test('105: deliveries are purged 30 days after they were made', async () => {
    await createTrip(h, disp, A.drivers[0]!.id);
    await createTrip(h, disp, A.drivers[0]!.id);
    const [old, recent] = await h.db.webhookDelivery.findMany({ where: { endpointId: hookId } });
    const now = Date.now();
    await h.db.webhookDelivery.update({
      where: { id: old!.id },
      data: { createdAt: new Date(now - 31 * 86_400_000) },
    });
    await h.db.webhookDelivery.update({
      where: { id: recent!.id },
      data: { createdAt: new Date(now - 29 * 86_400_000) },
    });
    const out = await purgeExpired(h.db, new Date(now));
    assert.equal(out.webhookDeliveries, 1);
    assert.equal(await h.db.webhookDelivery.count({ where: { id: old!.id } }), 0);
    assert.equal(await h.db.webhookDelivery.count({ where: { id: recent!.id } }), 1);
  });
});
