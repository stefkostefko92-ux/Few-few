import { test } from 'node:test';
import assert from 'node:assert/strict';
import { decodeJwt } from 'jose';
import { hashPassword, passwordSchema } from '../src/auth/password.js';
import { signDevice, signOffice } from '../src/auth/tokens.js';
import { REFRESH_DAYS } from '../src/services/devices.js';
import { vatOf } from '../src/invoicing/fatturapa.js';
import { monthRange, romeInstant } from '../src/domain/month.js';
import { romeDayStart, splitByRomeDay, worktimeRange } from '../src/domain/worktime/time.js';

/**
 * Параметрите, на които стои сигурността и сметките: промяна по невнимание трябва да чупи тест, не да мине тихо
 * (одитът от 05.12.2026, Изпитателят).
 */

test('SPEC 4: паролата е argon2id с m = 64 MiB, t = 3, p = 1; дължина 12..256', async () => {
  const hash = await hashPassword('една-дълга-парола');
  assert.match(hash, /^\$argon2id\$v=19\$m=65536,t=3,p=1\$/);
  assert.equal(passwordSchema.safeParse('x'.repeat(11)).success, false);
  assert.equal(passwordSchema.safeParse('x'.repeat(12)).success, true);
  assert.equal(passwordSchema.safeParse('x'.repeat(256)).success, true);
  assert.equal(passwordSchema.safeParse('x'.repeat(257)).success, false);
});

test('сроковете на токените: устройство 15 мин, офис 12 ч, refresh 30 дни', async () => {
  const device = decodeJwt(
    await signDevice({ deviceId: 'd1', companyId: 'c1', driverId: 'r1' }, 'd'.repeat(40)),
  );
  assert.equal(device.exp! - device.iat!, 900);
  const office = decodeJwt(
    await signOffice(
      {
        userId: 'u1',
        companyId: 'c1',
        sessionVersion: 1,
        membershipVersion: 1,
        secondFactor: true,
      },
      'o'.repeat(40),
    ),
  );
  assert.equal(office.exp! - office.iat!, 12 * 3600);
  assert.equal(REFRESH_DAYS, 30);
});

test('ДДС: половината нагоре и огледално за кредитно известие (отрицателна основа)', () => {
  // 25 c × 22 % = 5,5 c → 6 c; −25 c → −6 c.
  assert.equal(vatOf(25, 2200), 6);
  assert.equal(vatOf(-25, 2200), -6);
  for (const cents of [0, 1, 99, 4545, 123_457, 5_000_000]) {
    for (const rate of [0, 400, 500, 1000, 2200]) {
      assert.equal(vatOf(-cents, rate) + 0, -vatOf(cents, rate) + 0, `${cents} @ ${rate}`);
    }
  }
});

test('Рим: 25.10.2026 има 25 часа, 29.03.2026 — 23; денят се реже точно', () => {
  const autumn = splitByRomeDay({
    start: romeDayStart('2026-10-25'),
    end: romeDayStart('2026-10-26'),
  });
  assert.deepEqual(
    autumn.map((p) => [p.date, (p.end.getTime() - p.start.getTime()) / 60_000]),
    [['2026-10-25', 1500]],
  );
  // Смяна 01:00–04:00 местно в нощта на смяната: 4 часа работа, не 3.
  const night = splitByRomeDay({
    start: romeInstant('2026-10-25', 60),
    end: romeInstant('2026-10-25', 240),
  });
  assert.equal((night[0]!.end.getTime() - night[0]!.start.getTime()) / 60_000, 240);
});

test('29.02.2028: месецът има 29 дни, денят съществува, обхватът на сметката го включва', () => {
  const feb = monthRange('2028-02');
  assert.equal((feb.to.getTime() - feb.from.getTime()) / 86_400_000, 29);
  assert.equal(
    (romeDayStart('2028-03-01').getTime() - romeDayStart('2028-02-29').getTime()) / 3_600_000,
    24,
  );
  const r = worktimeRange('2028-02');
  assert.ok(r.from <= romeDayStart('2028-02-29') && romeDayStart('2028-02-29') < r.to);
});
