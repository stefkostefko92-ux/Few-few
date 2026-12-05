import { test, before, after, describe } from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import {
  enabled,
  startHarness,
  seedCompany,
  createUser,
  login,
  call,
  currentTotp,
  activateDevice,
  type Harness,
  type SeedCompany,
  type SeedUser,
} from './harness.js';
import type { MailMessage, SmtpConfig } from '../../src/mail/smtp.js';

/** Мастър панелът — интеграциите (SPEC инв. 63). */

const skip = !enabled && 'нужен е TEST_DATABASE_URL към база *_test';

interface Seen {
  path: string;
  query: URLSearchParams;
  body: string;
}

async function fakeServer(
  answer: (path: string) => { status: number; json: unknown },
): Promise<{ url: string; seen: Seen[]; close: () => Promise<void> }> {
  const seen: Seen[] = [];
  const server: Server = createServer((req, res) => {
    let body = '';
    req.on('data', (c: Buffer) => (body += c.toString('utf8')));
    req.on('end', () => {
      const u = new URL(req.url ?? '/', 'http://x');
      seen.push({ path: u.pathname, query: u.searchParams, body });
      const out = answer(u.pathname);
      res.writeHead(out.status, { 'content-type': 'application/json' });
      res.end(JSON.stringify(out.json));
    });
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()));
  const { port } = server.address() as AddressInfo;
  return {
    url: `http://127.0.0.1:${port}`,
    seen,
    close: () => new Promise((r) => server.close(() => r())),
  };
}

const SMTP_KEY = 'xsmtpsib-0123456789abcdef0123456789abcdef-SECRETSMTP';
const GEO_KEY = 'oc-key-0123456789abcdef-SECRETGEO';

describe('мастър панел — интеграции (П1)', { skip }, () => {
  let h: Harness;
  let A: SeedCompany;
  let master: SeedUser;
  let masterCookie: string;
  let geo: Awaited<ReturnType<typeof fakeServer>>;
  let osrm: Awaited<ReturnType<typeof fakeServer>>;
  let google: Awaited<ReturnType<typeof fakeServer>>;
  const sent: { cfg: SmtpConfig; m: MailMessage }[] = [];
  let smtpFails = false;

  const reauth = async (u: SeedUser) => {
    await h.db.user.update({ where: { id: u.id }, data: { totpLastStep: null } });
    return { password: u.password, totpCode: currentTotp(u) };
  };
  const put = async (key: string, body: Record<string, unknown>, u = master) =>
    call(h, 'PUT', `/api/v1/master/settings/${key}`, {
      cookie: masterCookie,
      body: { ...body, ...(await reauth(u)) },
    });

  before(async () => {
    geo = await fakeServer(() => ({
      status: 200,
      json: {
        results: [{ confidence: 9, geometry: { lat: 44.494, lng: 11.343 } }],
        status: { code: 200, message: 'OK' },
      },
    }));
    osrm = await fakeServer(() => ({
      status: 200,
      json: {
        code: 'Ok',
        routes: [
          { distance: 41_000, duration: 2_400, legs: [{ distance: 41_000, duration: 2_400 }] },
        ],
      },
    }));
    google = await fakeServer(() => ({
      status: 200,
      json: { access_token: 'ya29.fake', expires_in: 3600, token_type: 'Bearer' },
    }));
    h = await startHarness(
      {
        opencageUrl: `${geo.url}/geocode/v1/json`,
        fcmTokenUrl: `${google.url}/token`,
        // The env fallback: SMTP from the server's env file until the panel has its own.
        mail: {
          host: 'smtp-relay.brevo.com',
          port: 2525,
          user: 'env-user@smtp-brevo.com',
          pass: 'env-pass-0123456789',
          from: { email: 'pod@rotta.invalid', name: 'Rotta' },
        },
      },
      {
        mailerFactory: (cfg) => ({
          async send(m) {
            if (smtpFails) throw new Error('SMTP_AUTH');
            sent.push({ cfg, m });
          },
        }),
      },
    );
    A = await seedCompany(h, 'alfa');
    master = await createUser(h, 'master@carbonstealth.test', { totp: true, platformAdmin: true });
    masterCookie = await login(h, master);
  });
  after(async () => {
    await h?.close();
    await geo?.close();
    await osrm?.close();
    await google?.close();
  });

  test('63: само платформеният админ; собственик на фирма и сесия за поддръжка → 403', async () => {
    const owner = await login(h, A.users.OWNER);
    assert.equal((await call(h, 'GET', '/api/v1/master/settings', { cookie: owner })).status, 403);
    const ok = await call(h, 'GET', '/api/v1/master/settings', { cookie: masterCookie });
    assert.equal(ok.status, 200, JSON.stringify(ok.json));

    // The master with a support grant inside a company is support, not master.
    const g = await call(h, 'POST', '/api/v1/support-grants', {
      cookie: owner,
      body: { granteeEmail: master.email, hours: 2, includePositions: false, includeFiles: false },
    });
    assert.equal(g.status, 201, JSON.stringify(g.json));
    const support = await login(h, master);
    const sw = await call(h, 'POST', '/api/v1/auth/company', {
      cookie: support,
      body: { companyId: A.id },
    });
    assert.equal(sw.status, 200, JSON.stringify(sw.json));
    const cookie = /rotta_session=([^;]+)/.exec(sw.headers.get('set-cookie') ?? '')?.[0] ?? support;
    assert.equal((await call(h, 'GET', '/api/v1/master/settings', { cookie })).status, 403);
  });

  test('63: SMTP — повторен вход, тайната шифрована и никъде в отговор, лог и одит; env е резерва', async () => {
    const before = await call(h, 'GET', '/api/v1/master/settings', { cookie: masterCookie });
    const smtp0 = (before.json.settings as Record<string, Record<string, unknown>>).smtp!;
    assert.equal(smtp0.source, 'env');
    assert.equal(smtp0.secretSet, true);

    const body = {
      host: 'smtp-relay.brevo.com',
      port: 2525,
      user: '9a1b2c001@smtp-brevo.com',
      secret: SMTP_KEY,
      fromEmail: 'pod@trasporti.invalid',
      fromName: 'Rotta',
    };
    const noAuth = await call(h, 'PUT', '/api/v1/master/settings/smtp', {
      cookie: masterCookie,
      body: { ...body, password: master.password, totpCode: '000000' },
    });
    assert.equal(noAuth.status, 401);
    assert.equal(noAuth.json.error, 'REAUTH_FAILED');
    assert.equal((await put('smtp', { ...body, port: 25 })).status, 400, 'само 2525, 587, 465');
    assert.equal((await put('smtp', { ...body, extra: 1 })).status, 400, 'непознато поле');

    const ok = await put('smtp', body);
    assert.equal(ok.status, 200, JSON.stringify(ok.json));
    const smtp = (ok.json.settings as Record<string, Record<string, unknown>>).smtp!;
    assert.equal(smtp.source, 'panel');
    assert.equal(smtp.secretSet, true);
    assert.equal((smtp.value as { user: string }).user, body.user);
    assert.ok(!JSON.stringify(ok.json).includes('SECRETSMTP'), 'без тайната в отговора');
    const row = await h.db.platformSetting.findUniqueOrThrow({ where: { key: 'smtp' } });
    assert.ok(row.secretEnc && !row.secretEnc.includes('SECRETSMTP'), 'шифрована в базата');
    assert.ok(!JSON.stringify(row.value).includes('SECRETSMTP'));
    const audits = await h.db.auditLog.findMany({ where: { action: 'master.settings' } });
    assert.ok(audits.length >= 1);
    assert.ok(
      !JSON.stringify(audits.map((a) => a.meta)).includes('SECRETSMTP'),
      'без тайната в одита',
    );
    assert.ok(!h.logs.join('\n').includes('SECRETSMTP'), 'без тайната в логовете');

    // A new sender without a new key keeps the key.
    const kept = await put('smtp', { ...body, secret: undefined, fromName: 'Rotta — Trasporti' });
    assert.equal(kept.status, 200, JSON.stringify(kept.json));
    const t = await call(h, 'POST', '/api/v1/master/settings/smtp/test', { cookie: masterCookie });
    assert.deepEqual(t.json, { ok: true, error: null });
    const last = sent.at(-1)!;
    assert.equal(last.cfg.pass, SMTP_KEY, 'старият ключ остава');
    assert.equal(last.cfg.port, 2525);
    assert.equal(last.cfg.from.name, 'Rotta — Trasporti');
    assert.equal(last.m.to, master.email, 'пробното писмо е до мастъра');

    smtpFails = true;
    const bad = await call(h, 'POST', '/api/v1/master/settings/smtp/test', {
      cookie: masterCookie,
    });
    assert.deepEqual(bad.json, { ok: false, error: 'SMTP_AUTH' });
    smtpFails = false;

    const del = await call(h, 'DELETE', '/api/v1/master/settings/smtp', {
      cookie: masterCookie,
      body: await reauth(master),
    });
    assert.equal(del.status, 200, JSON.stringify(del.json));
    assert.equal((del.json.settings as Record<string, { source: string }>).smtp!.source, 'env');
  });

  test('63: OpenCage и OSRM от панела работят веднага — и в пробата, и в задачите', async () => {
    const first = await put('opencage', {});
    assert.equal(first.status, 400);
    assert.equal(first.json.error, 'SECRET_REQUIRED');
    assert.equal((await put('opencage', { secret: GEO_KEY })).status, 200);
    const g = await call(h, 'POST', '/api/v1/master/settings/opencage/test', {
      cookie: masterCookie,
    });
    assert.deepEqual(g.json, { ok: true, error: null });
    assert.equal(geo.seen.at(-1)!.query.get('key'), GEO_KEY);
    assert.match(geo.seen.at(-1)!.query.get('q') ?? '', /Bologna/);

    assert.equal((await put('osrm', { url: 'ftp://osrm' })).status, 400);
    // Само вътрешен адрес (SPEC инв. 83): координатите не излизат към трета страна.
    for (const url of [
      'https://router.project-osrm.org',
      'http://8.8.8.8:5000',
      'http://osrm.example.com',
    ]) {
      const pub = await put('osrm', { url });
      assert.equal(pub.status, 400, url);
      assert.equal(pub.json.error, 'OSRM_NOT_INTERNAL', url);
    }
    assert.equal((await put('osrm', { url: osrm.url })).status, 200);
    const r = await call(h, 'POST', '/api/v1/master/settings/osrm/test', { cookie: masterCookie });
    assert.deepEqual(r.json, { ok: true, error: null });
    assert.match(osrm.seen.at(-1)!.path, /^\/route\/v1\/driving\//);

    // A new trip is geocoded with the panel's key, without a restart.
    const disp = await login(h, A.users.DISPATCHER);
    const before = geo.seen.length;
    const trip = await call(h, 'POST', '/api/v1/trips', {
      cookie: disp,
      body: {
        date: '2026-12-02',
        driverId: A.drivers[0]!.id,
        stops: [{ kind: 'DELIVERY', name: 'Magazzini', address: 'Via Emilia 10', city: 'Bologna' }],
      },
    });
    assert.equal(trip.status, 201, JSON.stringify(trip.json));
    assert.equal(await h.db.job.count({ where: { kind: 'GEOCODE_STOP', doneAt: null } }), 1);
    const { runPendingJobs } = await import('../../src/jobs/runner.js');
    await runPendingJobs({ db: h.db, config: h.config });
    assert.equal(geo.seen.length, before + 1);
    assert.equal(geo.seen.at(-1)!.query.get('key'), GEO_KEY);
  });

  test('63: Firebase — проверен service account, публичните данни, access token от Google', async () => {
    const { privateKey } = generateKeyPairSync('rsa', {
      modulusLength: 2048,
      privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
      publicKeyEncoding: { type: 'spki', format: 'pem' },
    });
    const sa = {
      type: 'service_account',
      project_id: 'rotta-test',
      private_key_id: 'k1',
      private_key: privateKey,
      client_email: 'push@rotta-test.iam.gserviceaccount.com',
    };
    const app = {
      appId: '1:123456789012:android:0123456789abcdef',
      apiKey: 'AIzaSyFakeFakeFakeFakeFakeFakeFakeFake12',
      projectId: 'rotta-test',
      senderId: '123456789012',
    };
    // Without Firebase the phone gets no push details: it never initialises Firebase (android/SPEC inv. 35).
    const dev = await activateDevice(h, await login(h, A.users.DISPATCHER), A.drivers[0]!.id);
    const me0 = await call(h, 'GET', '/api/driver/v1/tracking/me', { bearer: dev.accessToken });
    assert.equal(me0.json.push, null);

    const bad = await put('firebase', { ...app, secret: JSON.stringify({ type: 'user' }) });
    assert.equal(bad.json.error, 'BAD_SERVICE_ACCOUNT');
    const other = await put('firebase', { ...app, projectId: 'other', secret: JSON.stringify(sa) });
    assert.equal(other.status, 400, 'projectId = project_id');
    const ok = await put('firebase', { ...app, secret: JSON.stringify(sa) });
    assert.equal(ok.status, 200, JSON.stringify(ok.json));
    assert.ok(!JSON.stringify(ok.json).includes('PRIVATE KEY'));
    const me = await call(h, 'GET', '/api/driver/v1/tracking/me', { bearer: dev.accessToken });
    assert.deepEqual(me.json.push, app, 'публичните данни — без service account-а');
    assert.ok(!JSON.stringify(me.json).includes('PRIVATE KEY'));
    const t = await call(h, 'POST', '/api/v1/master/settings/firebase/test', {
      cookie: masterCookie,
    });
    assert.deepEqual(t.json, { ok: true, error: null });
    assert.match(
      google.seen.at(-1)!.body,
      /grant_type=urn%3Aietf%3Aparams%3Aoauth%3Agrant-type%3Ajwt-bearer/,
    );
    assert.ok(
      await h.db.auditLog.findFirst({ where: { action: 'master.settings.test' } }),
      'одит на пробата',
    );
  });
});
