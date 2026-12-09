import { test, before, after, describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  enabled,
  startHarness,
  seedCompany,
  createUser,
  login,
  call,
  currentTotp,
  type Harness,
  type SeedCompany,
  type SeedUser,
} from './harness.js';
import { runPendingJobs } from '../../src/jobs/runner.js';
import { addDays, romeDate } from '../../src/domain/deadlines.js';
import { formatNoticeDate } from '../../src/contract/notice-mail.js';
import { sendContractNotice } from '../../src/services/contract-notice.js';
import type { MailMessage } from '../../src/mail/smtp.js';

/** Т. 8.2: всеки получател има своите 30 дни от изпращането, не от издаването (SPEC инв. 110). */

const skip = !enabled && 'нужен е TEST_DATABASE_URL към база *_test';

describe('contract notice — 30 days per recipient (inv. 110)', { skip }, () => {
  let h: Harness;
  let A: SeedCompany;
  let B: SeedCompany;
  let master: SeedUser;
  let cookie: string;
  const sent: MailMessage[] = [];
  const failFor = new Set<string>();
  const mailerFactory = () => ({
    send: async (m: MailMessage) => {
      if (failFor.has(m.to)) throw new Error('smtp down');
      sent.push(m);
    },
  });
  const reauth = async () => {
    await h.db.user.update({ where: { id: master.id }, data: { totpLastStep: null } });
    return { password: master.password, totpCode: currentTotp(master) };
  };
  const jobs = () => runPendingJobs({ db: h.db, config: h.config, mailerFactory });
  const today = () => romeDate(new Date());

  before(async () => {
    h = await startHarness(
      {
        mail: {
          host: 'smtp-relay.brevo.com',
          port: 2525,
          user: 'u@smtp-brevo.com',
          pass: 'smtp-key-0123456789',
          from: { email: 'noreply@rotta.invalid', name: 'Rotta' },
        },
      },
      { mailerFactory },
    );
    A = await seedCompany(h, 'alfa');
    B = await seedCompany(h, 'beta');
    master = await createUser(h, 'master@carbonstealth.test', { totp: true, platformAdmin: true });
    cookie = await login(h, master);
    const terms = await call(h, 'PUT', '/api/v1/master/billing/terms', {
      cookie,
      body: {
        version: '2026-12.5',
        conditionsUrl: 'https://rotta.test/legale/condizioni-abbonamento-2026-12.5.pdf',
        dpaUrl: 'https://rotta.test/legale/accordo-art28-2026-12.5.pdf',
        ...(await reauth()),
      },
    });
    assert.equal(terms.status, 200, JSON.stringify(terms.json));
  });
  after(async () => h?.close());

  test('110: a mail sent late gives its recipient 30 days from the sending; the panel lists it', async () => {
    const effectiveOn = addDays(today(), 30);
    failFor.add(B.users.OWNER.email);
    const res = await call(h, 'POST', '/api/v1/master/contract-notices', {
      cookie,
      body: { effectiveOn, ...(await reauth()) },
    });
    assert.equal(res.status, 201, JSON.stringify(res.json));
    const id = (res.json.notice as { id: string }).id;
    await jobs();
    const onTime = sent.find((m) => m.to === A.users.OWNER.email)!;
    assert.match(onTime.text, new RegExp(formatNoticeDate(effectiveOn, 'it')));
    const rowA = await h.db.contractNoticeDelivery.findFirstOrThrow({
      where: { noticeId: id, companyRef: A.id },
    });
    assert.equal(rowA.effectiveOn, effectiveOn, 'sent on time: the notice date');

    // Ten days pass before B's mail leaves: the notice (and A's on-time mail) now date 20 days away.
    const shifted = addDays(today(), 20);
    await h.db.contractNotice.update({ where: { id }, data: { effectiveOn: shifted } });
    await h.db.contractNoticeDelivery.update({
      where: { id: rowA.id },
      data: { effectiveOn: shifted },
    });
    failFor.clear();
    const resend = await call(h, 'POST', `/api/v1/master/contract-notices/${id}/resend`, {
      cookie,
      body: await reauth(),
    });
    assert.equal(resend.status, 202, JSON.stringify(resend.json));
    await jobs();
    const late = sent.find((m) => m.to === B.users.OWNER.email)!;
    const own = addDays(today(), 30);
    assert.match(late.text, new RegExp(formatNoticeDate(own, 'it')));
    assert.doesNotMatch(late.text, new RegExp(formatNoticeDate(shifted, 'it')));
    const rowB = await h.db.contractNoticeDelivery.findFirstOrThrow({
      where: { noticeId: id, companyRef: B.id },
    });
    assert.equal(rowB.effectiveOn, own);

    const list = await call(h, 'GET', '/api/v1/master/contract-notices', { cookie });
    assert.equal(list.status, 200);
    const item = (list.json.notices as Array<Record<string, unknown>>)[0]!;
    assert.deepEqual(item.later, [
      { companyName: 'Trasporti beta', email: B.users.OWNER.email, effectiveOn: own },
    ]);
  });

  test('110: a mail that leaves after midnight in Rome keeps 30 days from the sending in the proof', async () => {
    const notice = await h.db.contractNotice.findFirstOrThrow({ select: { id: true } });
    const C = await seedCompany(h, 'gamma');
    // Rome: 23:59:59 on 31.12.2099 when the mail is built, 00:00:01 on 1.1.2100 when it has left.
    const clock = [new Date('2099-12-31T22:59:59Z'), new Date('2099-12-31T23:00:01Z')];
    const mails: MailMessage[] = [];
    const res = await sendContractNotice(
      {
        db: h.db,
        publicUrl: 'https://rotta.test',
        send: async (m) => (mails.push(m), true),
        now: () => clock.shift() ?? new Date('2099-12-31T23:00:01Z'),
      },
      notice.id,
    );
    assert.equal(res.sent, 1, 'only the new owner');
    assert.equal(mails[0]!.to, C.users.OWNER.email);
    assert.match(mails[0]!.text, new RegExp(formatNoticeDate('2100-01-30', 'it')));
    const row = await h.db.contractNoticeDelivery.findFirstOrThrow({
      where: { noticeId: notice.id, companyRef: C.id },
    });
    assert.equal(row.sentAt?.toISOString(), '2099-12-31T23:00:01.000Z', 'the same clock');
    assert.equal(row.effectiveOn, '2100-01-31', '30 days from the day it left, never 29');
  });
});
