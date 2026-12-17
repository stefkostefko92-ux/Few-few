import { test, before, after, describe } from 'node:test';
import assert from 'node:assert/strict';
import { decryptSecret } from '../../src/auth/crypto.js';
import {
  enabled,
  startHarness,
  seedCompany,
  login,
  call,
  type Harness,
  type SeedCompany,
} from './harness.js';
import { api, customerOf, enableApi, insertKey, reauth } from './api-fixture.js';

/** Управлението на уебхуците (SPEC инв. 105). Събитията и доставката — webhook-events / webhook-delivery. */

const skip = !enabled && 'нужен е TEST_DATABASE_URL към база *_test';
const EVENTS = ['trip.created', 'stop.status_changed'];

describe('уебхуци: управление (инв. 105)', { skip }, () => {
  let h: Harness;
  let A: SeedCompany;
  let B: SeedCompany;
  let admin = '';
  let adminB = '';
  let disp = '';

  before(async () => {
    h = await startHarness();
    A = await seedCompany(h, 'alfa');
    B = await seedCompany(h, 'beta');
    admin = await login(h, A.users.ADMIN);
    adminB = await login(h, B.users.ADMIN);
    disp = await login(h, A.users.DISPATCHER);
  });
  after(async () => {
    await h?.close();
  });

  const create = async (cookie: string, url: string, events = EVENTS, u = A.users.ADMIN) =>
    call(h, 'POST', '/api/v1/webhooks', {
      cookie,
      body: { url, events, ...(await reauth(h, u)) },
    });

  test('105: module off → 409; DISPATCHER 403; without reauth 401; bad URL and events 400', async () => {
    const off = await create(adminB, 'https://erp.example.com/h', EVENTS, B.users.ADMIN);
    assert.equal(off.status, 409);
    assert.equal(off.json.error, 'MODULE_OFF');
    await enableApi(h, A.id, A.users.OWNER.id);
    assert.equal(
      (await create(disp, 'https://erp.example.com/h', EVENTS, A.users.DISPATCHER)).status,
      403,
    );
    const noAuth = await call(h, 'POST', '/api/v1/webhooks', {
      cookie: admin,
      body: { url: 'https://erp.example.com/h', events: EVENTS },
    });
    assert.equal(noAuth.status, 401);
    for (const [url, code] of [
      ['http://erp.example.com/h', 'URL_HTTPS'],
      ['https://u:p@erp.example.com/h', 'URL_CREDENTIALS'],
      ['https://10.0.0.1/h', 'URL_PRIVATE'],
      ['https://localhost/h', 'URL_PRIVATE'],
    ] as const) {
      const r = await create(admin, url);
      assert.equal(r.status, 400, url);
      assert.equal(r.json.error, code, url);
    }
    for (const events of [[], ['trip.deleted'], ['ping']]) {
      assert.equal((await create(admin, 'https://erp.example.com/h', events)).status, 400);
    }
  });

  test('105: create — the secret once, encrypted with AAD = id; list and audit without it or the query', async () => {
    const r = await create(admin, 'https://erp.example.com/hooks?token=q-segreto-77');
    assert.equal(r.status, 201, JSON.stringify(r.json));
    const secret = String(r.json.secret);
    assert.match(secret, /^whsec_[A-Za-z0-9_-]{43}$/);
    const hook = r.json.webhook as Record<string, unknown>;
    assert.equal(hook.active, true);
    assert.deepEqual(hook.events, EVENTS);
    const row = await h.db.webhookEndpoint.findUniqueOrThrow({ where: { id: String(hook.id) } });
    assert.notEqual(row.secretEnc, secret);
    assert.equal(decryptSecret(row.secretEnc, h.config.settingsKey, row.id), secret);
    assert.throws(() => decryptSecret(row.secretEnc, h.config.settingsKey, 'altro-id'));
    const list = await call(h, 'GET', '/api/v1/webhooks', { cookie: admin });
    assert.equal(list.status, 200);
    const text = JSON.stringify(list.json);
    assert.ok(!text.includes(secret) && !text.includes('secretEnc'));
    const log = await h.db.auditLog.findFirstOrThrow({
      where: { companyId: A.id, action: 'webhook.create', entityId: row.id },
    });
    const meta = JSON.stringify(log.meta);
    assert.ok(!meta.includes(secret) && !meta.includes('q-segreto-77'));
    assert.ok(meta.includes('erp.example.com'));
  });

  test('105: at most 5 per company → 409 WEBHOOK_LIMIT', async () => {
    const have = await h.db.webhookEndpoint.count({ where: { companyId: A.id } });
    for (let i = have; i < 5; i += 1) {
      assert.equal((await create(admin, `https://erp${i}.example.com/h`)).status, 201);
    }
    const over = await create(admin, 'https://erp9.example.com/h');
    assert.equal(over.status, 409);
    assert.equal(over.json.error, 'WEBHOOK_LIMIT');
  });

  test('105: PATCH — a new URL needs reauth, events do not; disable and enable reset the failures', async () => {
    const hook = await h.db.webhookEndpoint.findFirstOrThrow({ where: { companyId: A.id } });
    const path = `/api/v1/webhooks/${hook.id}`;
    const noAuth = await call(h, 'PATCH', path, {
      cookie: admin,
      body: { url: 'https://altro.example.com/h' },
    });
    assert.equal(noAuth.status, 401);
    const moved = await call(h, 'PATCH', path, {
      cookie: admin,
      body: { url: 'https://altro.example.com/h', ...(await reauth(h, A.users.ADMIN)) },
    });
    assert.equal(moved.status, 200, JSON.stringify(moved.json));
    const ev = await call(h, 'PATCH', path, { cookie: admin, body: { events: ['stop.delayed'] } });
    assert.equal(ev.status, 200);
    assert.deepEqual((ev.json.webhook as { events: string[] }).events, ['stop.delayed']);
    const off = await call(h, 'PATCH', path, { cookie: admin, body: { active: false } });
    assert.equal((off.json.webhook as { disabledReason: string }).disabledReason, 'MANUAL');
    await h.db.webhookEndpoint.update({ where: { id: hook.id }, data: { failureCount: 4 } });
    const on = await call(h, 'PATCH', path, { cookie: admin, body: { active: true } });
    const back = on.json.webhook as Record<string, unknown>;
    assert.equal(back.active, true);
    assert.equal(back.disabledReason, null);
    assert.equal(back.failureCount, 0);
    const bad = await call(h, 'PATCH', path, { cookie: admin, body: { secretEnc: 'x' } });
    assert.equal(bad.status, 400);
    const empty = await call(h, 'PATCH', path, { cookie: admin, body: { url: '  ' } });
    assert.equal(empty.status, 400, 'an empty address is a bad request, not a 500');
  });

  test('105: rotate with reauth — a new secret, the old one stops; foreign 404; DELETE removes the deliveries', async () => {
    const hook = await h.db.webhookEndpoint.findFirstOrThrow({ where: { companyId: A.id } });
    const path = `/api/v1/webhooks/${hook.id}`;
    assert.equal(
      (await call(h, 'POST', `${path}/rotate`, { cookie: admin, body: {} })).status,
      401,
    );
    const rot = await call(h, 'POST', `${path}/rotate`, {
      cookie: admin,
      body: await reauth(h, A.users.ADMIN),
    });
    assert.equal(rot.status, 200);
    const after = await h.db.webhookEndpoint.findUniqueOrThrow({ where: { id: hook.id } });
    assert.equal(decryptSecret(after.secretEnc, h.config.settingsKey, hook.id), rot.json.secret);
    assert.notEqual(after.secretEnc, hook.secretEnc);

    await enableApi(h, B.id, B.users.OWNER.id);
    const kb = await create(adminB, 'https://b.example.com/h', EVENTS, B.users.ADMIN);
    const bId = (kb.json.webhook as { id: string }).id;
    for (const [m, p] of [
      ['PATCH', `/api/v1/webhooks/${bId}`],
      ['DELETE', `/api/v1/webhooks/${bId}`],
      ['POST', `/api/v1/webhooks/${bId}/test`],
      ['GET', `/api/v1/webhooks/${bId}/deliveries`],
    ] as const) {
      const r = await call(h, m, p, {
        cookie: admin,
        body: m === 'PATCH' ? { active: false } : undefined,
      });
      assert.equal(r.status, 404, `${m} ${p}`);
    }

    const ping = await call(h, 'POST', `${path}/test`, { cookie: admin });
    assert.equal(ping.status, 202);
    const d = await h.db.webhookDelivery.findFirstOrThrow({ where: { endpointId: hook.id } });
    assert.equal(d.eventType, 'ping');
    assert.deepEqual(d.data, {});
    const del = await call(h, 'DELETE', path, { cookie: admin });
    assert.equal(del.status, 204);
    assert.equal(await h.db.webhookDelivery.count({ where: { endpointId: hook.id } }), 0);
    const log = await h.db.auditLog.findFirstOrThrow({
      where: { companyId: A.id, action: 'webhook.delete', entityId: hook.id },
    });
    assert.equal(log.actorUserId, A.users.ADMIN.id);
  });

  test('65/104/105: expired subscription — what stops a data flow still works (revoke, DELETE, disable), the rest 402', async () => {
    await h.db.company.update({
      where: { id: A.id },
      data: { trialUntil: new Date(Date.now() - 86_400_000), paidUntil: null },
    });
    try {
      const key = await insertKey(h, A.id, ['trips:read']);
      const hook = await h.db.webhookEndpoint.findFirstOrThrow({ where: { companyId: A.id } });
      const customer = await customerOf(h, A.id);
      await h.db.customerPortalLink.create({
        data: {
          companyId: A.id,
          customerId: customer.id,
          tokenHash: `h-${customer.id}`,
          createdById: A.users.ADMIN.id,
          expiresAt: new Date(Date.now() + 86_400_000),
        },
      });
      const owner = await login(h, A.users.OWNER);

      const blocked = await call(h, 'PATCH', `/api/v1/webhooks/${hook.id}`, {
        cookie: admin,
        body: { events: ['stop.delayed'] },
      });
      assert.equal(blocked.status, 402);
      assert.equal(blocked.json.error, 'SUBSCRIPTION_EXPIRED');

      const rev = await call(h, 'POST', `/api/v1/api-keys/${key.id}/revoke`, { cookie: admin });
      assert.equal(rev.status, 200, JSON.stringify(rev.json));
      assert.equal((await api(h, 'GET', '/trips', key.token)).status, 401);
      assert.equal(
        (await call(h, 'DELETE', `/api/v1/webhooks/${hook.id}`, { cookie: admin })).status,
        204,
      );
      const portal = await call(h, 'DELETE', `/api/v1/customers/${customer.id}/portal-link`, {
        cookie: admin,
      });
      assert.ok(portal.status < 300, `portal-link ${portal.status}`);
      const link = await h.db.customerPortalLink.findFirstOrThrow({
        where: { customerId: customer.id },
      });
      assert.ok(link.revokedAt);
      const off = await call(h, 'POST', '/api/v1/modules/API/disable', {
        cookie: owner,
        body: await reauth(h, A.users.OWNER),
      });
      assert.equal(off.status, 200, JSON.stringify(off.json));
      assert.equal(
        await h.db.moduleConsent.count({ where: { companyId: A.id, module: 'API' } }),
        0,
      );
    } finally {
      await h.db.company.update({
        where: { id: A.id },
        data: { trialUntil: new Date(Date.now() + 30 * 86_400_000) },
      });
    }
  });
});
