import { test, before, after, describe } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import {
  enabled,
  startHarness,
  seedCompany,
  createUser,
  login,
  call,
  currentTotp,
  activateDevice,
  createTrip,
  type Harness,
  type SeedCompany,
  type SeedUser,
} from './harness.js';
import type { MailMessage } from '../../src/mail/smtp.js';

/** Фирми, покана, проба и само четене от мастър панела (SPEC инв. 65). */

const skip = !enabled && 'нужен е TEST_DATABASE_URL към база *_test';
const DAY = 86_400_000;

describe('фирми, покана, проба и само четене (П4)', { skip }, () => {
  let h: Harness;
  let A: SeedCompany;
  let master: SeedUser;
  let cookie: string;
  const sent: MailMessage[] = [];

  const reauth = async () => {
    await h.db.user.update({ where: { id: master.id }, data: { totpLastStep: null } });
    return { password: master.password, totpCode: currentTotp(master) };
  };
  const create = (body: Record<string, unknown>) =>
    call(h, 'POST', '/api/v1/master/companies', { cookie, body });
  const tokenOf = (m: MailMessage) => /\/invito\/([A-Za-z0-9_.-]+)/.exec(m.text)![1]!;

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
      { mailerFactory: () => ({ send: async (m) => void sent.push(m) }) },
    );
    A = await seedCompany(h, 'alfa');
    master = await createUser(h, 'master@carbonstealth.test', { totp: true, platformAdmin: true });
    cookie = await login(h, master);
  });
  after(async () => {
    await h?.close();
  });

  test('65: нова фирма — собственик с покана по имейл, проба 30 дни; само мастър', async () => {
    const owner = await login(h, A.users.OWNER);
    assert.equal(
      (await call(h, 'POST', '/api/v1/master/companies', { cookie: owner, body: {} })).status,
      403,
    );
    const r = await create({
      name: 'Autotrasporti Bianchi Srl',
      vatNumber: 'IT01234567890',
      ownerName: 'Lucia Bianchi',
      ownerEmail: 'Lucia@Bianchi-Trasporti.invalid',
    });
    assert.equal(r.status, 201, JSON.stringify(r.json));
    assert.deepEqual(r.json.invite, { sent: true, url: null });
    const companyId = String((r.json.company as { id: string }).id);
    const company = await h.db.company.findUniqueOrThrow({ where: { id: companyId } });
    assert.ok(company.trialUntil);
    const days = (company.trialUntil.getTime() - Date.now()) / DAY;
    assert.ok(days > 29.9 && days <= 30, `проба ${days}`);
    const m = await h.db.membership.findFirstOrThrow({
      where: { companyId, role: 'OWNER' },
      include: { user: true },
    });
    assert.equal(m.user.email, 'lucia@bianchi-trasporti.invalid');
    const mail = sent.at(-1)!;
    assert.equal(mail.to, 'lucia@bianchi-trasporti.invalid');
    const token = tokenOf(mail);
    const row = await h.db.ownerInvite.findFirstOrThrow({ where: { companyId } });
    assert.ok(!row.tokenHash.includes(token), 'само SHA-256 на токена');

    const list = await call(h, 'GET', '/api/v1/master/companies', { cookie });
    const mine = (list.json.companies as { id: string; subscription: { kind: string } }[]).find(
      (c) => c.id === companyId,
    )!;
    assert.equal(mine.subscription.kind, 'trial');
    const legacy = (list.json.companies as { id: string; subscription: { kind: string } }[]).find(
      (c) => c.id === A.id,
    )!;
    assert.equal(legacy.subscription.kind, 'unlimited', 'фирма от CLI/демо — без срок');
  });

  test('65: поканата — паролата по правилата, веднъж, после вход с TOTP настройка', async () => {
    const r = await create({
      name: 'Trasporti Verdi',
      ownerName: 'Paolo Verdi',
      ownerEmail: 'paolo@verdi.invalid',
      trialDays: 14,
    });
    const token = tokenOf(sent.at(-1)!);
    const info = await call(h, 'GET', `/api/v1/invite/${token}`, { origin: null });
    assert.equal(info.status, 200);
    assert.deepEqual(info.json, {
      company: 'Trasporti Verdi',
      email: 'paolo@verdi.invalid',
      terms: null,
    });
    assert.equal((await call(h, 'GET', '/api/v1/invite/nope', { origin: null })).status, 404);
    const weak = await call(h, 'POST', `/api/v1/invite/${token}`, { body: { password: 'short' } });
    assert.equal(weak.status, 400);
    const ok = await call(h, 'POST', `/api/v1/invite/${token}`, {
      body: { password: 'una-password-lunga-123' },
    });
    assert.equal(ok.status, 200, JSON.stringify(ok.json));
    const again = await call(h, 'POST', `/api/v1/invite/${token}`, {
      body: { password: 'una-password-lunga-456' },
    });
    assert.equal(again.status, 410);
    assert.equal(again.json.error, 'INVITE_USED');
    const signIn = await call(h, 'POST', '/api/v1/auth/login', {
      body: { email: 'paolo@verdi.invalid', password: 'una-password-lunga-123' },
    });
    assert.equal(signIn.json.status, 'TOTP_SETUP', 'собственикът задава TOTP');

    // A new invitation voids the old one; an expired one says so.
    const companyId = String((r.json.company as { id: string }).id);
    const re = await call(h, 'POST', `/api/v1/master/companies/${companyId}/invite`, { cookie });
    assert.equal(re.status, 200, JSON.stringify(re.json));
    const fresh = tokenOf(sent.at(-1)!);
    await h.db.ownerInvite.updateMany({
      where: { companyId, usedAt: null },
      data: { expiresAt: new Date(Date.now() - 1000) },
    });
    const late = await call(h, 'POST', `/api/v1/invite/${fresh}`, {
      body: { password: 'una-password-lunga-789' },
    });
    assert.equal(late.status, 410);
    assert.equal(late.json.error, 'INVITE_EXPIRED');
  });

  test('65: имейл на шофьорски акаунт — 409', async () => {
    const disp = await login(h, A.users.DISPATCHER);
    const d = await call(h, 'POST', '/api/v1/drivers', {
      cookie: await login(h, A.users.MANAGER),
      body: { firstName: 'Gino', lastName: 'Rossi', email: 'gino.rossi@alfa.invalid' },
    });
    assert.equal(d.status, 201, JSON.stringify(d.json));
    void disp;
    const taken = await create({
      name: 'Trasporti X',
      ownerName: 'Gino Rossi',
      ownerEmail: 'gino.rossi@alfa.invalid',
    });
    assert.equal(taken.status, 409);
    assert.equal(taken.json.error, 'DRIVER_ACCOUNT');
  });

  test('65: изтекла фирма — само четене, освен износа и паролата; шофьорът довършва; удължаване', async () => {
    const B = await seedCompany(h, 'beta');
    const disp = await login(h, B.users.DISPATCHER);
    const owner = await login(h, B.users.OWNER);
    const trip = await createTrip(h, disp, B.drivers[0]!.id);
    const dev = await activateDevice(h, disp, B.drivers[0]!.id);
    await h.db.company.update({
      where: { id: B.id },
      data: { trialUntil: new Date(Date.now() - DAY), paidUntil: null },
    });

    const blocked = await call(h, 'POST', '/api/v1/trips', {
      cookie: disp,
      body: { date: '2026-12-03', stops: [{ kind: 'DELIVERY', name: 'X', address: 'Via Y 1' }] },
    });
    assert.equal(blocked.status, 402);
    assert.equal(blocked.json.error, 'SUBSCRIPTION_EXPIRED');
    assert.equal(
      (await call(h, 'GET', '/api/v1/trips?from=2026-12-01&to=2026-12-31', { cookie: disp }))
        .status,
      200,
    );
    assert.equal(
      (await call(h, 'POST', '/api/v1/exports', { cookie: owner, body: {} })).status,
      202,
    );
    assert.equal(
      (await call(h, 'PATCH', '/api/v1/me', { cookie: disp, body: { theme: 'dark' } })).status,
      200,
    );
    const me = await call(h, 'GET', '/api/v1/me', { cookie: disp });
    assert.equal(
      (me.json.company as { subscription: { kind: string } }).subscription.kind,
      'expired',
    );
    const done = await call(h, 'POST', '/api/driver/v1/sync', {
      bearer: dev.accessToken,
      origin: null,
      body: {
        ops: [
          {
            opId: randomUUID(),
            type: 'STOP_COMPLETE',
            stopId: trip.stopIds[0],
            completedAt: new Date().toISOString(),
          },
        ],
      },
    });
    assert.equal(
      (done.json.results as { status: string }[])[0]!.status,
      'APPLIED',
      'шофьорът довършва',
    );

    const noAuth = await call(h, 'POST', `/api/v1/master/companies/${B.id}/extend`, {
      cookie,
      body: { days: 30, maxDrivers: 2, reason: 'Bonifico 12/2026', password: 'x', totpCode: '0' },
    });
    assert.equal(noAuth.status, 401);
    const ext = await call(h, 'POST', `/api/v1/master/companies/${B.id}/extend`, {
      cookie,
      body: { days: 30, maxDrivers: 2, reason: 'Bonifico 12/2026', ...(await reauth()) },
    });
    assert.equal(ext.status, 200, JSON.stringify(ext.json));
    const after = await h.db.company.findUniqueOrThrow({ where: { id: B.id } });
    assert.ok(after.paidUntil && after.paidUntil.getTime() > Date.now() + 29 * DAY);
    const audit = await h.db.auditLog.findFirst({ where: { action: 'master.company.extend' } });
    assert.equal((audit?.meta as { reason: string }).reason, 'Bonifico 12/2026');
    const open = await call(h, 'POST', '/api/v1/trips', {
      cookie: disp,
      body: { date: '2026-12-03', stops: [{ kind: 'DELIVERY', name: 'X', address: 'Via Y 1' }] },
    });
    assert.equal(open.status, 201, 'платеното отключва веднага');

    // Two active drivers already: the plan's limit is reached.
    const mgr = await login(h, B.users.MANAGER);
    const over = await call(h, 'POST', '/api/v1/drivers', {
      cookie: mgr,
      body: { firstName: 'Terzo', lastName: 'Autista' },
    });
    assert.equal(over.status, 409);
    assert.equal(over.json.error, 'DRIVER_LIMIT');

    const forever = await call(h, 'POST', `/api/v1/master/companies/${B.id}/extend`, {
      cookie,
      body: { days: null, maxDrivers: null, reason: 'Cliente interno', ...(await reauth()) },
    });
    assert.equal(forever.status, 200);
    const unl = await h.db.company.findUniqueOrThrow({ where: { id: B.id } });
    assert.deepEqual([unl.trialUntil, unl.paidUntil, unl.maxDrivers], [null, null, null]);
  });

  // Last: a second harness empties the shared test database.
  test('65: без поща линкът е в отговора веднъж', async () => {
    const off = await startHarness();
    try {
      const m = await createUser(off, 'm@carbonstealth.test', { totp: true, platformAdmin: true });
      const c = await login(off, m);
      const r = await call(off, 'POST', '/api/v1/master/companies', {
        cookie: c,
        body: { name: 'Trasporti Neri', ownerName: 'Ada Neri', ownerEmail: 'ada@neri.invalid' },
      });
      assert.equal(r.status, 201, JSON.stringify(r.json));
      const invite = r.json.invite as { sent: boolean; url: string };
      assert.equal(invite.sent, false);
      assert.match(invite.url, /^https:\/\/rotta\.test\/invito\/[A-Za-z0-9_.-]{20,}$/);
    } finally {
      await off.close();
    }
  });
});
