import { test, before, after, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import {
  enabled,
  startHarness,
  seedCompany,
  login,
  call,
  activateDevice,
  createTrip,
  type DeviceTokens,
  type Harness,
  type SeedCompany,
} from './harness.js';

/** Реално време към отвореното приложение (SPEC инв. 79): SSE с токена на устройството, само сигнал. */

const skip = !enabled && 'нужен е TEST_DATABASE_URL към база *_test';

interface Stream {
  status: number;
  headers: Headers;
  syncs: () => number;
  closed: () => boolean;
  close: () => void;
}

async function openStream(h: Harness, token?: string): Promise<Stream> {
  const ac = new AbortController();
  const res = await fetch(`${h.base}/api/driver/v1/events`, {
    headers: token ? { authorization: `Bearer ${token}` } : {},
    signal: ac.signal,
  });
  let syncs = 0;
  let closed = res.status !== 200;
  if (res.status === 200 && res.body) {
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buf = '';
    void (async () => {
      try {
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          buf += decoder.decode(value, { stream: true });
          let i: number;
          while ((i = buf.indexOf('\n\n')) >= 0) {
            const chunk = buf.slice(0, i);
            buf = buf.slice(i + 2);
            if (/^event: sync$/m.test(chunk)) {
              assert.doesNotMatch(chunk, /^data: .*[A-Za-z]{3,}/m, 'без данни в сигнала');
              syncs++;
            }
          }
        }
      } catch {
        // abort
      }
      closed = true;
    })();
  } else {
    await res.arrayBuffer().catch(() => undefined);
  }
  return {
    status: res.status,
    headers: res.headers,
    syncs: () => syncs,
    closed: () => closed,
    close: () => ac.abort(),
  };
}

async function until(cond: () => boolean, ms = 3000): Promise<boolean> {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (cond()) return true;
    await new Promise((r) => setTimeout(r, 25));
  }
  return cond();
}

describe('реално време на телефона (М17)', { skip }, () => {
  let h: Harness;
  let A: SeedCompany;
  let B: SeedCompany;
  let disp: string;
  let mgr: string;
  let dispB: string;
  let dev: DeviceTokens;
  let other: DeviceTokens;
  let devB: DeviceTokens;

  before(async () => {
    h = await startHarness();
    A = await seedCompany(h, 'alfa');
    B = await seedCompany(h, 'beta');
    disp = await login(h, A.users.DISPATCHER);
    mgr = await login(h, A.users.MANAGER);
    dispB = await login(h, B.users.DISPATCHER);
    dev = await activateDevice(h, disp, A.drivers[0]!.id);
    other = await activateDevice(h, disp, A.drivers[1]!.id);
    devB = await activateDevice(h, dispB, B.drivers[0]!.id);
  });
  after(async () => {
    await h?.close();
  });

  test('79: без токен — 401; с токен — поток, който nginx не буферира', async () => {
    assert.equal((await openStream(h)).status, 401);
    const s = await openStream(h, dev.accessToken);
    assert.equal(s.status, 200);
    assert.match(s.headers.get('content-type') ?? '', /text\/event-stream/);
    assert.equal(s.headers.get('x-accel-buffering'), 'no');
    s.close();
  });

  test('79: промяна от офиса стига само до своя шофьор', async () => {
    const mine = await openStream(h, dev.accessToken);
    const theirs = await openStream(h, other.accessToken);
    const foreign = await openStream(h, devB.accessToken);
    try {
      const t = await createTrip(h, disp, A.drivers[0]!.id, 2);
      assert.ok(await until(() => mine.syncs() >= 1), 'нов курс');
      const patch = await call(h, 'PATCH', `/api/v1/stops/${t.stopIds[1]!}`, {
        cookie: disp,
        body: { notes: 'Citofono 3' },
      });
      assert.equal(patch.status, 200);
      assert.ok(await until(() => mine.syncs() >= 2), 'спирка');
      const save = await call(h, 'PATCH', `/api/v1/trips/${t.tripId}`, {
        cookie: disp,
        body: { notes: 'Rampa 2' },
      });
      assert.equal(save.status, 200);
      assert.ok(await until(() => mine.syncs() >= 3), 'курс');

      const chat = await call(h, 'POST', `/api/v1/chats/${A.drivers[1]!.id}`, {
        cookie: disp,
        body: { body: 'Chiamami' },
      });
      assert.equal(chat.status, 201);
      assert.ok(await until(() => theirs.syncs() >= 1), 'чат към другия шофьор');

      const check = await call(h, 'POST', `/api/v1/drivers/${A.drivers[0]!.id}/delivery-checks`, {
        cookie: mgr,
        body: { expected: 0 },
      });
      assert.equal(check.status, 201);
      assert.ok(await until(() => mine.syncs() >= 4), 'проверка на доставките');

      await new Promise((r) => setTimeout(r, 200));
      assert.equal(theirs.syncs(), 1, 'курсът на друг шофьор не го буди');
      assert.equal(foreign.syncs(), 0, 'другата фирма не чува нищо');
    } finally {
      mine.close();
      theirs.close();
      foreign.close();
    }
  });

  test('79: отменено устройство губи потока при следващия сигнал', async () => {
    const d = await activateDevice(h, disp, A.drivers[0]!.id);
    const s = await openStream(h, d.accessToken);
    assert.equal(s.status, 200);
    await h.db.device.update({ where: { id: d.deviceId }, data: { revokedAt: new Date() } });
    await createTrip(h, disp, A.drivers[0]!.id, 1);
    assert.ok(await until(() => s.closed()), 'потокът е затворен');
    assert.equal(s.syncs(), 0, 'отмененото не получава сигнал');
  });

  test('79: до 2 потока на устройство — третият затваря най-стария', async () => {
    const first = await openStream(h, other.accessToken);
    const second = await openStream(h, other.accessToken);
    const third = await openStream(h, other.accessToken);
    try {
      assert.equal(third.status, 200);
      assert.ok(await until(() => first.closed()), 'най-старият е затворен');
      assert.equal(second.closed(), false);
    } finally {
      second.close();
      third.close();
    }
  });

  test('79: PUSH_SYNC се пише само в API процеса — шината е там', async () => {
    const root = join(import.meta.dirname, '../../src');
    const files = (await readdir(root, { recursive: true })).filter((f) => f.endsWith('.ts'));
    const callers: string[] = [];
    for (const f of files.map((x) => x.replaceAll('\\', '/'))) {
      const text = await readFile(join(root, f), 'utf8');
      if (f !== 'services/driver-events.ts') {
        assert.doesNotMatch(
          text,
          /enqueue\(\s*\w+,\s*'PUSH_SYNC'/,
          `${f}: PUSH_SYNC само през syncDriver/syncTripDrivers`,
        );
      }
      if (f === 'services/driver-events.ts' || !/\bsync(Driver|TripDrivers)\(/.test(text)) continue;
      callers.push(f);
      assert.doesNotMatch(f, /^(jobs|worker|cli)\//, `${f}: worker-ът няма шината към телефоните`);
    }
    assert.ok(callers.length >= 3, callers.join(', '));
    // Сигналът се праща след транзакцията — в маршрута, който я прави.
    for (const f of callers.filter((x) => x.startsWith('http/'))) {
      const text = await readFile(join(root, f), 'utf8');
      assert.match(text, /\bsignalDrivers\(/, `${f}: PUSH_SYNC без сигнал към телефона`);
    }
  });
});
