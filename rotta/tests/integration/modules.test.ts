import { test, before, after, describe } from 'node:test';
import assert from 'node:assert/strict';
import { CONTRACT_VERSION } from '../../src/contract/document.js';
import { HttpError } from '../../src/http/errors.js';
import { holdModule } from '../../src/services/modules.js';
import {
  enabled,
  startHarness,
  seedCompany,
  login,
  call,
  currentTotp,
  type Harness,
  type SeedCompany,
} from './harness.js';

/** Модулите, които фирмата включва сама с приемане на версията на договора (SPEC инв. 102). */

const skip = !enabled && 'нужен е TEST_DATABASE_URL към база *_test';

interface ModuleRow {
  module: string;
  enabled: boolean;
  contractVersion: string | null;
  enabledAt: string | null;
}

describe('модулите с приемане на версията (инв. 102)', { skip }, () => {
  let h: Harness;
  let A: SeedCompany;
  let B: SeedCompany;
  let owner = '';
  let admin = '';
  let disp = '';
  let manager = '';

  before(async () => {
    h = await startHarness();
    A = await seedCompany(h, 'alfa');
    B = await seedCompany(h, 'beta');
    owner = await login(h, A.users.OWNER);
    admin = await login(h, A.users.ADMIN);
    disp = await login(h, A.users.DISPATCHER);
    manager = await login(h, A.users.MANAGER);
  });
  after(async () => {
    await h?.close();
  });

  const auth = (u: SeedCompany['users']['OWNER'], version = CONTRACT_VERSION) => ({
    acceptContractVersion: version,
    password: u.password,
    totpCode: currentTotp(u),
  });
  const post = (path: string, cookie: string, body: unknown) =>
    call(h, 'POST', `/api/v1/modules/${path}`, { cookie, body });
  const list = async (cookie: string) => {
    const r = await call(h, 'GET', '/api/v1/modules', { cookie });
    assert.equal(r.status, 200, JSON.stringify(r.json));
    return r.json as { contractVersion: string; modules: ModuleRow[] };
  };

  // Кодът се изразходва при входа и при всеки успешен повторен вход; тестът не чака нов 30-секунден прозорец.
  const freshTotp = () =>
    h.db.user.update({ where: { id: A.users.OWNER.id }, data: { totpLastStep: null } });

  test('102: off by default; the pallet routes answer MODULE_OFF, the due list is empty', async () => {
    const l = await list(disp);
    assert.equal(l.contractVersion, CONTRACT_VERSION);
    assert.deepEqual(l.modules, [
      { module: 'PALLET_VOUCHERS', enabled: false, contractVersion: null, enabledAt: null },
      { module: 'FUEL_TOLL', enabled: false, contractVersion: null, enabledAt: null },
      { module: 'API', enabled: false, contractVersion: null, enabledAt: null },
      { module: 'SDI', enabled: false, contractVersion: null, enabledAt: null },
      { module: 'GPS_ETA', enabled: false, contractVersion: null, enabledAt: null },
      { module: 'AI_ORDERS', enabled: false, contractVersion: null, enabledAt: null },
      { module: 'TELEMATICS', enabled: false, contractVersion: null, enabledAt: null },
    ]);
    for (const [method, path] of [
      ['GET', '/api/v1/pallets/vouchers'],
      ['GET', '/api/v1/pallets/values'],
      ['GET', '/api/v1/pallets/to-settle'],
    ] as const) {
      const r = await call(h, method, path, { cookie: disp });
      assert.equal(r.status, 409, path);
      assert.equal(r.json.error, 'MODULE_OFF', path);
    }
    // Пишещите маршрути и PDF-ът — също; пазачът е преди тялото и преди търсенето по id.
    const id = '00000000-0000-4000-8000-000000000000';
    for (const [method, path, cookie] of [
      ['POST', '/api/v1/pallets/vouchers', disp],
      ['POST', `/api/v1/pallets/vouchers/${id}/return`, disp],
      ['POST', `/api/v1/pallets/vouchers/${id}/request`, disp],
      ['POST', `/api/v1/pallets/vouchers/${id}/pay`, manager],
      ['POST', `/api/v1/pallets/vouchers/${id}/cancel`, manager],
      ['GET', `/api/v1/pallets/vouchers/${id}/pdf`, disp],
      ['POST', '/api/v1/pallets/values', manager],
      ['DELETE', `/api/v1/pallets/values/${id}`, manager],
    ] as const) {
      const r = await call(h, method, path, { cookie, body: method === 'GET' ? undefined : {} });
      assert.equal(r.status, 409, `${method} ${path}`);
      assert.equal(r.json.error, 'MODULE_OFF', `${method} ${path}`);
    }
    const due = await call(h, 'GET', '/api/v1/pallets/due', { cookie: disp });
    assert.equal(due.status, 200);
    assert.deepEqual(due.json.vouchers, []);
    // Ролята се проверява преди модула: VIEWER не научава дали е включен.
    const viewer = await login(h, A.users.VIEWER);
    assert.equal(
      (await call(h, 'GET', '/api/v1/pallets/vouchers', { cookie: viewer })).status,
      403,
    );
  });

  test('102: only the OWNER enables, with the current version and a fresh password + TOTP', async () => {
    assert.equal((await post('PALLET_VOUCHERS/enable', admin, auth(A.users.ADMIN))).status, 403);
    const old = await post('PALLET_VOUCHERS/enable', owner, auth(A.users.OWNER, '2026-12.5'));
    assert.equal(old.status, 409);
    assert.equal(old.json.error, 'CONTRACT_VERSION');
    const bad = await post('PALLET_VOUCHERS/enable', owner, {
      ...auth(A.users.OWNER),
      password: 'sbagliata-lunga',
    });
    assert.equal(bad.status, 401);
    assert.equal(bad.json.error, 'REAUTH_FAILED');
    assert.equal((await post('NOPE/enable', owner, auth(A.users.OWNER))).status, 404);
    assert.equal(
      (
        await post('PALLET_VOUCHERS/enable', owner, {
          acceptContractVersion: CONTRACT_VERSION,
          x: 1,
        })
      ).status,
      400,
    );

    await freshTotp();
    const ok = await post('PALLET_VOUCHERS/enable', owner, auth(A.users.OWNER));
    assert.equal(ok.status, 200, JSON.stringify(ok.json));
    const row = (await list(disp)).modules[0]!;
    assert.equal(row.enabled, true);
    assert.equal(row.contractVersion, CONTRACT_VERSION);
    assert.ok(row.enabledAt);
    assert.equal(
      (await call(h, 'GET', '/api/v1/pallets/vouchers', { cookie: disp })).status,
      200,
      'on — the routes answer',
    );
    const log = await h.db.auditLog.findFirst({
      where: { companyId: A.id, action: 'module.enable' },
    });
    assert.deepEqual(log?.meta, { module: 'PALLET_VOUCHERS', contractVersion: CONTRACT_VERSION });
    // Доказателството за приемането — отделно от записа на модула (условия т. 8.3).
    const proof = await h.db.contractAcceptance.findFirstOrThrow({ where: { companyRef: A.id } });
    assert.equal(proof.subject, 'PALLET_VOUCHERS');
    assert.equal(proof.contractVersion, CONTRACT_VERSION);
    assert.equal(proof.acceptedByName, A.users.OWNER.email.split('@')[0]);
    assert.equal(proof.purgeAt, null, 'the deadline starts when the contract ends');

    // Другата фирма не е засегната.
    const bdisp = await login(h, B.users.DISPATCHER);
    assert.equal((await list(bdisp)).modules[0]!.enabled, false);
    assert.equal((await call(h, 'GET', '/api/v1/pallets/vouchers', { cookie: bdisp })).status, 409);
  });

  test('102: enabling twice is MODULE_ON; disabling needs the re-login and leaves the data', async () => {
    const twice = await post('PALLET_VOUCHERS/enable', owner, auth(A.users.OWNER));
    assert.equal(twice.status, 409);
    assert.equal(twice.json.error, 'MODULE_ON');
    await h.db.palletValue.create({
      data: {
        companyId: A.id,
        palletType: 'EPAL',
        valueCents: 1_210,
        publishedOn: new Date('2026-09-15'),
        source: 'epal.eu',
      },
    });
    assert.equal((await post('PALLET_VOUCHERS/disable', admin, auth(A.users.ADMIN))).status, 403);
    const bad = await post('PALLET_VOUCHERS/disable', owner, { password: 'sbagliata-lunga' });
    assert.equal(bad.status, 401);
    await freshTotp();
    const { password, totpCode } = auth(A.users.OWNER);
    const off = await post('PALLET_VOUCHERS/disable', owner, { password, totpCode });
    assert.equal(off.status, 200, JSON.stringify(off.json));
    assert.equal((await list(disp)).modules[0]!.enabled, false);
    assert.equal(await h.db.palletValue.count({ where: { companyId: A.id } }), 1, 'data stays');
    assert.equal(
      await h.db.auditLog.count({ where: { companyId: A.id, action: 'module.disable' } }),
      1,
    );
    assert.equal(
      await h.db.contractAcceptance.count({ where: { companyRef: A.id } }),
      1,
      'the proof stays after disabling',
    );
    const again = await post('PALLET_VOUCHERS/disable', owner, auth(A.users.OWNER));
    assert.equal(again.status, 400, 'strict body: no acceptContractVersion on disable');
    // Състоянието се проверява преди повторния вход: кодът не се хаби напразно.
    const off2 = await post('PALLET_VOUCHERS/disable', owner, { password, totpCode });
    assert.equal(off2.status, 409);
    assert.equal(off2.json.error, 'MODULE_OFF');
    // Пак може да се включи — със същата действаща версия.
    await freshTotp();
    assert.equal((await post('PALLET_VOUCHERS/enable', owner, auth(A.users.OWNER))).status, 200);
  });

  test('102: a write holds the consent row — disabling waits for it; after that the write is MODULE_OFF', async () => {
    let release = (): void => undefined;
    const gate = new Promise<void>((r) => (release = r));
    let held = (): void => undefined;
    const holding = new Promise<void>((r) => (held = r));
    const writer = h.db.$transaction(async (tx) => {
      await holdModule(tx, A.id, 'PALLET_VOUCHERS');
      held();
      await gate;
    });
    await holding;
    let deleted = false;
    const del = h.db.moduleConsent
      .deleteMany({ where: { companyId: A.id, module: 'PALLET_VOUCHERS' } })
      .then(() => (deleted = true));
    await new Promise((r) => setTimeout(r, 300));
    assert.equal(deleted, false, 'the disable waits for the open write');
    release();
    await writer;
    await del;
    assert.equal(deleted, true);
    await assert.rejects(
      h.db.$transaction((tx) => holdModule(tx, A.id, 'PALLET_VOUCHERS')),
      (e: unknown) => e instanceof HttpError && e.code === 'MODULE_OFF',
    );
  });
});
