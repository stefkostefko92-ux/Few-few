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
  createTrip,
  type Harness,
  type SeedCompany,
} from './harness.js';

const skip = !enabled && 'нужен е TEST_DATABASE_URL към база *_test';

/** Пакетът е една транзакция (SPEC инв. 10); кодът за активиране се ползва веднъж и при паралелни заявки (инв. 5). */
describe('синхронизация: атомарен пакет; код за активиране при надпревара', { skip }, () => {
  let h: Harness;
  let A: SeedCompany;
  let disp: string;

  before(async () => {
    h = await startHarness();
    A = await seedCompany(h, 'zeta');
    disp = await login(h, A.users.DISPATCHER);
  });
  after(async () => {
    await h.db.$executeRawUnsafe('DROP TRIGGER IF EXISTS rotta_test_poison ON "SyncOp"');
    await h.db.$executeRawUnsafe('DROP FUNCTION IF EXISTS rotta_test_poison()');
    await h?.close();
  });

  test('10: грешка във втората операция връща и първата — нищо не остава наполовина', async () => {
    const d = await activateDevice(h, disp, A.drivers[0]!.id);
    const t = await createTrip(h, disp, A.drivers[0]!.id);
    const poison = randomUUID();
    // Истинска грешка от базата при записа на втората операция: тя идва след приложената първа.
    await h.db.$executeRawUnsafe(`
      CREATE OR REPLACE FUNCTION rotta_test_poison() RETURNS trigger AS $$
      BEGIN
        IF NEW."opId" = '${poison}'::uuid THEN RAISE EXCEPTION 'poison'; END IF;
        RETURN NEW;
      END $$ LANGUAGE plpgsql`);
    await h.db.$executeRawUnsafe(
      'CREATE TRIGGER rotta_test_poison BEFORE INSERT ON "SyncOp" FOR EACH ROW EXECUTE FUNCTION rotta_test_poison()',
    );
    const at = new Date(Date.now() - 60_000).toISOString();
    const ops = [
      {
        opId: randomUUID(),
        type: 'STOP_COMPLETE',
        stopId: t.stopIds[0],
        completedAt: at,
        outcomeCode: 'OK',
      },
      {
        opId: poison,
        type: 'STOP_COMPLETE',
        stopId: t.stopIds[1],
        completedAt: at,
        outcomeCode: 'OK',
      },
    ];
    const bad = await call(h, 'POST', '/api/driver/v1/sync', {
      bearer: d.accessToken,
      body: { ops },
    });
    assert.equal(bad.status, 500);
    assert.equal(bad.json.error, 'INTERNAL', 'без подробности от базата към телефона');
    const stops = await h.db.stop.findMany({
      where: { id: { in: t.stopIds } },
      select: { status: true },
    });
    assert.deepEqual(
      stops.map((s) => s.status),
      ['PENDING', 'PENDING'],
      'първата спирка не е приключена',
    );
    assert.equal(await h.db.syncOp.count({ where: { deviceId: d.deviceId } }), 0);

    await h.db.$executeRawUnsafe('DROP TRIGGER rotta_test_poison ON "SyncOp"');
    // Телефонът праща същия пакет отново (опашката пази opId) — сега минава цял.
    const ok = await call(h, 'POST', '/api/driver/v1/sync', {
      bearer: d.accessToken,
      body: { ops },
    });
    assert.equal(ok.status, 200);
    assert.deepEqual(
      (ok.json.results as { status: string }[]).map((r) => r.status),
      ['APPLIED', 'APPLIED'],
    );
  });

  test('5: един код за активиране, пет паралелни заявки → точно едно устройство', async () => {
    const c = await call(h, 'POST', `/api/v1/drivers/${A.drivers[1]!.id}/activation-code`, {
      cookie: disp,
    });
    assert.equal(c.status, 201);
    const before = await h.db.device.count({ where: { driverId: A.drivers[1]!.id } });
    const all = await Promise.all(
      Array.from({ length: 5 }, () =>
        call(h, 'POST', '/api/driver/v1/activate', {
          body: { code: c.json.code, label: 'Race' },
          origin: null,
        }),
      ),
    );
    const statuses = all.map((r) => r.status).sort();
    assert.equal(statuses.filter((s) => s === 200).length, 1, statuses.join(','));
    assert.ok(
      statuses.every((s) => s === 200 || (s >= 400 && s < 500)),
      `отказите са 4xx, не 500: ${statuses.join(',')}`,
    );
    const after = await h.db.device.count({ where: { driverId: A.drivers[1]!.id } });
    assert.equal(after - before, 1);
  });
});
