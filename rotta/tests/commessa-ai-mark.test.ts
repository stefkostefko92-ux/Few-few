import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadConfig } from '../src/config.js';
import { OrderBody } from '../src/http/public-api/order-body.js';
import { CommessaBody, CommessaCreateBody } from '../src/http/routes/commessa-body.js';

/** Знакът „Da bozza IA“ и таванът на платформата за черновите от документи (SPEC инв. 108). */

const body = {
  customerId: '00000000-0000-4000-8000-000000000001',
  loadDate: '2027-01-10',
  stops: [{ kind: 'DELIVERY', name: 'Magazzino', address: 'Via Roma 1, Milano' }],
};

test('108: знакът aiDraft се приема само при създаване от офиса и само като true', () => {
  assert.equal(CommessaCreateBody.safeParse({ ...body, aiDraft: true }).success, true);
  assert.equal(CommessaCreateBody.safeParse(body).success, true);
  assert.equal(CommessaCreateBody.safeParse({ ...body, aiDraft: false }).success, false);
  assert.equal(CommessaBody.safeParse({ ...body, aiDraft: true }).success, false, 'PUT');
  assert.equal(OrderBody.safeParse({ ...body, aiDraft: true }).success, false, 'публичното API');
});

const env = {
  DATABASE_URL: 'postgresql://rotta:x@db:5432/rotta',
  OFFICE_JWT_SECRET: 'o'.repeat(40),
  DEVICE_JWT_SECRET: 'd'.repeat(40),
  TOTP_KEY: Buffer.alloc(32, 1).toString('base64'),
  MEDIA_KEY: Buffer.alloc(32, 2).toString('base64'),
  SETTINGS_KEY: Buffer.alloc(32, 3).toString('base64'),
  APP_ORIGIN: 'https://rotta.example/',
};

test('108: таванът на платформата — по подразбиране 2000, от средата, в граници', () => {
  assert.equal(loadConfig(env).aiPlatformDailyLimit, 2000);
  assert.equal(loadConfig({ ...env, AI_PLATFORM_DAILY_LIMIT: '50' }).aiPlatformDailyLimit, 50);
  assert.throws(() => loadConfig({ ...env, AI_PLATFORM_DAILY_LIMIT: '0' }));
  assert.throws(() => loadConfig({ ...env, AI_PLATFORM_DAILY_LIMIT: '1000001' }));
});
