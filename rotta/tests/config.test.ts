import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadConfig } from '../src/config.js';

const key = Buffer.alloc(32, 1).toString('base64');
const env = {
  DATABASE_URL: 'postgresql://rotta:x@db:5432/rotta',
  OFFICE_JWT_SECRET: 'o'.repeat(40),
  DEVICE_JWT_SECRET: 'd'.repeat(40),
  TOTP_KEY: key,
  MEDIA_KEY: Buffer.alloc(32, 2).toString('base64'),
  SETTINGS_KEY: Buffer.alloc(32, 3).toString('base64'),
  APP_ORIGIN: 'https://rotta.example/',
};

test('конфигурацията: по подразбиране порт 4390, Origin без наклонена черта', () => {
  const c = loadConfig(env);
  assert.equal(c.httpPort, 4390);
  assert.equal(c.appOrigin, 'https://rotta.example');
  assert.equal(c.cookieSecure, true);
  // Без nginx отпред X-Forwarded-For е на клиента: доверието е изрично (compose), не по подразбиране.
  assert.equal(c.trustProxy, false);
  assert.equal(loadConfig({ ...env, TRUST_PROXY: 'true' }).trustProxy, true);
});

test('процесът не тръгва с къса тайна или еднакви тайни за офис и устройство (H1)', () => {
  assert.throws(() => loadConfig({ ...env, OFFICE_JWT_SECRET: 'short' }));
  assert.throws(() => loadConfig({ ...env, DEVICE_JWT_SECRET: env.OFFICE_JWT_SECRET }));
  assert.throws(() => loadConfig({ ...env, MEDIA_KEY: 'bm90MzJieXRlcw==' }));
  assert.throws(() => loadConfig({ ...env, SETTINGS_KEY: undefined }), 'без ключа на настройките');
});

test('SMTP от средата: на Brevo, порт 2525 по подразбиране; само 2525, 587 или 465; трите полета заедно', () => {
  assert.equal(loadConfig(env).mail, null);
  const smtp = {
    SMTP_USER: 'u@smtp-brevo.com',
    SMTP_PASS: 'xsmtpsib-key',
    MAIL_FROM: 'pod@rotta.example',
  };
  const c = loadConfig({ ...env, ...smtp });
  assert.deepEqual(c.mail, {
    host: 'smtp-relay.brevo.com',
    port: 2525,
    user: 'u@smtp-brevo.com',
    pass: 'xsmtpsib-key',
    from: { email: 'pod@rotta.example', name: 'Rotta' },
  });
  assert.equal(loadConfig({ ...env, ...smtp, SMTP_PORT: '465' }).mail?.port, 465);
  assert.throws(() => loadConfig({ ...env, ...smtp, SMTP_PORT: '25' }));
  assert.throws(() => loadConfig({ ...env, SMTP_USER: 'u@smtp-brevo.com' }));
});

test('OSRM само на вътрешен адрес (SPEC инв. 83): публичен адрес спира процеса', () => {
  for (const url of [
    'http://osrm:5000',
    'http://localhost:5000',
    'http://10.0.0.7:5000',
    'http://osrm.internal:5000',
  ])
    assert.equal(loadConfig({ ...env, OSRM_URL: url }).routing.osrmUrl, url);
  for (const url of ['https://router.project-osrm.org', 'http://93.184.216.34:5000'])
    assert.throws(() => loadConfig({ ...env, OSRM_URL: url }), url);
});

test('таваните на AI (инв. 108) стигат до контейнера: compose ги подава, празното е по подразбиране', async () => {
  const { readFileSync } = await import('node:fs');
  const compose = readFileSync(new URL('../docker-compose.yml', import.meta.url), 'utf8');
  for (const k of ['AI_ORDERS_DAILY_LIMIT', 'AI_PLATFORM_DAILY_LIMIT']) {
    assert.match(compose, new RegExp(`^  ${k}: \\$\\{${k}:-\\}$`, 'm'), k);
  }
  const c = loadConfig({ ...env, AI_ORDERS_DAILY_LIMIT: '', AI_PLATFORM_DAILY_LIMIT: '' });
  assert.equal(c.aiOrdersDailyLimit, 100);
  assert.equal(c.aiPlatformDailyLimit, 2000);
  assert.equal(loadConfig({ ...env, AI_PLATFORM_DAILY_LIMIT: '500' }).aiPlatformDailyLimit, 500);
});
