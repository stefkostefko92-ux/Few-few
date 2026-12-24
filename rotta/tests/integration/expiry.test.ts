import { test, before, after, describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  enabled,
  startHarness,
  seedCompany,
  login,
  call,
  currentTotp,
  type Harness,
} from './harness.js';
import type { MailMessage } from '../../src/mail/smtp.js';
import { closeExpired } from '../../src/services/expiry.js';
import { addMonths } from '../../src/billing/quote.js';

/** Изтекъл абонамент: 12 месеца само четене, писмо 30 дни преди края, после закриване (SPEC инв. 65). */

const skip = !enabled && 'нужен е TEST_DATABASE_URL към база *_test';
const DAY = 86_400_000;

describe('изтекъл абонамент — 12 месеца, после закриване (инв. 65)', { skip }, () => {
  let h: Harness;
  const sent: MailMessage[] = [];
  const send = async (m: MailMessage) => {
    sent.push(m);
    return true;
  };

  before(async () => {
    h = await startHarness();
  });
  after(async () => {
    await h?.close();
  });

  test('65: писмо 30 дни преди края, веднъж; после закриване след 60 дни; без срок и в срок — нищо', async () => {
    const E = await seedCompany(h, 'scaduta');
    const T = await seedCompany(h, 'prova');
    const U = await seedCompany(h, 'interna');
    const now = new Date();
    // Expired 12 months minus 20 days ago: inside the 30-day notice window.
    await h.db.company.update({
      where: { id: E.id },
      data: { paidUntil: addMonths(new Date(now.getTime() + 20 * DAY), -12), trialUntil: null },
    });
    await h.db.company.update({
      where: { id: T.id },
      data: { trialUntil: new Date(now.getTime() - 5 * DAY) },
    });
    await closeExpired({ db: h.db, send }, now);
    const notice = sent.filter((m) => m.to === E.users.OWNER.email);
    assert.equal(notice.length, 1, 'писмото до собственика');
    assert.match(notice[0]!.text, /cancellat/);
    assert.ok(!sent.some((m) => m.to === T.users.OWNER.email || m.to === U.users.OWNER.email));
    await closeExpired({ db: h.db, send }, now);
    assert.equal(sent.filter((m) => m.to === E.users.OWNER.email).length, 1, 'само веднъж');

    // 12 months and a day: the contract closes; erasure 60 days later, like a closure by the owner.
    await h.db.company.update({
      where: { id: E.id },
      data: { paidUntil: addMonths(new Date(now.getTime() - DAY), -12) },
    });
    await closeExpired({ db: h.db, send }, now);
    const closed = await h.db.company.findUniqueOrThrow({ where: { id: E.id } });
    assert.ok(closed.closureScheduledFor);
    const days = (closed.closureScheduledFor.getTime() - now.getTime()) / DAY;
    assert.ok(days > 59.9 && days <= 60, `изтриване след ${days} дни`);
    assert.equal(
      await h.db.job.count({
        where: { kind: 'ERASE_COMPANY', payload: { path: ['companyId'], equals: E.id } },
      }),
      1,
    );
    const audit = await h.db.auditLog.findFirstOrThrow({
      where: { companyId: E.id, action: 'company.closure_auto' },
    });
    assert.equal(audit.actorUserId, null);
    assert.ok(sent.some((m) => m.to === E.users.OWNER.email && /chiuso/.test(m.text)));
    for (const c of [T, U]) {
      const row = await h.db.company.findUniqueOrThrow({ where: { id: c.id } });
      assert.equal(row.closureScheduledFor, null);
    }

    // The owner cancels to pay: no new closure for 30 days.
    const owner = await login(h, E.users.OWNER);
    assert.equal(
      (await call(h, 'DELETE', '/api/v1/company/closure', { cookie: owner })).status,
      200,
    );
    await closeExpired({ db: h.db, send }, now);
    assert.equal(
      (await h.db.company.findUniqueOrThrow({ where: { id: E.id } })).closureScheduledFor,
      null,
      'отменено — 30 дни за плащане',
    );
    await closeExpired({ db: h.db, send }, new Date(now.getTime() + 31 * DAY));
    assert.ok(
      (await h.db.company.findUniqueOrThrow({ where: { id: E.id } })).closureScheduledFor,
      'без плащане — пак закриване',
    );
    void currentTotp;
  });
});
