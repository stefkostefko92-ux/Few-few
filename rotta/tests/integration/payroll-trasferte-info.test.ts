import { test, before, after, describe } from 'node:test';
import assert from 'node:assert/strict';
import { shiftMonth, romeMonth } from '../../src/domain/month.js';
import { HOURS_INFO_TEXT_REV } from '../../src/payroll/info.js';
import { enabled, startHarness, call, type Harness } from './harness.js';
import {
  acknowledgeInfo,
  hoursOf,
  presenzeCompanies,
  statusesOf,
  syncOps,
} from './payroll-fixture.js';
import { daysOf, trasferteSteps } from './trasferte-fixture.js';

/**
 * Командировките (SPEC инв. 93), след прегледа: само от деня на включването, сигналът до потвърждението на
 * информацията, седалището и ревизията на текста в информацията, параметърът G1 и скритите полета в „Autisti“.
 */

const skip = !enabled && 'нужен е TEST_DATABASE_URL към база *_test';

describe('Trasferte — включване, информация и G1 (М29, преглед)', { skip }, () => {
  let h: Harness;
  let c: Awaited<ReturnType<typeof presenzeCompanies>>;
  let s: ReturnType<typeof trasferteSteps>;
  const month = shiftMonth(romeMonth(new Date()), -1);

  before(async () => {
    h = await startHarness();
    c = await presenzeCompanies(h, 'trinfa', 'trinfb');
    s = trasferteSteps(h, c, month);
    await s.workDay(10);
    await s.depot();
    const on = await s.enable();
    assert.equal(on.status, 200, JSON.stringify(on.json));
  });
  after(async () => {
    await h?.close();
  });

  test('93: спирките отпреди включването не се ползват; после — със сигнал INFO_NOT_ACKED', async () => {
    assert.equal(
      daysOf(await s.read(c.mgr)).find((x) => x.date === s.date(10)),
      undefined,
      'миналия месец модулът още не е бил включен',
    );
    await s.backdate();
    const d = daysOf(await s.read(c.mgr)).find((x) => x.date === s.date(10));
    assert.equal(d?.band, 'B6_12');
    assert.ok(d?.warnings.includes('INFO_NOT_ACKED'), JSON.stringify(d?.warnings));
    assert.equal(d?.amountSource, 'CCNL');
  });

  test('93: информацията — седалището и ревизията на текста; потвърждението записва деня веднъж', async () => {
    const info = (await hoursOf(h, c.dev, month)).json.info as {
      base: string;
      textRev: number;
      trasfertista: boolean | null;
    };
    assert.equal(info.base, 'Milano, IT');
    assert.equal(info.textRev, HOURS_INFO_TEXT_REV);
    assert.equal(info.trasfertista, false);
    const version = await acknowledgeInfo(h, c.dev, month);
    const first = await h.db.driver.findUniqueOrThrow({ where: { id: c.driverId } });
    assert.ok(first.trasferteInfoAt, 'денят на потвърждението');
    const again = await syncOps(h, c.dev, [
      { type: 'HOURS_INFO_ACK', version, textRev: HOURS_INFO_TEXT_REV },
    ]);
    assert.deepEqual(statusesOf(again), ['APPLIED']);
    const second = await h.db.driver.findUniqueOrThrow({ where: { id: c.driverId } });
    assert.deepEqual(second.trasferteInfoAt, first.trasferteInfoAt, 'първото потвърждение остава');
  });

  test('93: G1 — само ADMIN+, денят е за проверка без сума; „Autisti“ не показва полетата за заплатите', async () => {
    const put = (cookie: string) =>
      call(h, 'PUT', `/api/v1/payroll/drivers/${c.driverId}`, {
        cookie,
        body: { payrollCode: '0042', employment: 'EMPLOYEE', payrollG1: true },
      });
    assert.equal((await put(c.mgr)).status, 403);
    assert.equal((await put(c.admin)).status, 200);
    const d = daysOf(await s.read(c.mgr)).find((x) => x.date === s.date(10));
    assert.equal(d?.verify, true);
    assert.equal(d?.amountCents, null);
    assert.ok(d?.warnings.includes('G1_AGREEMENT'));
    const list = await call(h, 'GET', '/api/v1/payroll/drivers', { cookie: c.mgr });
    const mine = (list.json.drivers as Array<{ id: string; payrollG1: boolean }>).find(
      (x) => x.id === c.driverId,
    );
    assert.equal(mine?.payrollG1, true);
    const autisti = await call(h, 'GET', '/api/v1/drivers', { cookie: c.disp });
    const row = (autisti.json.drivers as Array<Record<string, unknown>>).find(
      (x) => x.id === c.driverId,
    );
    assert.ok(row);
    for (const k of ['trasfertista', 'payrollG1', 'trasferteInfoAt', 'payrollCode']) {
      assert.equal(k in row, false, k);
    }
  });
});
