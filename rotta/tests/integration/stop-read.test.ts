import { test, before, after, describe } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import {
  enabled,
  startHarness,
  seedCompany,
  login,
  call,
  activateDevice,
  currentTotp,
  enableReadReceipts,
  type DeviceTokens,
  type Harness,
  type SeedCompany,
} from './harness.js';
import { openStream, until } from './office-stream.js';
import { forgetReadsOnDriverChange } from '../../src/services/stop-read.js';

/** „Letta“ (SPEC инв. 86): настройката, едновременна смяна на шофьора, границите, срокът и сигналът. */

const skip = !enabled && 'нужен е TEST_DATABASE_URL към база *_test';

interface TripJson {
  id: string;
  stops: { id: string }[];
}

describe('прочитането на спирката (М22c)', { skip }, () => {
  let h: Harness;
  let A: SeedCompany;
  let disp = '';
  let dev: DeviceTokens;

  const newTrip = async (names: string[]) =>
    (
      await call(h, 'POST', '/api/v1/trips', {
        cookie: disp,
        body: {
          date: '2026-12-08',
          driverId: A.drivers[0]!.id,
          stops: names.map((name) => ({ kind: 'DELIVERY', name, address: 'Via Roma 1' })),
        },
      })
    ).json.trip as TripJson;
  const sync = (ops: Record<string, unknown>[]) =>
    call(h, 'POST', '/api/driver/v1/sync', {
      bearer: dev.accessToken,
      origin: null,
      body: { ops },
    });
  const readOp = (stopId: string, version: number) => ({
    opId: randomUUID(),
    type: 'STOP_READ',
    stopId,
    version,
  });
  const read = async (stopId: string, version: number) => {
    const r = await sync([readOp(stopId, version)]);
    assert.equal(r.status, 200, JSON.stringify(r.json));
    return (r.json.results as { status: string }[])[0]!.status;
  };
  const stopRow = (id: string) => h.db.stop.findUniqueOrThrow({ where: { id } });

  before(async () => {
    h = await startHarness();
    A = await seedCompany(h, 'alfa');
    disp = await login(h, A.users.DISPATCHER);
    dev = await activateDevice(h, disp, A.drivers[0]!.id);
  });
  after(async () => {
    await h?.close();
  });

  test('86: „Letta“ е изключена, докато OWNER не я включи с датата на информацията; изключването трие', async () => {
    const t = await newTrip(['Uno']);
    const s1 = t.stops[0]!;
    assert.equal(await read(s1.id, 0), 'APPLIED', 'изключена: отговорът е същият');
    assert.equal((await stopRow(s1.id)).readVersion, null, 'изключена: нищо не се пише');
    const me = async (cookie: string) =>
      (await call(h, 'GET', '/api/v1/me', { cookie })).json.company as { readReceipts: boolean };
    assert.equal((await me(disp)).readReceipts, false);
    const phone = async () =>
      (
        (
          await call(h, 'GET', '/api/driver/v1/tracking/me', {
            bearer: dev.accessToken,
            origin: null,
          })
        ).json.profile as { readReceipts: unknown }
      ).readReceipts;
    assert.equal(await phone(), null);

    const owner = await login(h, A.users.OWNER);
    const admin = await login(h, A.users.ADMIN);
    const reauth = async () => {
      await h.db.user.update({ where: { id: A.users.OWNER.id }, data: { totpLastStep: null } });
      return { password: A.users.OWNER.password, totpCode: currentTotp(A.users.OWNER) };
    };
    const put = async (cookie: string, body: Record<string, unknown>) =>
      call(h, 'PUT', '/api/v1/read-receipts', { cookie, body });
    assert.equal((await put(admin, { enabled: true, noticeDate: '2026-12-01' })).status, 403);
    assert.equal((await put(owner, { enabled: true, noticeDate: '2026-12-01' })).status, 401);
    const noDate = await put(owner, { enabled: true, ...(await reauth()) });
    assert.equal(noDate.status, 400);
    assert.equal(noDate.json.error, 'NOTICE_DATE_REQUIRED');
    const future = new Date(Date.now() + 3 * 86_400_000).toISOString().slice(0, 10);
    const late = await put(owner, { enabled: true, noticeDate: future, ...(await reauth()) });
    assert.equal(late.status, 400);
    assert.equal(late.json.error, 'NOTICE_DATE_FUTURE');

    const on = await put(owner, { enabled: true, noticeDate: '2026-12-01', ...(await reauth()) });
    assert.equal(on.status, 200, JSON.stringify(on.json));
    const view = on.json.readReceipts as { enabled: boolean; noticeDate: string; since: string };
    assert.equal(view.enabled, true);
    assert.equal(view.noticeDate, '2026-12-01');
    const again = await put(owner, {
      enabled: true,
      noticeDate: '2026-11-30',
      ...(await reauth()),
    });
    assert.equal(
      (again.json.readReceipts as { since: string }).since,
      view.since,
      'повторен запис не мести началото',
    );
    const got = await call(h, 'GET', '/api/v1/read-receipts', { cookie: disp });
    assert.equal(got.status, 403, 'DISPATCHER не вижда настройката');
    const mgr = await login(h, A.users.MANAGER);
    assert.equal((await call(h, 'GET', '/api/v1/read-receipts', { cookie: mgr })).status, 200);
    assert.equal((await me(disp)).readReceipts, true);
    assert.deepEqual(await phone(), { noticeDate: '2026-11-30' });

    assert.equal(await read(s1.id, 0), 'APPLIED');
    assert.equal((await stopRow(s1.id)).readVersion, 0, 'включена: пише се');

    const off = await put(owner, { enabled: false, ...(await reauth()) });
    assert.equal(off.status, 200, JSON.stringify(off.json));
    assert.deepEqual(off.json.readReceipts, { enabled: false, noticeDate: null, since: null });
    assert.equal((await stopRow(s1.id)).readVersion, null, 'изключването трие прочитанията');
    assert.equal(await phone(), null);
    const logs = await h.db.auditLog.findMany({
      where: { companyId: A.id, action: 'readreceipts.update' },
      orderBy: { at: 'asc' },
    });
    assert.equal(logs.length, 3);
    await enableReadReceipts(h, A.id);
  });

  test('86: прочитане по време на смяна на шофьора чака записа и не остава след него', async () => {
    const t = await newTrip(['Uno']);
    const s1 = t.stops[0]!;
    let release = (): void => undefined;
    const held = new Promise<void>((r) => (release = r));
    let locked = (): void => undefined;
    const isLocked = new Promise<void>((r) => (locked = r));
    // Офисът сменя шофьора в отворена транзакция — точно както PATCH/PUT на курса.
    const change = h.db.$transaction(
      async (tx) => {
        await tx.trip.update({ where: { id: t.id }, data: { driverId: A.drivers[1]!.id } });
        await forgetReadsOnDriverChange(tx, t.id, A.drivers[0]!.id, A.drivers[1]!.id);
        locked();
        await held;
      },
      { timeout: 10_000 },
    );
    await isLocked;
    const pending = read(s1.id, 0);
    await new Promise((r) => setTimeout(r, 300));
    release();
    await change;
    assert.equal(await pending, 'NOT_FOUND', 'курсът вече е на друг шофьор');
    const row = await stopRow(s1.id);
    assert.equal(row.readVersion, null);
  });

  test('86: версия извън границите → 400, не 500', async () => {
    const t = await newTrip(['Uno']);
    const r = await sync([readOp(t.stops[0]!.id, 2_147_483_648)]);
    assert.equal(r.status, 400, JSON.stringify(r.json));
  });

  test('86: приключената спирка забравя прочитането (срокът е „докато е за изпълнение“)', async () => {
    const t = await newTrip(['Uno', 'Due']);
    const [s1, s2] = t.stops;
    assert.equal(await read(s1!.id, 0), 'APPLIED');
    assert.equal(await read(s2!.id, 0), 'APPLIED');
    const done = await sync([
      {
        opId: randomUUID(),
        type: 'STOP_COMPLETE',
        stopId: s1!.id,
        completedAt: new Date().toISOString(),
      },
      {
        opId: randomUUID(),
        type: 'STOP_FAIL',
        stopId: s2!.id,
        outcomeCode: 'CLOSED',
        completedAt: new Date().toISOString(),
      },
    ]);
    assert.equal(done.status, 200, JSON.stringify(done.json));
    for (const s of [s1!, s2!]) {
      const row = await stopRow(s.id);
      assert.notEqual(row.status, 'PENDING');
      assert.equal(row.readVersion, null);
    }
  });

  test('86: офисът получава сигнал само когато прочитането е записано', async () => {
    const t = await newTrip(['Uno', 'Due']);
    const [s1, s2] = t.stops;
    const stream = await openStream(h, disp);
    try {
      assert.equal(stream.status, 200);
      const stopEvents = (id: string) =>
        stream.events.filter((e) => e.type === 'stop' && e.data.stopId === id).length;
      assert.equal(await read(s1!.id, 0), 'APPLIED');
      assert.ok(await until(() => stopEvents(s1!.id) === 1), 'първото прочитане');
      assert.equal(await read(s1!.id, 0), 'APPLIED', 'същата версия — нищо ново');
      assert.equal(await read(s2!.id, 0), 'APPLIED');
      assert.ok(await until(() => stopEvents(s2!.id) === 1), 'друга спирка');
      assert.equal(stopEvents(s1!.id), 1, 'без сигнал за прочитане, което не е записало нищо');
    } finally {
      stream.close();
    }
  });
});
