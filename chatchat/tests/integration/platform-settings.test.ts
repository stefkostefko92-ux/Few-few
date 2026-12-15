import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, test } from 'node:test';
import { randomBytes } from 'node:crypto';
import { processOutbox, scheduleDigests } from '../../src/services/email/outbox.js';
import { SecretKeyring } from '../../src/services/integrations/secrets.js';
import { PlatformConfigProvider } from '../../src/services/platform/provider.js';
import { MailRuntime } from '../../src/services/platform/mail-runtime.js';
import { retentionFromPlatform } from '../../src/services/platform/limits.js';
import {
  db,
  makeUser,
  resetDb,
  signIn,
  startApp,
  systemDb,
  type Client,
  type Harness,
} from './helpers.js';
import { ask, newCase, seedWorld, type World } from './world.js';
import {
  BREVO_KEY,
  BREVO_KEY_2,
  PLATFORM_ENV,
  platformRig,
  resetPlatform,
  secondProcess,
  SERVICE_ACCOUNT,
  SMTP_KEY,
  type PlatformRig,
} from './platform-world.js';

/**
 * Мастър панелът — docs/specs/platform-settings.md (AC-PS-01…09, 12, 14): достъпът, тайните,
 * имейлът (Brevo API), AI (Vertex в ЕС), сроковете и таваните, презареждането без рестарт.
 */

const SETTINGS = '/api/v1/platform/settings';

let h: Harness;
let rig: PlatformRig;
let w: World;
let master: Client;
let masterEmail: string;

before(async () => {
  rig = platformRig();
  h = await startApp({ platform: rig.deps, platformAi: rig.ai });
});
after(async () => {
  await h.close();
  await db.$disconnect();
});
beforeEach(async () => {
  await resetDb();
  await resetPlatform();
  await rig.provider.refresh();
  rig.mailers.reset();
  rig.ai.reset();
  w = await seedWorld(h);
  const user = await makeUser({ tenantId: w.tenantA.id, role: 'PLATFORM_ADMIN', name: 'Master' });
  masterEmail = user.email;
  master = await signIn(h, user);
});

const put = (c: Client, section: string, body: unknown) =>
  c.req('PUT', `${SETTINGS}/${section}`, body);

describe('AC-PS-01 · достъп', () => {
  test('само платформеният администратор с минат втори фактор', async () => {
    assert.equal((await master.get(SETTINGS)).status, 200);
    for (const c of [w.tenantAdmin, w.support, w.portalAlfa]) {
      assert.equal((await c.get(SETTINGS)).status, 403);
      assert.equal((await put(c, 'brand', { productName: 'X' })).status, 403);
    }
    const anon = await master.get(SETTINGS, { cookie: false });
    assert.equal(anon.status, 401);
    const noCsrf = await master.req(
      'PUT',
      `${SETTINGS}/brand`,
      { productName: 'X' },
      { csrf: null },
    );
    assert.equal(noCsrf.status, 403);
    const half = await signIn(
      h,
      await makeUser({ tenantId: w.tenantA.id, role: 'PLATFORM_ADMIN', name: 'Half' }),
      { mfaPassed: false },
    );
    assert.deepEqual(
      [(await half.get(SETTINGS)).status, (await half.get(SETTINGS)).body.code],
      [401, 'mfa_required'],
    );
    const noTotp = await signIn(
      h,
      await makeUser({
        tenantId: w.tenantA.id,
        role: 'PLATFORM_ADMIN',
        name: 'NoTotp',
        mfa: false,
      }),
    );
    assert.deepEqual(
      [(await noTotp.get(SETTINGS)).status, (await noTotp.get(SETTINGS)).body.code],
      [403, 'mfa_setup_required'],
    );
  });
});

describe('AC-PS-02 · тайните', () => {
  test('изгледът казва само „зададена“; в базата е шифрована; одитът — само имената', async () => {
    const res = await put(master, 'email', {
      enabled: true,
      fromEmail: 'assistenza@example.com',
      fromName: 'Assistenza',
      apiKey: BREVO_KEY,
    });
    assert.equal(res.status, 200, JSON.stringify(res.body));
    const view = (await master.get(SETTINGS)).body.settings;
    assert.deepEqual(view.email.apiKey, { set: true, source: 'panel' });
    assert.deepEqual(
      [view.email.fromEmail.value, view.email.fromEmail.source],
      ['assistenza@example.com', 'panel'],
    );
    const all = JSON.stringify([res.body, view]);
    assert.equal(all.includes(BREVO_KEY), false, 'не в API');
    const row = await systemDb.platformSettings.findUniqueOrThrow({ where: { id: 'platform' } });
    assert.equal((row.secrets ?? '').includes(BREVO_KEY), false, 'не открито в базата');
    assert.equal(JSON.stringify(row.values).includes(BREVO_KEY), false);
    const audit = await db.auditEvent.findFirstOrThrow({
      where: { action: 'platform.settings.update' },
    });
    assert.equal(audit.tenantId, null, 'платформено — не се вижда от администратора на клиент');
    assert.equal(JSON.stringify(audit.detail).includes(BREVO_KEY), false, 'не в одита');
    assert.deepEqual((audit.detail as { secretsChanged: string[] }).secretsChanged, ['apiKey']);
  });

  test('AC-PS-03 · null връща към .env/подразбирането', async () => {
    await put(master, 'brand', { productName: 'Assistenza Quadri' });
    let view = (await master.get(SETTINGS)).body.settings;
    assert.deepEqual(
      [view.brand.productName.value, view.brand.productName.source],
      ['Assistenza Quadri', 'panel'],
    );
    await put(master, 'brand', { productName: null });
    view = (await master.get(SETTINGS)).body.settings;
    assert.deepEqual(
      [view.brand.productName.value, view.brand.productName.source],
      ['ChatChat', 'default'],
    );
  });
});

describe('AC-PS-04 · без SETTINGS_KEK — само за четене', () => {
  test('изгледът казва available:false; промяна — 503 settings_unavailable', async () => {
    const ro = platformRig({ keyring: null });
    const h2 = await startApp({ platform: ro.deps });
    try {
      const c = master.withBase(h2.base);
      const view = await c.get(SETTINGS);
      assert.equal(view.status, 200);
      assert.equal(view.body.settings.available, false);
      const res = await put(c, 'brand', { productName: 'X' });
      assert.deepEqual([res.status, res.body.code], [503, 'settings_unavailable']);
    } finally {
      await h2.close();
    }
  });
});

describe('AC-PS-04 · изгубен или сменен SETTINGS_KEK', () => {
  test('тайните не се отварят → важи .env; записът в панела работи и ги изчиства', async () => {
    await put(master, 'email', {
      enabled: true,
      fromEmail: 'assistenza@example.com',
      apiKey: BREVO_KEY,
    });
    const lost = new PlatformConfigProvider({
      system: systemDb,
      keyring: new SecretKeyring(randomBytes(32)),
      env: PLATFORM_ENV,
    });
    await lost.refresh();
    assert.equal(lost.get().email.apiKey.source, 'default', 'нечетимото не се ползва');
    assert.equal(lost.get().email.enabled, false);
    const changed = await lost.update('brand', { productName: 'Dopo il ripristino' }, 'cli');
    assert.equal(changed.secretsUnreadable, true, 'одитът казва, че тайните са изчистени');
    const row = await systemDb.platformSettings.findUniqueOrThrow({ where: { id: 'platform' } });
    assert.equal(row.secrets, null, 'нечетимите тайни отпадат при записа');
    assert.equal(lost.get().brand.productName.value, 'Dopo il ripristino');
  });
});

describe('AC-PS-05/06 · имейл (Brevo)', () => {
  test('SMTP ключ → brevo_smtp_key; включване без ключ или подател → email_incomplete', async () => {
    const smtp = await put(master, 'email', { apiKey: SMTP_KEY });
    assert.deepEqual(
      [smtp.status, smtp.body.code, smtp.body.fields],
      [422, 'brevo_smtp_key', ['apiKey']],
    );
    const incomplete = await put(master, 'email', { enabled: true, apiKey: BREVO_KEY });
    assert.deepEqual([incomplete.status, incomplete.body.code], [422, 'email_incomplete']);
  });

  test('тестовото писмо — само до влезлия администратор; код без тялото на Brevo; лимит 5/10 мин.', async () => {
    await put(master, 'email', {
      enabled: true,
      fromEmail: 'assistenza@example.com',
      fromName: 'Assistenza',
      apiKey: BREVO_KEY,
    });
    const res = await master.req('POST', `${SETTINGS}/email/test`, { to: 'altro@evil.test' });
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.deepEqual(res.body.result, { ok: true, code: 'ok' });
    assert.equal(rig.mailers.sent.length, 1);
    assert.equal(rig.mailers.sent[0]?.to, masterEmail, 'параметър за получател не се приема');
    assert.equal(rig.mailers.configs.at(-1)?.apiKey, BREVO_KEY);
    // Brevo отказва ключа (401) — изпращачът връща само кода на статуса.
    rig.mailers.next.push({ ok: false, retry: false, code: 'http_401' });
    const bad = await master.req('POST', `${SETTINGS}/email/test`);
    assert.deepEqual(bad.body.result, { ok: false, code: 'auth_failed' });
    for (let i = 0; i < 3; i += 1) await master.req('POST', `${SETTINGS}/email/test`);
    const limited = await master.req('POST', `${SETTINGS}/email/test`);
    assert.equal(limited.status, 429);
    const audits = await db.auditEvent.count({ where: { action: 'platform.settings.test' } });
    assert.equal(audits, 5);
  });

  test('AC-PS-07 · нов ключ важи за следващото изпращане без рестарт; изключен — нищо не тръгва', async () => {
    const runtime = new MailRuntime(rig.provider, rig.mailers.factory);
    await put(master, 'email', {
      enabled: true,
      fromEmail: 'assistenza@example.com',
      fromName: 'Assistenza',
      apiKey: BREVO_KEY,
    });
    assert.equal(runtime.policy.enabled(), true);
    const mail = { to: 'x@example.com', subject: 's', text: 't', html: '<p>t</p>', tag: 'TEST' };
    await runtime.send({ ...mail, idempotencyKey: 'k1' });
    await put(master, 'email', { apiKey: BREVO_KEY_2 });
    await runtime.send({ ...mail, idempotencyKey: 'k2' });
    assert.deepEqual(
      rig.mailers.configs.map((c) => c.apiKey),
      [BREVO_KEY, BREVO_KEY_2],
    );
    await put(master, 'email', { enabled: false });
    assert.equal(runtime.policy.enabled(), false);
    const report = await processOutbox({
      db,
      system: systemDb,
      mailer: runtime,
      enabled: () => runtime.policy.enabled(),
      logger: { info: () => undefined, warn: () => undefined },
      baseUrl: 'https://chatchat.test',
      maxAttempts: 3,
      digestHour: 7,
    });
    assert.equal(report.claimed, 0, 'изключен имейл — outbox-ът не се обработва');
  });

  test('изключен имейл: дайджести не се трупат; дайджест от друг ден се пропуска (stale)', async () => {
    const quiet = { info: () => undefined, warn: () => undefined };
    const deps = (on: boolean) => ({
      db,
      system: systemDb,
      mailer: rig.mailers.factory({ apiKey: BREVO_KEY, fromEmail: 'a@example.com', fromName: 'A' }),
      enabled: () => on,
      logger: quiet,
      baseUrl: 'https://chatchat.test',
      maxAttempts: 3,
      digestHour: 7,
    });
    const prefs = await w.support.patch('/api/v1/notifications/preferences', {
      digest: 'DAILY',
      timeZone: 'UTC',
    });
    assert.equal(prefs.status, 200, JSON.stringify(prefs.body));
    const morning = new Date('2026-10-10T08:00:00Z');
    assert.equal(await scheduleDigests(deps(false), morning), 0, 'изключен — нищо не се планира');
    assert.equal(await scheduleDigests(deps(true), morning), 1);
    await processOutbox(deps(true), new Date('2026-10-11T08:00:00Z'));
    const row = await db.emailOutbox.findFirstOrThrow({ where: { kind: 'DIGEST' } });
    assert.deepEqual([row.status, row.lastError], ['SKIPPED', 'stale']);
    assert.equal(rig.mailers.sent.length, 0);
  });
});

describe('Одитът е в транзакцията на промяната', () => {
  test('падне ли одитът, промяната се отменя (няма промяна без следа)', async () => {
    await assert.rejects(
      rig.provider.update('brand', { productName: 'Senza audit' }, 'cli', undefined, async () => {
        throw new Error('audit down');
      }),
      /audit down/,
    );
    assert.equal(rig.provider.get().brand.productName.value, 'ChatChat');
    const row = await systemDb.platformSettings.findUnique({ where: { id: 'platform' } });
    assert.equal(JSON.stringify(row?.values ?? {}).includes('Senza audit'), false);
  });
});

describe('AC-PS-08/09 · AI (Vertex в ЕС)', () => {
  const aiBody = {
    enabled: true,
    projectId: 'chatchat-eu-test',
    region: 'europe-west4',
    model: 'claude-opus-5',
    serviceAccount: SERVICE_ACCOUNT,
  };

  test('регион извън ЕС → region_not_eu; невалиден ключ → invalid_service_account', async () => {
    const london = await put(master, 'ai', { ...aiBody, region: 'europe-west2' });
    assert.deepEqual([london.status, london.body.code], [422, 'region_not_eu']);
    const bad = await put(master, 'ai', {
      ...aiBody,
      serviceAccount: '{"type":"authorized_user"}',
    });
    assert.deepEqual([bad.status, bad.body.code], [422, 'invalid_service_account']);
  });

  test('изключен AI → чатът 503 ai_unavailable; включен → следващият въпрос е с новите настройки, без рестарт', async () => {
    const caseId = await newCase(w.portalAlfa);
    const off = await ask(w.portalAlfa, caseId, 'Errore E37 sul quadro');
    assert.deepEqual([off.status, off.body.code], [503, 'ai_unavailable']);
    const res = await put(master, 'ai', aiBody);
    assert.equal(res.status, 200, JSON.stringify(res.body));
    const on = await ask(w.portalAlfa, caseId, 'Errore E37 dopo il riavvio');
    assert.equal(on.status, 201, JSON.stringify(on.body));
    const built = rig.ai.builds.at(-1);
    assert.deepEqual(
      [built?.projectId, built?.region, built?.model, built?.credentials?.clientEmail],
      [
        'chatchat-eu-test',
        'europe-west4',
        'claude-opus-5',
        'vertex@chatchat-eu-test.iam.gserviceaccount.com',
      ],
    );
    await put(master, 'ai', { model: 'claude-sonnet-5' });
    await ask(w.portalAlfa, caseId, 'E37 ancora');
    assert.equal(rig.ai.builds.at(-1)?.model, 'claude-sonnet-5');
    const readyz = (await fetch(`${h.base}/readyz`).then((r) => r.json())) as { ai: boolean };
    assert.equal(readyz.ai, true);
  });

  test('„Провери връзката“ — само код; лимит 5/10 мин.', async () => {
    await put(master, 'ai', aiBody);
    rig.ai.probeResult = 'auth_failed';
    const res = await master.req('POST', `${SETTINGS}/ai/test`);
    assert.deepEqual(res.body.result, { ok: false, code: 'auth_failed' });
    assert.equal(rig.ai.probes.at(-1)?.region, 'europe-west4');
    for (let i = 0; i < 4; i += 1) await master.req('POST', `${SETTINGS}/ai/test`);
    assert.equal((await master.req('POST', `${SETTINGS}/ai/test`)).status, 429);
  });
});

describe('AC-PS-12 · срокове и тавани', () => {
  test('ретенцията от панела влиза в дневния прогон; таван над твърдия → limit_out_of_range', async () => {
    const res = await put(master, 'limits', {
      retentionNotificationDays: 30,
      retentionCaseDays: 0,
    });
    assert.equal(res.status, 200, JSON.stringify(res.body));
    const opts = retentionFromPlatform(rig.provider.get(), PLATFORM_ENV.retention);
    assert.equal(opts.notificationDays, 30);
    assert.equal(opts.caseDays, null, '0 = не се трие');
    assert.equal(opts.auditDays, 3650, 'неуказаното — от .env');
    const over = await put(master, 'limits', { uploadPhotoMb: 11 });
    assert.deepEqual(
      [over.status, over.body.code, over.body.fields],
      [422, 'limit_out_of_range', ['uploadPhotoMb']],
    );
  });
});

describe('AC-PS-14 · друг процес вижда промяната по версията', () => {
  test('втори доставчик (друга инстанция/worker) — след refresh вижда новото', async () => {
    const other = secondProcess(rig);
    await other.refresh();
    const before = other.version;
    await put(master, 'brand', { productName: 'Assistenza Quadri' });
    await other.refresh();
    assert.ok(other.version > before);
    assert.equal(other.get().brand.productName.value, 'Assistenza Quadri');
  });
});
