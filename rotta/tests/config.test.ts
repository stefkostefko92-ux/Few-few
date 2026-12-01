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
  APP_ORIGIN: 'https://rotta.example/',
};

test('конфигурацията: по подразбиране порт 4390, Origin без наклонена черта', () => {
  const c = loadConfig(env);
  assert.equal(c.httpPort, 4390);
  assert.equal(c.appOrigin, 'https://rotta.example');
  assert.equal(c.cookieSecure, true);
});

test('процесът не тръгва с къса тайна или еднакви тайни за офис и устройство (H1)', () => {
  assert.throws(() => loadConfig({ ...env, OFFICE_JWT_SECRET: 'short' }));
  assert.throws(() => loadConfig({ ...env, DEVICE_JWT_SECRET: env.OFFICE_JWT_SECRET }));
  assert.throws(() => loadConfig({ ...env, MEDIA_KEY: 'bm90MzJieXRlcw==' }));
});
