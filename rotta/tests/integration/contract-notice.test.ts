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
import { CONTRACT_VERSION } from '../../src/contract/document.js';
import { addDays, romeDate } from '../../src/domain/deadlines.js';
import { startAcceptanceDeadline } from '../../src/services/acceptance.js';
import { purgeExpired } from '../../src/services/maintenance.js';
import type { MailMessage } from '../../src/mail/smtp.js';

/** Известието за нова версия на договора по т. 8.2 от условията (SPEC инв. 110). */

const skip = !enabled && 'нужен е TEST_DATABASE_URL към база *_test';

describe('contract change notice (inv. 110)', { skip }, () => {
  let h: Harness;
  let A: SeedCompany;
  let B: SeedCompany;
  let orphanId: string;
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
  const today = () => romeDate(new Date());
  const old = {
    version: '2026-12.5',
    conditionsUrl: 'https://rotta.test/legale/condizioni-abbonamento-2026-12.5.pdf',
    dpaUrl: 'https://rotta.test/legale/accordo-art28-2026-12.5.pdf',
  };
  const jobs = () => runPendingJobs({ db: h.db, config: h.config, mailerFactory });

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
    await h.db.user.update({ where: { id: B.users.OWNER.id }, data: { locale: 'bg' } });
    orphanId = (await h.db.company.create({ data: { name: 'Trasporti Senza Titolare' } })).id;
    master = await createUser(h, 'master@carbonstealth.test', { totp: true, platformAdmin: true });
    cookie = await login(h, master);
    const first = await call(h, 'PUT', '/api/v1/master/billing/terms', {
      cookie,
      body: { ...old, ...(await reauth()) },
    });
    assert.equal(first.status, 200, JSON.stringify(first.json));
  });
  after(async () => h?.close());

  test('110: only the master, with reauth; the date is at least 30 days ahead', async () => {
    const owner = await login(h, A.users.OWNER);
    const notMaster = await call(h, 'POST', '/api/v1/master/contract-notices', {
      cookie: owner,
      body: { effectiveOn: addDays(today(), 30), password: 'x', totpCode: '000000' },
    });
    assert.equal(notMaster.status, 403);
    const badCode = await call(h, 'POST', '/api/v1/master/contract-notices', {
      cookie,
      body: { effectiveOn: addDays(today(), 30), password: master.password, totpCode: '000000' },
    });
    assert.equal(badCode.status, 401);
    const soon = await call(h, 'POST', '/api/v1/master/contract-notices', {
      cookie,
      body: { effectiveOn: addDays(today(), 29), ...(await reauth()) },
    });
    assert.equal(soon.status, 400);
    assert.equal(soon.json.error, 'NOTICE_TOO_SOON');
    const late = await call(h, 'POST', '/api/v1/master/contract-notices', {
      cookie,
      body: { effectiveOn: addDays(today(), 181), ...(await reauth()) },
    });
    assert.equal(late.status, 400);
    assert.equal(late.json.error, 'NOTICE_TOO_LATE');
    const extra = await call(h, 'POST', '/api/v1/master/contract-notices', {
      cookie,
      body: { effectiveOn: addDays(today(), 30), version: '2099-01', ...(await reauth()) },
    });
    assert.equal(extra.status, 400, 'the version comes from the code, never from the request');
    assert.equal(await h.db.contractNotice.count(), 0);
  });

  test('110: a new terms version without a notice is refused; a new address for the same one passes', async () => {
    const jump = await call(h, 'PUT', '/api/v1/master/billing/terms', {
      cookie,
      body: {
        version: CONTRACT_VERSION,
        conditionsUrl: `https://rotta.test/legale/condizioni-abbonamento-${CONTRACT_VERSION}.pdf`,
        dpaUrl: `https://rotta.test/legale/accordo-art28-${CONTRACT_VERSION}.pdf`,
        ...(await reauth()),
      },
    });
    assert.equal(jump.status, 409);
    assert.equal(jump.json.error, 'NOTICE_REQUIRED');
    const same = await call(h, 'PUT', '/api/v1/master/billing/terms', {
      cookie,
      body: { ...old, dpaUrl: 'https://rotta.test/dpa-2026-12.5-bis.pdf', ...(await reauth()) },
    });
    assert.equal(same.status, 200, JSON.stringify(same.json));
    await call(h, 'PUT', '/api/v1/master/billing/terms', {
      cookie,
      body: { ...old, ...(await reauth()) },
    });
  });

  test('110: the notice switches the terms, is audited and reaches each owner in their language', async () => {
    const effectiveOn = addDays(today(), 30);
    failFor.add(B.users.OWNER.email);
    const res = await call(h, 'POST', '/api/v1/master/contract-notices', {
      cookie,
      body: { effectiveOn, ...(await reauth()) },
    });
    assert.equal(res.status, 201, JSON.stringify(res.json));
    const notice = res.json.notice as { id: string; version: string; previousVersion: string };
    assert.equal(notice.version, CONTRACT_VERSION);
    assert.equal(notice.previousVersion, '2026-12.5');

    const cfg = await h.db.paymentConfig.findUniqueOrThrow({ where: { id: 'revolut' } });
    assert.equal(cfg.termsVersion, CONTRACT_VERSION);
    assert.equal(
      cfg.termsUrl,
      `${h.config.publicUrl}/legale/condizioni-abbonamento-${CONTRACT_VERSION}.pdf`,
    );
    assert.equal(cfg.dpaUrl, `${h.config.publicUrl}/legale/accordo-art28-${CONTRACT_VERSION}.pdf`);
    const log = await h.db.auditLog.findFirstOrThrow({
      where: { action: 'master.contract.notice' },
    });
    assert.deepEqual(log.meta, { version: CONTRACT_VERSION, effectiveOn });

    const again = await call(h, 'POST', '/api/v1/master/contract-notices', {
      cookie,
      body: { effectiveOn, ...(await reauth()) },
    });
    assert.equal(again.status, 409);
    assert.equal(again.json.error, 'NOTICE_EXISTS');

    await jobs();
    assert.deepEqual(
      sent.map((m) => m.to),
      [A.users.OWNER.email],
      'only owners; the failing address is retried later',
    );
    const it = sent[0]!;
    assert.match(it.subject, new RegExp(`nuova versione ${CONTRACT_VERSION.replace('.', '\\.')}`));
    assert.match(it.text, /Trasporti alfa/);
    assert.match(it.text, /accordo-art28-2026-12\.5\.pdf/);
    assert.match(it.text, /puoi recedere entro il/);
    assert.equal(it.idempotencyKey, `contract-notice-${notice.id}-${A.id}-${A.users.OWNER.id}`);

    const rows = await h.db.contractNoticeDelivery.findMany({ where: { noticeId: notice.id } });
    const byCompany = new Map(rows.map((r) => [r.companyRef, r]));
    assert.ok(byCompany.get(A.id)?.sentAt);
    assert.equal(byCompany.get(A.id)?.email, A.users.OWNER.email);
    assert.equal(byCompany.get(B.id)?.sentAt, null);
    assert.equal(byCompany.get(B.id)?.error, 'SEND_FAILED');
    assert.equal(byCompany.get(orphanId)?.error, 'NO_OWNER');
    assert.equal(byCompany.get(orphanId)?.companyName, 'Trasporti Senza Titolare');

    const list = await call(h, 'GET', '/api/v1/master/contract-notices', { cookie });
    assert.equal(list.status, 200);
    const item = (list.json.notices as Array<Record<string, unknown>>)[0]!;
    assert.equal(item.version, CONTRACT_VERSION);
    assert.equal(item.effectiveOn, effectiveOn);
    assert.deepEqual(item.counts, { sent: 1, pending: 0, failed: 2 });
    assert.deepEqual(
      (item.failed as Array<{ companyName: string; error: string }>).map((f) => f.error).sort(),
      ['NO_OWNER', 'SEND_FAILED'],
    );

    // The retry sends only what is missing.
    failFor.clear();
    const resend = await call(h, 'POST', `/api/v1/master/contract-notices/${notice.id}/resend`, {
      cookie,
      body: await reauth(),
    });
    assert.equal(resend.status, 202, JSON.stringify(resend.json));
    await jobs();
    assert.deepEqual(
      sent.map((m) => m.to),
      [A.users.OWNER.email, B.users.OWNER.email],
    );
    const bg = sent[1]!;
    assert.match(bg.subject, /нова версия/);
    assert.match(bg.text, /Обвързващ е италианският текст/);
    await jobs();
    assert.equal(sent.length, 2, 'nobody receives it twice');
    const missing = await call(
      h,
      'POST',
      '/api/v1/master/contract-notices/00000000-0000-4000-8000-000000000000/resend',
      {
        cookie,
        body: await reauth(),
      },
    );
    assert.equal(missing.status, 404);

    // With the notice in place the terms may point to the new version.
    const builtIn = await call(h, 'PUT', '/api/v1/master/billing/terms', {
      cookie,
      body: {
        version: CONTRACT_VERSION,
        conditionsUrl: cfg.termsUrl,
        dpaUrl: cfg.dpaUrl,
        ...(await reauth()),
      },
    });
    assert.equal(builtIn.status, 200, JSON.stringify(builtIn.json));
  });

  test('110: the delivery proof starts its 5 years at erasure, then the worker deletes it', async () => {
    const now = new Date();
    await h.db.$transaction((tx) => startAcceptanceDeadline(tx, orphanId, now));
    const row = await h.db.contractNoticeDelivery.findFirstOrThrow({
      where: { companyRef: orphanId },
    });
    assert.equal(row.purgeAt?.getUTCFullYear(), now.getUTCFullYear() + 5);
    await h.db.contractNoticeDelivery.update({
      where: { id: row.id },
      data: { purgeAt: new Date(now.getTime() - 1000) },
    });
    await purgeExpired(h.db, now);
    assert.equal(await h.db.contractNoticeDelivery.count({ where: { companyRef: orphanId } }), 0);
    assert.equal(await h.db.contractNoticeDelivery.count({ where: { companyRef: A.id } }), 1);
  });
});

describe('contract change notice without mail (inv. 110)', { skip }, () => {
  let h: Harness;
  before(async () => {
    h = await startHarness();
  });
  after(async () => h?.close());

  test('110: without SMTP nothing is issued', async () => {
    const m = await createUser(h, 'master@carbonstealth.test', { totp: true, platformAdmin: true });
    const cookie = await login(h, m);
    await h.db.user.update({ where: { id: m.id }, data: { totpLastStep: null } });
    const res = await call(h, 'POST', '/api/v1/master/contract-notices', {
      cookie,
      body: {
        effectiveOn: addDays(romeDate(new Date()), 40),
        password: m.password,
        totpCode: currentTotp(m),
      },
    });
    assert.equal(res.status, 409);
    assert.equal(res.json.error, 'SMTP_MISSING');
    assert.equal(await h.db.contractNotice.count(), 0);
  });
});
