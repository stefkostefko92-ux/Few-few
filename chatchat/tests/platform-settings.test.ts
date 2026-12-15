import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { describe, test } from 'node:test';
import { SecretKeyring } from '../src/services/integrations/secrets.js';
import {
  accentOn,
  brevoKeyProblem,
  parseServiceAccount,
  validateSection,
} from '../src/services/platform/schema.js';
import { resolveEffective, viewOf, type EnvDefaults } from '../src/services/platform/effective.js';
import { openPlatformSecrets, sealPlatformSecrets } from '../src/services/platform/seal.js';

/**
 * Мастър панелът (docs/specs/platform-settings.md): проверките на входа, приоритетът
 * панел > .env > подразбиране, контрастът на акцента, границите на сроковете и таваните,
 * шифроването на тайните. Без база — интеграционните са в tests/integration/platform-*.test.ts.
 */

const SA = JSON.stringify({
  type: 'service_account',
  project_id: 'chatchat-eu-test',
  client_email: 'vertex@chatchat-eu-test.iam.gserviceaccount.com',
  private_key:
    '-----BEGIN FAKE TEST KEY-----\nZmFrZS10ZXN0LWtleS1ub3QtYS1zZWNyZXQ=\n-----END FAKE TEST KEY-----\n',
});

const ENV: EnvDefaults = {
  email: { apiKey: '', fromEmail: '', fromName: 'ChatChat', digestHour: 7, delaySeconds: 300 },
  ai: {
    projectId: 'env-project',
    region: 'eu',
    model: 'claude-opus-5',
    embeddingModel: 'gemini-embedding-001',
    credentialsFile: '',
  },
  retention: {
    sessionDays: 30,
    caseDays: null,
    directDays: null,
    groupDays: null,
    channelDays: null,
    notificationDays: 90,
    presenceDays: 7,
    metadataDays: 90,
    proposalDays: null,
    auditDays: 3650,
  },
};

describe('AC-PS-05 · Имейл (Brevo)', () => {
  test('API ключ — да; SMTP ключ — brevo_smtp_key; друго — invalid_secret', () => {
    assert.equal(brevoKeyProblem(`xkeysib-${'a'.repeat(64)}-${'B'.repeat(16)}`), null);
    assert.equal(brevoKeyProblem(`xsmtpsib-${'a'.repeat(64)}-${'B'.repeat(16)}`), 'brevo_smtp_key');
    assert.equal(brevoKeyProblem('sk-live-123'), 'invalid_secret');
    assert.equal(brevoKeyProblem('xkeysib-'), 'invalid_secret');
  });

  test('подател: имейлът се проверява; името без нов ред (header injection)', () => {
    const ok = validateSection('email', {
      enabled: true,
      fromEmail: 'assistenza@example.com',
      fromName: 'Assistenza tecnica',
    });
    assert.ok(ok.ok);
    const badMail = validateSection('email', { fromEmail: 'non-un-indirizzo' });
    assert.deepEqual(badMail.ok ? null : badMail.fields, ['fromEmail']);
    const injected = validateSection('email', { fromName: 'Assistenza\r\nBcc: x@evil.test' });
    assert.deepEqual(injected.ok ? null : injected.fields, ['fromName']);
  });

  test('непознато поле → отказ (strict); null = върни към .env', () => {
    const unknown = validateSection('email', { smtpHost: 'smtp-relay.brevo.com' });
    assert.equal(unknown.ok, false);
    const cleared = validateSection('email', { fromName: null, apiKey: null });
    assert.ok(cleared.ok);
    assert.deepEqual(cleared.patch, { fromName: null, apiKey: null });
  });
});

describe('AC-PS-08 · AI (Vertex в ЕС)', () => {
  test('регионът: eu и ЕС регионите — да; Лондон, Цюрих, САЩ — region_not_eu', () => {
    for (const region of ['eu', 'europe-west1', 'europe-west4', 'europe-west8', 'europe-north1']) {
      assert.ok(validateSection('ai', { region }).ok, region);
    }
    for (const region of ['europe-west2', 'europe-west6', 'us-east5', 'global', 'EU']) {
      const r = validateSection('ai', { region });
      assert.deepEqual(r.ok ? null : [r.code, r.fields], ['region_not_eu', ['region']], region);
    }
  });

  test('проект и модел по формат; моделът за търсене — само изброените', () => {
    assert.ok(validateSection('ai', { projectId: 'chatchat-eu-test', model: 'claude-opus-5' }).ok);
    assert.equal(validateSection('ai', { projectId: 'X' }).ok, false);
    assert.equal(validateSection('ai', { model: 'gpt-5' }).ok, false);
    assert.equal(validateSection('ai', { embeddingModel: 'text-embedding-3' }).ok, false);
    assert.ok(validateSection('ai', { embeddingModel: 'off' }).ok);
  });

  test('ключът на service account: валиден JSON с type/client_email/private_key; иначе invalid_service_account', () => {
    const parsed = parseServiceAccount(SA);
    assert.ok(parsed);
    assert.equal(parsed.clientEmail, 'vertex@chatchat-eu-test.iam.gserviceaccount.com');
    assert.equal(parseServiceAccount('{"type":"authorized_user"}'), null);
    assert.equal(parseServiceAccount('не е json'), null);
    assert.equal(parseServiceAccount(JSON.stringify({ type: 'service_account' })), null);
    const big = JSON.stringify({ ...JSON.parse(SA), pad: 'x'.repeat(17 * 1024) });
    assert.equal(parseServiceAccount(big), null, 'таван 16 KB');
    const r = validateSection('ai', { serviceAccount: '{"type":"authorized_user"}' });
    assert.deepEqual(r.ok ? null : [r.code, r.fields], [
      'invalid_service_account',
      ['serviceAccount'],
    ]);
  });
});

describe('AC-PS-10 · Марка', () => {
  test('акцентът: текстът върху него — черен или бял, по-контрастният (≥ 4.5:1)', () => {
    assert.equal(accentOn('#0b5cad'), '#ffffff');
    assert.equal(accentOn('#ffd34d'), '#000000');
    assert.equal(accentOn('#7f7f7f'), '#000000');
  });

  test('акцентът трябва да се вижда върху светлия фон (≥ 3:1, WCAG 1.4.11); иначе accent_low_contrast', () => {
    assert.ok(validateSection('brand', { accent: '#0b5cad' }).ok);
    assert.ok(validateSection('brand', { accent: '#777777' }).ok, '#777 върху бяло е 4.48:1');
    const pale = validateSection('brand', { accent: '#ffd34d' });
    assert.deepEqual(pale.ok ? null : [pale.code, pale.fields], [
      'accent_low_contrast',
      ['accent'],
    ]);
    assert.equal(validateSection('brand', { accent: 'blue' }).ok, false);
    assert.equal(validateSection('brand', { accent: '#12345' }).ok, false);
  });

  test('името на продукта: 1–40 знака, без контролни символи', () => {
    assert.ok(validateSection('brand', { productName: 'Assistenza Quadri' }).ok);
    assert.equal(validateSection('brand', { productName: '' }).ok, false);
    assert.equal(validateSection('brand', { productName: 'a'.repeat(41) }).ok, false);
    assert.equal(validateSection('brand', { productName: 'Nome\u0007' }).ok, false);
  });
});

describe('AC-PS-12 · Срокове и тавани', () => {
  test('ретенцията — същите граници като .env; 0 = „не се трие“ само за класовете по избор', () => {
    assert.ok(validateSection('limits', { retentionAuditDays: 365 }).ok);
    assert.equal(validateSection('limits', { retentionAuditDays: 364 }).ok, false);
    assert.equal(validateSection('limits', { retentionMetadataDays: 6 }).ok, false);
    assert.ok(validateSection('limits', { retentionCaseDays: 0 }).ok);
    assert.equal(validateSection('limits', { retentionCaseDays: 10 }).ok, false, 'под 30');
    assert.equal(validateSection('limits', { retentionSessionDays: 0 }).ok, false);
  });

  test('таваните могат само да се намалят: снимка ≤ 10 MB, лог ≤ 2 MB, документ ≤ 50 MB', () => {
    assert.ok(
      validateSection('limits', { uploadPhotoMb: 5, uploadLogMb: 1, uploadDocumentMb: 20 }).ok,
    );
    for (const [field, value] of [
      ['uploadPhotoMb', 11],
      ['uploadLogMb', 3],
      ['uploadDocumentMb', 51],
      ['uploadPhotoMb', 0],
    ] as const) {
      const r = validateSection('limits', { [field]: value });
      assert.deepEqual(r.ok ? null : [r.code, r.fields], ['limit_out_of_range', [field]], field);
    }
    assert.equal(validateSection('limits', { digestHour: 24 }).ok, false);
    assert.equal(validateSection('limits', { emailDelayMinutes: 1441 }).ok, false);
  });
});

describe('AC-PS-03 · Приоритетът панел > .env > подразбиране', () => {
  test('без панел — .env и подразбирането, с източника', () => {
    const eff = resolveEffective(ENV, null);
    assert.equal(eff.ai.projectId.value, 'env-project');
    assert.equal(eff.ai.projectId.source, 'env');
    assert.equal(eff.brand.productName.value, 'ChatChat');
    assert.equal(eff.brand.productName.source, 'default');
    assert.equal(eff.email.enabled, false, 'без ключ имейлът е изключен');
  });

  test('панелът печели; null (липсващо) връща към .env', () => {
    const eff = resolveEffective(ENV, {
      values: { ai: { projectId: 'panel-project', region: 'europe-west4' } },
      secrets: { brevoApiKey: `xkeysib-${'a'.repeat(40)}` },
    });
    assert.deepEqual([eff.ai.projectId.value, eff.ai.projectId.source], ['panel-project', 'panel']);
    assert.deepEqual([eff.ai.region.value, eff.ai.region.source], ['europe-west4', 'panel']);
    assert.deepEqual([eff.ai.model.value, eff.ai.model.source], ['claude-opus-5', 'env']);
    assert.equal(eff.email.apiKey.source, 'panel');
  });

  test('AC-PS-02 · изгледът няма тайни — само set + източник', () => {
    const key = `xkeysib-${'z'.repeat(40)}`;
    const eff = resolveEffective(ENV, {
      values: { email: { enabled: true, fromEmail: 'a@example.com' } },
      secrets: { brevoApiKey: key, gcpServiceAccount: SA },
    });
    const view = viewOf(eff, true);
    const text = JSON.stringify(view);
    assert.equal(text.includes(key), false);
    assert.equal(text.includes('ZmFrZS10ZXN0'), false, 'съдържанието на ключа');
    assert.equal(text.includes('FAKE TEST KEY'), false);
    assert.deepEqual(view.email.apiKey, { set: true, source: 'panel' });
    assert.deepEqual(view.ai.serviceAccount, { set: true, source: 'panel' });
    assert.equal(view.available, true);
  });
});

describe('Шифроването на тайните (SETTINGS_KEK)', () => {
  const k1 = randomBytes(32);
  const k2 = randomBytes(32);

  test('кръг: шифровано → отворено; в шифъра няма открит текст', () => {
    const ring = new SecretKeyring(k1);
    const sealed = sealPlatformSecrets(ring, { brevoApiKey: 'xkeysib-tajna-123' });
    assert.equal(sealed.includes('xkeysib'), false);
    assert.deepEqual(openPlatformSecrets(ring, sealed), { brevoApiKey: 'xkeysib-tajna-123' });
  });

  test('подправен шифър или чужд ключ → грешка, никога повредени данни', () => {
    const sealed = sealPlatformSecrets(new SecretKeyring(k1), { a: 'b' });
    const flipped = sealed.slice(0, -4) + (sealed.endsWith('AAAA') ? 'BBBB' : 'AAAA');
    assert.throws(() => openPlatformSecrets(new SecretKeyring(k1), flipped));
    assert.throws(() => openPlatformSecrets(new SecretKeyring(k2), sealed));
  });

  test('ротация: старият ключ само чете (SETTINGS_KEK_PREVIOUS)', () => {
    const sealed = sealPlatformSecrets(new SecretKeyring(k1), { a: 'b' });
    assert.deepEqual(openPlatformSecrets(new SecretKeyring(k2, [k1]), sealed), { a: 'b' });
  });

  test('шифър на конектор (друг AAD) не се отваря като настройки на платформата', async () => {
    const { sealSecrets } = await import('../src/services/integrations/secrets.js');
    const ring = new SecretKeyring(k1);
    assert.throws(() => openPlatformSecrets(ring, sealSecrets(ring, 'tenant-1', { a: 'b' })));
  });
});

describe('SETTINGS_KEK в средата', () => {
  const k = Buffer.alloc(32, 9).toString('base64');
  test('празно → панелът е само за четене; валиден → ключ + стари за четене', async () => {
    const { loadPlatformConfig, settingsKeys } = await import('../src/config-platform.js');
    assert.equal(settingsKeys(loadPlatformConfig({})), null);
    const other = Buffer.alloc(32, 8).toString('base64');
    const keys = settingsKeys(
      loadPlatformConfig({ SETTINGS_KEK: k, SETTINGS_KEK_PREVIOUS: other }),
    );
    assert.equal(keys?.previous.length, 1);
  });

  test('къс ключ, същият като друг ключ или невалиден стар → процесът не тръгва', async () => {
    const { loadPlatformConfig } = await import('../src/config-platform.js');
    assert.throws(() => loadPlatformConfig({ SETTINGS_KEK: 'short' }), /32 байта/);
    assert.throws(() => loadPlatformConfig({ SETTINGS_KEK: k, MFA_ENC_KEY: k }), /различен/);
    assert.throws(() => loadPlatformConfig({ SETTINGS_KEK: k, INTEGRATION_KEK: k }), /различен/);
    assert.throws(() => loadPlatformConfig({ SETTINGS_KEK: k, SETTINGS_KEK_PREVIOUS: 'x' }));
  });
});

describe('Прегледът на PR #566 (Кодаджията, AI-джията)', () => {
  test('забавянето на писмата: от .env — секундите без закръгляне; от панела — минутите', () => {
    const env20 = { ...ENV, email: { ...ENV.email, delaySeconds: 20 } };
    assert.equal(resolveEffective(env20, null).limits.emailDelayMs, 20_000);
    const panel = resolveEffective(env20, {
      values: { limits: { emailDelayMinutes: 3 } },
      secrets: {},
    });
    assert.equal(panel.limits.emailDelayMs, 180_000);
  });

  test('името в писмата: `$` не е шаблон; „ChatChat“ в името на канал не се заменя', async () => {
    const { renderEmail } = await import('../src/services/email/templates.js');
    const urgent = renderEmail(
      'it',
      { kind: 'CASE_URGENT', caseNumber: 'CASE-2026-000001', link: 'https://x' },
      { productName: "Acme $' $$" },
    );
    assert.match(urgent.subject, /^Acme \$' \$\$: caso urgente CASE-2026-000001$/);
    const channel = renderEmail(
      'en',
      { kind: 'MESSAGE', place: { type: 'CHANNEL', name: 'ChatChat team' }, link: 'https://x' },
      { productName: 'Assistenza Quadri' },
    );
    assert.match(channel.subject, /^Assistenza Quadri: new message in “ChatChat team”$/);
  });

  test('„Провери връзката“: лош ключ → auth_failed без мрежа; 400 на модела → model_not_found', async () => {
    const { probeCode, probeVertex } = await import('../src/services/platform/vertex.js');
    const credentials = parseServiceAccount(SA);
    assert.ok(credentials);
    const cfg = {
      projectId: 'chatchat-eu-test',
      region: 'eu',
      model: 'claude-opus-5',
      embeddingModel: 'off' as const,
      credentials,
    };
    // Ключът на фикстурата не е истински: подписът на JWT пада локално, преди мрежата.
    assert.equal(await probeVertex(cfg, 2000), 'auth_failed');
    assert.equal(await probeVertex({ ...cfg, region: 'europe-west2' }, 2000), 'region_not_eu');
    // vertex-sdk обвива грешките (APIConnectionError без status) — статусът е в `cause`.
    assert.equal(probeCode({ cause: { status: 403 } }, 'model'), 'auth_failed');
    assert.equal(probeCode({ status: 400 }, 'model'), 'model_not_found');
    assert.equal(probeCode({ status: 404 }, 'embedding'), 'model_not_found');
    assert.equal(probeCode({ status: 400 }, 'embedding'), 'unavailable');
    assert.equal(probeCode({ status: 429 }, 'model'), 'unavailable');
    assert.equal(probeCode(new Error('network'), 'model'), 'unavailable');
  });
});
