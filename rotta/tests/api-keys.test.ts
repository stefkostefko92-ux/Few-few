import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  API_SCOPES,
  formatApiToken,
  keyUsable,
  parseApiToken,
  hasScope,
  maxKeyExpiry,
} from '../src/domain/api-key.js';

/** Ключовете на публичното API (SPEC инв. 104): видът на токена, срокът, обхватите. */

const ID = '0f1e2d3c-4b5a-6978-8796-a5b4c3d2e1f0';
const SECRET = 'A'.repeat(43);

test('104: токенът е rotta_<32 hex>.<43 base64url> и се чете обратно до id и тайна', () => {
  const token = formatApiToken(ID, SECRET);
  assert.equal(token, `rotta_0f1e2d3c4b5a69788796a5b4c3d2e1f0.${SECRET}`);
  assert.deepEqual(parseApiToken(token), { id: ID, secret: SECRET });
});

test('104: всичко друго не е токен — без заявка към базата', () => {
  for (const bad of [
    '',
    'rotta_',
    `rotta_0f1e2d3c4b5a69788796a5b4c3d2e1f0`,
    `rotta_0f1e2d3c4b5a69788796a5b4c3d2e1f0.${'A'.repeat(42)}`,
    `rotta_0f1e2d3c4b5a69788796a5b4c3d2e1f0.${'A'.repeat(44)}`,
    `rotta_0F1E2D3C4B5A69788796A5B4C3D2E1F0.${SECRET}`,
    `rotta_0f1e2d3c4b5a69788796a5b4c3d2e1f.${SECRET}`,
    `rotta_0f1e2d3c4b5a69788796a5b4c3d2e1f0.${'A'.repeat(42)}=`,
    `rotta_0f1e2d3c4b5a69788796a5b4c3d2e1f0.${'A'.repeat(42)}+`,
    `xotta_0f1e2d3c4b5a69788796a5b4c3d2e1f0.${SECRET}`,
    `rotta_0f1e2d3c4b5a69788796a5b4c3d2e1f0.${SECRET}.x`,
    `${ID}.${SECRET}`,
  ]) {
    assert.equal(parseApiToken(bad), null, bad);
  }
});

test('104: обхватите са затворен списък; ключът носи само своите', () => {
  assert.deepEqual([...API_SCOPES], ['trips:read', 'orders:write', 'pod:read']);
  assert.equal(hasScope(['trips:read'], 'trips:read'), true);
  assert.equal(hasScope(['trips:read'], 'pod:read'), false);
  assert.equal(hasScope([], 'trips:read'), false);
});

test('104: отнет или изтекъл ключ не става; срокът е изключителен', () => {
  const now = new Date('2026-12-06T10:00:00Z');
  assert.equal(keyUsable({ revokedAt: null, expiresAt: null }, now), true);
  assert.equal(
    keyUsable({ revokedAt: new Date('2026-12-01T00:00:00Z'), expiresAt: null }, now),
    false,
  );
  assert.equal(
    keyUsable({ revokedAt: null, expiresAt: new Date('2026-12-06T10:00:00Z') }, now),
    false,
  );
  assert.equal(
    keyUsable({ revokedAt: null, expiresAt: new Date('2026-12-06T10:00:01Z') }, now),
    true,
  );
});

test('104: срокът е най-много 2 години напред', () => {
  const now = new Date('2026-12-06T10:00:00Z');
  assert.equal(maxKeyExpiry(now).toISOString(), '2028-12-06T10:00:00.000Z');
});
