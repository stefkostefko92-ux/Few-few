import { test, before, after, describe } from 'node:test';
import assert from 'node:assert/strict';
import { CONTRACT_VERSION } from '../../src/contract/document.js';
import { romeDate } from '../../src/domain/deadlines.js';
import { shiftMonth, romeMonth } from '../../src/domain/month.js';
import {
  enabled,
  startHarness,
  seedCompany,
  login,
  call,
  currentTotp,
  activateDevice,
  type DeviceTokens,
  type Harness,
  type SeedCompany,
} from './harness.js';
import {
  PAYROLL_CONFIG,
  acknowledgeInfo,
  enablePresenze,
  hoursOf,
  putConfig,
  romeAt,
  statusesOf,
  syncOps,
} from './payroll-fixture.js';

/**
 * Presenze — вторият правен преглед (SPEC инв. 91): дисциплинарната употреба важи от дата и само с пълната
 * информация; източниците са в информацията; без контакт на администратора модулът не работи; одитът пази само
 * идентификаторите, без часовете.
 */

const skip = !enabled && 'нужен е TEST_DATABASE_URL към база *_test';

interface Info {
  version: string;
  contact: string;
  disciplinary: boolean;
  disciplinarySince: string | null;
  sources: { app: boolean; tacho: boolean };
}

describe('Presenze — вторият правен преглед (М27)', { skip }, () => {
  let h: Harness;
  let A: SeedCompany;
  let admin: string;
  let mgr: string;
  let dev: DeviceTokens;
  let driverId: string;
  const prev = shiftMonth(romeMonth(new Date()), -1);
  const config = async () =>
    (await call(h, 'GET', '/api/v1/payroll/config', { cookie: mgr })).json as {
      config: { attendanceDisciplinarySince: string | null };
      info: Info | null;
    };

  before(async () => {
    h = await startHarness();
    A = await seedCompany(h, 'legale');
    ({ admin } = await enablePresenze(h, A));
    mgr = await login(h, A.users.MANAGER);
    const disp = await login(h, A.users.DISPATCHER);
    driverId = A.drivers[0]!.id;
    dev = await activateDevice(h, disp, driverId);
  });
  after(async () => {
    await h?.close();
  });

  test('91: дисциплинарната употреба — само с пълната информация; от дата, която остава до изключването', async () => {
    const noUrl = await putConfig(h, admin, { attendanceDisciplinary: true, infoNoticeUrl: null });
    assert.equal(noUrl.status, 400, JSON.stringify(noUrl.json));
    assert.equal(noUrl.json.error, 'NOTICE_URL_REQUIRED');
    assert.equal((await config()).config.attendanceDisciplinarySince, null);

    const url = 'https://azienda.test/informativa-presenze';
    // При CCNL Logistica: чл. 11 septies заключва само сателитните уреди (GPS), не отметките без позиция.
    assert.equal(PAYROLL_CONFIG.ccnl, 'LOGISTICA_TRASPORTO_MERCI');
    const on = await putConfig(h, admin, { attendanceDisciplinary: true, infoNoticeUrl: url });
    assert.equal(on.status, 200, JSON.stringify(on.json));
    const since = (await config()).config.attendanceDisciplinarySince;
    assert.ok(since, 'датата на включването');
    const info = (await config()).info!;
    assert.equal(info.disciplinary, true);
    assert.equal(info.disciplinarySince, romeDate(new Date(since!)));

    assert.equal((await putConfig(h, admin)).status, 200, 'без поле — остава включено');
    assert.equal((await config()).config.attendanceDisciplinarySince, since, 'датата не се мести');
    const clear = await putConfig(h, admin, { infoNoticeUrl: null });
    assert.equal(clear.status, 400, 'пълната информация не се маха, докато употребата е включена');

    assert.equal((await putConfig(h, admin, { attendanceDisciplinary: false })).status, 200);
    assert.equal((await config()).config.attendanceDisciplinarySince, null);
    assert.equal((await config()).info!.disciplinarySince, null);
  });

  test('91: източниците са в информацията и в отпечатъка — смяна → ново потвърждение', async () => {
    const both = (await config()).info!;
    assert.deepEqual(both.sources, { app: true, tacho: true });
    assert.equal((await putConfig(h, admin, { useTacho: false })).status, 200);
    const appOnly = (await config()).info!;
    assert.deepEqual(appOnly.sources, { app: true, tacho: false });
    assert.notEqual(appOnly.version, both.version);
    assert.equal((await putConfig(h, admin, { useTacho: true })).status, 200);
  });

  test('91: без контакт на администратора — няма информация, потвърждение и смяна; не се включва', async () => {
    await acknowledgeInfo(h, dev, prev);
    await h.db.company.update({ where: { id: A.id }, data: { email: null, pec: null } });
    assert.equal((await config()).info, null, 'офисът вижда, че липсва');
    assert.deepEqual((await hoursOf(h, dev, prev)).json, { enabled: false });
    const start = romeAt(prev, 6, '06:00');
    assert.deepEqual(
      statusesOf(await syncOps(h, dev, [{ type: 'SHIFT_PUNCH', kind: 'START', at: start }])),
      ['CONFLICT'],
    );
    const owner = await login(h, A.users.OWNER);
    await h.db.user.update({ where: { id: A.users.OWNER.id }, data: { totpLastStep: null } });
    const again = await call(h, 'POST', '/api/v1/payroll/enable', {
      cookie: owner,
      body: {
        acceptContractVersion: CONTRACT_VERSION,
        password: A.users.OWNER.password,
        totpCode: currentTotp(A.users.OWNER),
      },
    });
    assert.equal(again.status, 409);
    assert.equal(again.json.error, 'INFO_CONTACT_MISSING');

    const ok = await putConfig(h, admin, { infoContact: 'privacy@legale.test' });
    assert.equal(ok.status, 200);
    assert.equal((await config()).info!.contact, 'privacy@legale.test');
    const clear = await putConfig(h, admin, { infoContact: null });
    assert.equal(clear.status, 409, 'контактът не се маха, докато модулът е включен');
    assert.equal(clear.json.error, 'INFO_CONTACT_MISSING');

    // Имейлът на фирмата като единствен контакт: и данните на фирмата не могат да го махнат.
    const profile = (body: Record<string, unknown>) =>
      call(h, 'PUT', '/api/v1/company-profile', { cookie: admin, body });
    assert.equal((await profile({ email: 'ufficio@legale.test' })).status, 200);
    assert.equal((await putConfig(h, admin, { infoContact: null })).status, 200);
    assert.equal((await config()).info!.contact, 'ufficio@legale.test');
    const noMail = await profile({ email: null });
    assert.equal(noMail.status, 409);
    assert.equal(noMail.json.error, 'INFO_CONTACT_MISSING');
    assert.equal((await profile({ pec: 'legale@pec.test', email: null })).status, 200);
    assert.equal((await config()).info!.contact, 'legale@pec.test');
  });

  test('91: одитът на отметките, поправките и потвърждението пази само идентификаторите, без часовете', async () => {
    const day = `${prev}-12`;
    const p = await call(h, 'POST', '/api/v1/payroll/punches', {
      cookie: mgr,
      body: { driverId, kind: 'START', at: romeAt(prev, 12, '07:00'), reason: 'Dimenticata' },
    });
    assert.equal(p.status, 201, JSON.stringify(p.json));
    const e = await call(h, 'POST', '/api/v1/payroll/punches', {
      cookie: mgr,
      body: { driverId, kind: 'END', at: romeAt(prev, 12, '15:00'), reason: 'Dimenticata' },
    });
    assert.equal(e.status, 201);
    const a = await call(h, 'POST', '/api/v1/payroll/adjustments', {
      cookie: mgr,
      body: { driverId, date: day, category: 'WORK', minutes: 45, reason: 'Attesa' },
    });
    assert.equal(a.status, 201);
    await call(h, 'POST', `/api/v1/payroll/adjustments/${String(a.json.id)}/void`, {
      cookie: mgr,
      body: { reason: 'Doppia' },
    });
    const close = await call(h, 'POST', `/api/v1/payroll/months/${prev}/close`, { cookie: admin });
    assert.equal(close.status, 200, JSON.stringify(close.json));
    const version = (await hoursOf(h, dev, prev)).json.version as number;
    const monday = (await hoursOf(h, dev, prev)).json.weeks as { monday: string }[];
    assert.deepEqual(
      statusesOf(
        await syncOps(h, dev, [
          {
            type: 'MONTH_CONFIRM',
            month: prev,
            version,
            otherEmployer: true,
            otherWeeks: [{ monday: monday[1]!.monday, minutes: 300 }],
          },
        ]),
      ),
      ['APPLIED'],
    );
    const logs = await h.db.auditLog.findMany({
      where: {
        companyId: A.id,
        action: {
          in: [
            'payroll.punch',
            'payroll.punch_void',
            'payroll.adjust',
            'payroll.adjust_void',
            'payroll.month_confirm',
          ],
        },
      },
    });
    assert.ok(logs.length >= 4);
    for (const l of logs) {
      const meta = JSON.stringify(l.meta ?? {});
      for (const key of ['"kind"', '"at"', '"minutes"', '"date"', '"category"', '"otherWeeks"']) {
        assert.equal(meta.includes(key), false, `${l.action}: ${key}`);
      }
      assert.equal(meta.includes('"otherEmployer"'), false, l.action);
    }
  });
});
