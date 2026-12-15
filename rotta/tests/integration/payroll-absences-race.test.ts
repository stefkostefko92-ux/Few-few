import { test, before, after, describe } from 'node:test';
import assert from 'node:assert/strict';
import { shiftMonth, romeMonth } from '../../src/domain/month.js';
import { insertAbsence } from '../../src/payroll/absences.js';
import { lockPayrollSettings } from '../../src/payroll/config.js';
import { enabled, startHarness, seedCompany, type Harness, type SeedCompany } from './harness.js';
import { enableAbsences, enablePresenze } from './payroll-fixture.js';

/**
 * Изключването и новият запис се редят през заключването на настройките (SPEC инв. 92): запис, който чака
 * изключването, вижда модула изключен и не записва нищо.
 */

const skip = !enabled && 'нужен е TEST_DATABASE_URL към база *_test';

describe('Assenze — изключване срещу нов запис (М28)', { skip }, () => {
  let h: Harness;
  let A: SeedCompany;

  before(async () => {
    h = await startHarness();
    A = await seedCompany(h, 'assenzerace');
    const { owner } = await enablePresenze(h, A);
    await enableAbsences(h, A, owner);
  });
  after(async () => {
    await h?.close();
  });

  test('92: запис по време на изключването — ABSENCES_OFF, нищо не е записано', async () => {
    const day = `${shiftMonth(romeMonth(new Date()), 1)}-10`;
    let locked!: () => void;
    const isLocked = new Promise<void>((resolve) => (locked = resolve));
    let release!: () => void;
    const held = new Promise<void>((resolve) => (release = resolve));
    const disable = h.db.$transaction(async (tx) => {
      await lockPayrollSettings(tx, A.id);
      await tx.payrollConfig.update({
        where: { companyId: A.id },
        data: { absencesEnabledAt: null, absencesEnabledById: null, absencesContractVersion: null },
      });
      locked();
      await held;
    });
    await isLocked;
    const write = h.db.$transaction((tx) =>
      insertAbsence(tx, A.id, h.config.mediaKey, {
        driverId: A.drivers[0]!.id,
        kind: 'FERIE',
        fromDate: day,
        toDate: day,
        minutes: null,
        protocol: null,
        status: 'REQUESTED',
        origin: 'OFFICE',
        deviceId: null,
        createdById: A.users.ADMIN.id,
      }),
    );
    // Записът стига до заключването, докато изключването още не е потвърдено.
    await new Promise((resolve) => setTimeout(resolve, 300));
    release();
    await disable;
    const out = await write;
    assert.equal(out.ok ? 'APPLIED' : out.error, 'ABSENCES_OFF');
    assert.equal(await h.db.absence.count({ where: { companyId: A.id } }), 0);
  });
});
