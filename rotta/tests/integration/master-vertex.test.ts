import { test, before, after, describe } from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import {
  enabled,
  startHarness,
  createUser,
  login,
  call,
  currentTotp,
  type Harness,
  type SeedUser,
} from './harness.js';

/**
 * The master panel's Vertex AI setting (SPEC inv. 63, 108): a checked service account, the secret never in a
 * response, and the probe asks Google OAuth for a cloud-platform token without calling the model.
 */

const skip = !enabled && 'нужен е TEST_DATABASE_URL към база *_test';

describe('master panel — Vertex AI (inv. 108)', { skip }, () => {
  let h: Harness;
  let master: SeedUser;
  let cookie = '';
  let google: Server;
  const bodies: string[] = [];
  const { privateKey } = generateKeyPairSync('rsa', {
    modulusLength: 2048,
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
    publicKeyEncoding: { type: 'spki', format: 'pem' },
  });
  const sa = {
    type: 'service_account',
    project_id: 'rotta-ai-eu',
    private_key_id: 'k1',
    private_key: privateKey,
    client_email: 'orders@rotta-ai-eu.iam.gserviceaccount.com',
  };

  const put = async (body: Record<string, unknown>) => {
    await h.db.user.update({ where: { id: master.id }, data: { totpLastStep: null } });
    return call(h, 'PUT', '/api/v1/master/settings/vertex', {
      cookie,
      body: { ...body, password: master.password, totpCode: currentTotp(master) },
    });
  };

  before(async () => {
    google = createServer((req, res) => {
      let b = '';
      req.on('data', (c: Buffer) => (b += c.toString('utf8')));
      req.on('end', () => {
        bodies.push(b);
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ access_token: 'ya29.fake', expires_in: 3600 }));
      });
    });
    await new Promise<void>((r) => google.listen(0, '127.0.0.1', () => r()));
    const { port } = google.address() as AddressInfo;
    h = await startHarness({ fcmTokenUrl: `http://127.0.0.1:${port}/token` });
    master = await createUser(h, 'master@carbonstealth.test', { totp: true, platformAdmin: true });
    cookie = await login(h, master);
  });
  after(async () => {
    await h?.close();
    await new Promise<void>((r) => google?.close(() => r()));
  });

  test('not configured: status none, probe NOT_CONFIGURED', async () => {
    const s = await call(h, 'GET', '/api/v1/master/settings', { cookie });
    const vertex = (s.json.settings as Record<string, { source: string }>).vertex;
    assert.equal(vertex?.source, 'none');
    const t = await call(h, 'POST', '/api/v1/master/settings/vertex/test', { cookie });
    assert.deepEqual(t.json, { ok: false, error: 'NOT_CONFIGURED' });
  });

  test('checks: secret required, a real service account, the same project', async () => {
    assert.equal((await put({ projectId: 'rotta-ai-eu' })).json.error, 'SECRET_REQUIRED');
    const bad = await put({ projectId: 'rotta-ai-eu', secret: JSON.stringify({ type: 'user' }) });
    assert.equal(bad.json.error, 'BAD_SERVICE_ACCOUNT');
    const other = await put({ projectId: 'other-project', secret: JSON.stringify(sa) });
    assert.equal(other.json.error, 'PROJECT_MISMATCH');
    const region = await put({
      projectId: 'rotta-ai-eu',
      region: 'us',
      secret: JSON.stringify(sa),
    });
    assert.equal(region.status, 400, 'the region is fixed to eu, not a setting');
  });

  test('saved: secret encrypted and never returned; probe gets a cloud-platform token', async () => {
    const ok = await put({ projectId: 'rotta-ai-eu', secret: JSON.stringify(sa) });
    assert.equal(ok.status, 200, JSON.stringify(ok.json));
    assert.ok(!JSON.stringify(ok.json).includes('PRIVATE KEY'));
    const vertex = (ok.json.settings as Record<string, Record<string, unknown>>).vertex;
    assert.deepEqual(vertex?.value, { projectId: 'rotta-ai-eu' });
    assert.equal(vertex?.secretSet, true);
    const row = await h.db.platformSetting.findUnique({ where: { key: 'vertex' } });
    assert.ok(row?.secretEnc && !row.secretEnc.includes('PRIVATE KEY'));

    const t = await call(h, 'POST', '/api/v1/master/settings/vertex/test', { cookie });
    assert.deepEqual(t.json, { ok: true, error: null });
    const assertion = new URLSearchParams(bodies.at(-1)).get('assertion') ?? '';
    const payload = JSON.parse(
      Buffer.from(assertion.split('.')[1] ?? '', 'base64url').toString(),
    ) as {
      scope: string;
      iss: string;
    };
    assert.equal(payload.scope, 'https://www.googleapis.com/auth/cloud-platform');
    assert.equal(payload.iss, sa.client_email);
    assert.ok(!h.logs.join('').includes('PRIVATE KEY'));
  });
});
