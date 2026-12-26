import { test, before, after, describe } from 'node:test';
import assert from 'node:assert/strict';
import { addDays } from '../../src/domain/deadlines.js';
import { shiftMonth, romeMonth } from '../../src/domain/month.js';
import { lastDayOf, mondayOf, monthMondays } from '../../src/domain/worktime/time.js';
import {
  enabled,
  startHarness,
  seedCompany,
  login,
  call,
  activateDevice,
  type DeviceTokens,
  type Harness,
  type SeedCompany,
} from './harness.js';
import { enablePresenze, hoursOf, statusesOf, syncOps } from './payroll-fixture.js';

/**
 * Часовете при друг работодател (чл. 4, ал. 4 D.Lgs. 234/2007; SPEC инв. 91): седмицата принадлежи на месеца, в
 * който завършва. Обявява се само от него, а новото потвърждение след повторно отваряне заменя седмиците му.
 */

const skip = !enabled && 'нужен е TEST_DATABASE_URL към база *_test';

describe('Presenze — седмиците при друг работодател (М27)', { skip }, () => {
  let h: Harness;
  let A: SeedCompany;
  let owner: string;
  let admin: string;
  let dev: DeviceTokens;
  let driverId: string;
  const prev = shiftMonth(romeMonth(new Date()), -1);
  const close = () =>
    call(h, 'POST', `/api/v1/payroll/months/${prev}/close`, { cookie: admin }).then(
      (r) => r.status,
    );
  const reopen = () =>
    call(h, 'POST', `/api/v1/payroll/drivers/${driverId}/months/${prev}/reopen`, {
      cookie: owner,
      body: { reason: 'Verifica ore' },
    }).then((r) => r.status);
  const confirm = async (extra: Record<string, unknown>) => {
    const version = (await hoursOf(h, dev, prev)).json.version as number;
    return statusesOf(
      await syncOps(h, dev, [{ type: 'MONTH_CONFIRM', month: prev, version, ...extra }]),
    );
  };
  const declared = () => h.db.otherEmployerWeek.findMany({ where: { driverId } });

  before(async () => {
    h = await startHarness();
    A = await seedCompany(h, 'settimane');
    ({ owner, admin } = await enablePresenze(h, A));
    driverId = A.drivers[0]!.id;
    dev = await activateDevice(h, await login(h, A.users.DISPATCHER), driverId);
  });
  after(async () => {
    await h?.close();
  });

  test('91: седмица, която завършва в следващия месец, не се обявява от този', async () => {
    assert.equal(await close(), 200);
    const weeks = (await hoursOf(h, dev, prev)).json.weeks as { monday: string }[];
    assert.deepEqual(
      weeks.map((w) => w.monday),
      monthMondays(prev),
    );
    for (const w of weeks) assert.ok(addDays(w.monday, 6) <= lastDayOf(prev), w.monday);
    const spill = mondayOf(lastDayOf(prev));
    if (addDays(spill, 6) > lastDayOf(prev)) {
      assert.deepEqual(
        await confirm({ otherEmployer: true, otherWeeks: [{ monday: spill, minutes: 60 }] }),
        ['CONFLICT'],
      );
    }
    const first = monthMondays(prev)[0]!;
    assert.deepEqual(
      await confirm({ otherEmployer: true, otherWeeks: [{ monday: first, minutes: 120 }] }),
      ['APPLIED'],
    );
    const rows = await declared();
    assert.equal(rows.length, 1);
    assert.equal(rows[0]!.purgeAt.getUTCFullYear() >= Number(prev.slice(0, 4)) + 5, true);
  });

  test('91: ново потвърждение след повторно отваряне заменя седмиците на месеца', async () => {
    assert.equal(await reopen(), 200);
    assert.equal(await close(), 200);
    const second = monthMondays(prev)[1]!;
    assert.deepEqual(
      await confirm({ otherEmployer: true, otherWeeks: [{ monday: second, minutes: 90 }] }),
      ['APPLIED'],
    );
    assert.deepEqual(
      (await declared()).map((r) => [r.monday.toISOString().slice(0, 10), r.minutes]),
      [[second, 90]],
      'старата седмица не остава',
    );
    assert.equal(await reopen(), 200);
    assert.equal(await close(), 200);
    assert.deepEqual(await confirm({ otherEmployer: false }), ['APPLIED']);
    assert.equal((await declared()).length, 0, '„Нямам друг работодател“ маха обявеното');
    const weeks = (await hoursOf(h, dev, prev)).json.weeks as { otherMinutes: number | null }[];
    assert.ok(weeks.every((w) => w.otherMinutes === null));
  });
});
