import { test, before, after, describe, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import {
  enabled,
  startHarness,
  seedCompany,
  createUser,
  login,
  call,
  activateDevice,
  createTrip,
  type DeviceTokens,
  type Harness,
  type SeedCompany,
} from './harness.js';
import type { PushBody, PushProvider, PushResult } from '../../src/push/provider.js';
import { runPendingJobs } from '../../src/jobs/runner.js';
import { claimNext, enqueue } from '../../src/jobs/queue.js';

/** Push веднага след записа; HIGH само когато телефонът ще покаже известие (SPEC инв. 87). */

const skip = !enabled && 'нужен е TEST_DATABASE_URL към база *_test';

interface Sent {
  token: string;
  priority: string;
}

/** Фалшив FCM: записва какво е пратено; `next` решава отговора на следващото пращане. */
class FakePush implements PushProvider {
  readonly enabled = true;
  sent: Sent[] = [];
  next: PushResult[] = [];
  async send(token: string, body: PushBody): Promise<PushResult> {
    this.sent.push({ token, priority: body.message.android.priority });
    return this.next.shift();
  }
}

async function until(cond: () => boolean, ms = 3000): Promise<boolean> {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (cond()) return true;
    await new Promise((r) => setTimeout(r, 20));
  }
  return cond();
}

const settle = (ms = 150): Promise<void> => new Promise((r) => setTimeout(r, ms));

describe('push в реално време (M23)', { skip }, () => {
  let h: Harness;
  let A: SeedCompany;
  let disp: string;
  let dev: DeviceTokens;
  let dev2: DeviceTokens;
  const push = new FakePush();
  // createTrip пише курс за 2026-12-02: за теста това е „днес“. Входът с TOTP иска истинския час (null).
  let fixed: Date | null = new Date('2026-12-02T09:00:00.000Z');

  const register = async (d: DeviceTokens, token: string): Promise<void> => {
    const r = await call(h, 'POST', '/api/driver/v1/push-token', {
      bearer: d.accessToken,
      body: { token },
    });
    assert.equal(r.status, 200);
  };

  before(async () => {
    h = await startHarness({}, { push, now: () => fixed ?? new Date() });
    A = await seedCompany(h, 'alfa');
    disp = await login(h, A.users.DISPATCHER);
    dev = await activateDevice(h, disp, A.drivers[0]!.id);
    dev2 = await activateDevice(h, disp, A.drivers[1]!.id);
    await register(dev, 'fid-driver-zero-0123456789');
    await register(dev2, 'fid-driver-one-0123456789');
  });
  after(async () => {
    await h?.close();
  });
  beforeEach(async () => {
    push.sent = [];
    push.next = [];
    await h.db.job.deleteMany({ where: { kind: 'PUSH_SYNC' } });
  });

  test('87: съобщение от офиса стига до FCM без worker — HIGH, а задачата е приключена', async () => {
    const r = await call(h, 'POST', `/api/v1/chats/${A.drivers[0]!.id}`, {
      cookie: disp,
      body: { body: 'Al cancello 3' },
    });
    assert.equal(r.status, 201);
    assert.ok(await until(() => push.sent.length > 0), 'пратено веднага');
    assert.deepEqual(push.sent, [{ token: 'fid-driver-zero-0123456789', priority: 'HIGH' }]);
    await settle();
    const job = await h.db.job.findFirst({ where: { kind: 'PUSH_SYNC' } });
    assert.ok(job?.doneAt, 'задачата е приключена');
    // Worker-ът няма какво да прати повторно.
    assert.equal(await runPendingJobs({ db: h.db, config: h.config, push }), 0);
    assert.equal(push.sent.length, 1, 'точно веднъж');
    const d = await h.db.device.findUniqueOrThrow({ where: { id: dev.deviceId } });
    assert.ok(d.pushOkAt, 'диагностиката знае, че е минало');
  });

  test('87: нов курс е HIGH за всяка дата', async () => {
    const r = await call(h, 'POST', '/api/v1/trips', {
      cookie: disp,
      body: {
        date: '2026-12-20',
        driverId: A.drivers[0]!.id,
        stops: [{ kind: 'DELIVERY', name: 'Cliente', address: 'Via Roma 1', city: 'Bologna' }],
      },
    });
    assert.equal(r.status, 201, JSON.stringify(r.json));
    assert.ok(await until(() => push.sent.length > 0));
    assert.equal(push.sent[0]!.priority, 'HIGH');
  });

  test('87: промяна за след утре е NORMAL, за днес — HIGH', async () => {
    const far = await call(h, 'POST', '/api/v1/trips', {
      cookie: disp,
      body: {
        date: '2026-12-20',
        driverId: A.drivers[0]!.id,
        stops: [{ kind: 'DELIVERY', name: 'Cliente', address: 'Via Roma 1', city: 'Bologna' }],
      },
    });
    const farId = (far.json.trip as { id: string }).id;
    assert.ok(await until(() => push.sent.length > 0));
    push.sent = [];
    const p1 = await call(h, 'PATCH', `/api/v1/trips/${farId}`, {
      cookie: disp,
      body: { notes: 'Portare i documenti' },
    });
    assert.equal(p1.status, 200, JSON.stringify(p1.json));
    assert.ok(await until(() => push.sent.length > 0));
    assert.equal(push.sent[0]!.priority, 'NORMAL', 'след утре — без известие на телефона');

    push.sent = [];
    const { tripId } = await createTrip(h, disp, A.drivers[0]!.id);
    assert.ok(await until(() => push.sent.length > 0));
    push.sent = [];
    const p2 = await call(h, 'PATCH', `/api/v1/trips/${tripId}`, {
      cookie: disp,
      body: { notes: 'Cambio orario' },
    });
    assert.equal(p2.status, 200);
    assert.ok(await until(() => push.sent.length > 0));
    assert.equal(push.sent[0]!.priority, 'HIGH', 'днес — телефонът казва „курсът е променен“');
  });

  test('87: преместен курс — HIGH за новия шофьор, NORMAL за предишния', async () => {
    const { tripId } = await createTrip(h, disp, A.drivers[0]!.id);
    assert.ok(await until(() => push.sent.length > 0));
    push.sent = [];
    const r = await call(h, 'PATCH', `/api/v1/trips/${tripId}`, {
      cookie: disp,
      body: { driverId: A.drivers[1]!.id },
    });
    assert.equal(r.status, 200, JSON.stringify(r.json));
    assert.ok(await until(() => push.sent.length >= 2));
    const by = new Map(push.sent.map((s) => [s.token, s.priority]));
    assert.equal(by.get('fid-driver-one-0123456789'), 'HIGH');
    assert.equal(by.get('fid-driver-zero-0123456789'), 'NORMAL');
  });

  test('87: устройство с отворен поток получава NORMAL — приложението е отпред', async () => {
    const ac = new AbortController();
    const res = await fetch(`${h.base}/api/driver/v1/events`, {
      headers: { authorization: `Bearer ${dev.accessToken}` },
      signal: ac.signal,
    });
    assert.equal(res.status, 200);
    const reader = res.body!.getReader();
    void reader.read().catch(() => undefined);
    try {
      await settle(100);
      const r = await call(h, 'POST', `/api/v1/chats/${A.drivers[0]!.id}`, {
        cookie: disp,
        body: { body: 'Sei in app?' },
      });
      assert.equal(r.status, 201);
      assert.ok(await until(() => push.sent.length > 0));
      assert.equal(push.sent[0]!.priority, 'NORMAL');
    } finally {
      ac.abort();
    }
  });

  test('87: паднал FCM — worker-ът праща по-късно, точно веднъж', async () => {
    push.next = [{ kind: 'RETRY', code: 'UNAVAILABLE' }];
    const r = await call(h, 'POST', `/api/v1/chats/${A.drivers[0]!.id}`, {
      cookie: disp,
      body: { body: 'Riprova' },
    });
    assert.equal(r.status, 201);
    assert.ok(await until(() => push.sent.length > 0));
    await settle();
    const job = await h.db.job.findFirstOrThrow({ where: { kind: 'PUSH_SYNC' } });
    assert.equal(job.doneAt, null, 'задачата чака нов опит');
    assert.equal(job.lockedAt, null);
    assert.equal(job.lastError, 'PUSH_RETRY');
    const d = await h.db.device.findUniqueOrThrow({ where: { id: dev.deviceId } });
    assert.equal(d.pushError, 'UNAVAILABLE');
    assert.ok(d.pushFailedAt);
    // Новият опит е след 60 s: изтегляме го, за да не чакаме.
    await h.db.job.update({ where: { id: job.id }, data: { runAt: new Date(Date.now() - 1000) } });
    push.sent = [];
    assert.equal(await runPendingJobs({ db: h.db, config: h.config, push }), 1);
    assert.deepEqual(push.sent, [{ token: 'fid-driver-zero-0123456789', priority: 'HIGH' }]);
    assert.equal(await runPendingJobs({ db: h.db, config: h.config, push }), 0);
  });

  test('87: мъртвият идентификатор се трие само ако на устройството е още същият', async () => {
    push.next = [{ kind: 'DEAD_TOKEN', code: 'UNREGISTERED' }];
    await call(h, 'POST', `/api/v1/chats/${A.drivers[0]!.id}`, {
      cookie: disp,
      body: { body: 'Ci sei?' },
    });
    assert.ok(await until(() => push.sent.length > 0));
    await settle();
    let d = await h.db.device.findUniqueOrThrow({ where: { id: dev.deviceId } });
    assert.equal(d.pushToken, null, 'мъртвият е изтрит');
    assert.equal(d.pushError, 'UNREGISTERED');

    // Телефонът научава и го праща отново (android/SPEC инв. 35).
    const me = await call(h, 'GET', '/api/driver/v1/tracking/me', { bearer: dev.accessToken });
    assert.equal(me.json.pushRegistered, false);
    await register(dev, 'fid-driver-zero-0123456789');
    const again = await call(h, 'GET', '/api/driver/v1/tracking/me', { bearer: dev.accessToken });
    assert.equal(again.json.pushRegistered, true);

    // Ако телефонът вече е пратил нов идентификатор, отговорът за стария не го трие.
    push.sent = [];
    push.next = [{ kind: 'DEAD_TOKEN', code: 'UNREGISTERED' }];
    const slow: PushProvider = {
      enabled: true,
      send: async (token, body) => {
        await h.db.device.update({
          where: { id: dev.deviceId },
          data: { pushToken: 'fid-driver-zero-rotated-0123' },
        });
        return push.send(token, body);
      },
    };
    await h.db.job.deleteMany({ where: { kind: 'PUSH_SYNC' } });
    await enqueue(h.db, 'PUSH_SYNC', { driverId: A.drivers[0]!.id, urgent: true });
    await runPendingJobs({ db: h.db, config: h.config, push: slow });
    d = await h.db.device.findUniqueOrThrow({ where: { id: dev.deviceId } });
    assert.equal(d.pushToken, 'fid-driver-zero-rotated-0123', 'новият остава');
    await register(dev, 'fid-driver-zero-0123456789');
  });

  test('87: грешка в настройката не се повтаря — записва се, идентификаторът остава', async () => {
    push.next = [{ kind: 'CONFIG', code: 'PERMISSION_DENIED' }];
    await call(h, 'POST', `/api/v1/chats/${A.drivers[0]!.id}`, {
      cookie: disp,
      body: { body: 'Config?' },
    });
    assert.ok(await until(() => push.sent.length > 0));
    await settle();
    const job = await h.db.job.findFirstOrThrow({ where: { kind: 'PUSH_SYNC' } });
    assert.ok(job.doneAt, 'без нов опит: Google няма да приеме и петия');
    const d = await h.db.device.findUniqueOrThrow({ where: { id: dev.deviceId } });
    assert.equal(d.pushToken, 'fid-driver-zero-0123456789');
    assert.equal(d.pushError, 'PERMISSION_DENIED');
  });

  test('87: worker-ът взима PUSH_SYNC преди по-старите задачи', async () => {
    await h.db.job.deleteMany({});
    await enqueue(h.db, 'GEOCODE_STOP', { stopId: '00000000-0000-4000-8000-000000000000' });
    await enqueue(h.db, 'PUSH_SYNC', { driverId: A.drivers[0]!.id, urgent: false });
    const first = await claimNext(h.db);
    assert.equal(first?.kind, 'PUSH_SYNC');
    await h.db.job.deleteMany({});
  });

  test('87/63: диагностиката на push — само за платформения админ, без идентификатори', async () => {
    fixed = null;
    const owner = await login(h, A.users.OWNER);
    assert.equal(
      (await call(h, 'GET', '/api/v1/master/settings/firebase/health', { cookie: owner })).status,
      403,
    );
    const master = await createUser(h, 'master-push@carbonstealth.test', {
      totp: true,
      platformAdmin: true,
    });
    const cookie = await login(h, master);
    // Стара грешка (преди 2 дни) не се показва: панелът казва какво не работи сега.
    await h.db.device.updateMany({
      where: { pushFailedAt: { not: null } },
      data: { pushFailedAt: new Date(Date.now() - 48 * 3_600_000) },
    });
    const stale = await call(h, 'GET', '/api/v1/master/settings/firebase/health', { cookie });
    assert.equal((stale.json as { lastError: unknown }).lastError, null);
    await h.db.device.updateMany({
      where: { id: dev.deviceId },
      data: { pushFailedAt: new Date(), pushError: 'QUOTA_EXCEEDED' },
    });
    const r = await call(h, 'GET', '/api/v1/master/settings/firebase/health', { cookie });
    assert.equal(r.status, 200, JSON.stringify(r.json));
    const body = r.json as {
      enabled: boolean;
      appConfigured: boolean;
      devices: { active: number; withPush: number; okLast24h: number };
      lastError: { code: string; at: string } | null;
    };
    assert.equal(body.appConfigured, false, 'в теста няма данни на приложението');
    assert.equal(body.devices.active, 2);
    assert.equal(body.devices.withPush, 2);
    assert.ok(body.devices.okLast24h >= 1);
    assert.equal(body.lastError?.code, 'QUOTA_EXCEEDED');
    const text = JSON.stringify(r.json);
    for (const leak of ['fid-driver', A.id, A.drivers[0]!.id]) {
      assert.ok(!text.includes(leak), `в диагностиката: ${leak}`);
    }
  });
});
