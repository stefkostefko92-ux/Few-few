import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, test } from 'node:test';
import { EICAR } from '../file-fixtures.js';
import { pngHeader } from '../ingest-fixtures.js';
import { renderEmail } from '../../src/services/email/templates.js';
import { db, makeUser, resetDb, signIn, startApp, type Client, type Harness } from './helpers.js';
import { seedWorld, type World } from './world.js';
import { platformRig, resetPlatform, type PlatformRig } from './platform-world.js';

/**
 * Марката от мастър панела — docs/specs/platform-settings.md (AC-PS-10, 11): име, акцент
 * (`/brand.css` само с custom properties и ETag), лого (растер по магически байтове, антивирус,
 * тавани; SVG никога), `/api/v1/meta`, името в писмата.
 */

let h: Harness;
let rig: PlatformRig;
let w: World;
let master: Client;

before(async () => {
  rig = platformRig();
  h = await startApp({ platform: rig.deps });
});
after(async () => {
  await h.close();
  await db.$disconnect();
});
beforeEach(async () => {
  await resetDb();
  await resetPlatform();
  await rig.provider.refresh();
  rig.scanner.mode = 'auto';
  w = await seedWorld(h);
  master = await signIn(
    h,
    await makeUser({ tenantId: w.tenantA.id, role: 'PLATFORM_ADMIN', name: 'Master' }),
  );
});

const LOGO = '/api/v1/platform/brand/logo';
type Meta = { productName: string; logo: string | null };
const png = (wpx: number, hpx: number, pad = 64) =>
  Buffer.concat([pngHeader(wpx, hpx), Buffer.alloc(pad, 1)]);

describe('AC-PS-10 · име и акцент', () => {
  test('/brand.css — само custom properties, ETag, 304; /api/v1/meta носи името', async () => {
    const res = await master.req('PUT', '/api/v1/platform/settings/brand', {
      productName: 'Assistenza Quadri',
      accent: '#0b5cad',
    });
    assert.equal(res.status, 200, JSON.stringify(res.body));
    const css = await fetch(`${h.base}/brand.css`);
    assert.equal(css.status, 200);
    assert.match(css.headers.get('content-type') ?? '', /text\/css/);
    const text = await css.text();
    assert.match(text, /--brand-accent:\s*#0b5cad/);
    assert.match(text, /--brand-on-accent:\s*#ffffff/);
    assert.doesNotMatch(text, /url\(|@import|expression|<\/?style/i, 'само стойности на цветове');
    const etag = css.headers.get('etag');
    assert.ok(etag);
    const again = await fetch(`${h.base}/brand.css`, { headers: { 'if-none-match': etag } });
    assert.equal(again.status, 304);
    const meta = (await fetch(`${h.base}/api/v1/meta`).then((r) => r.json())) as Meta;
    assert.equal(meta.productName, 'Assistenza Quadri');
    assert.equal(meta.logo, null);
  });

  test('бледият акцент се отказва (≥ 3:1 върху бяло)', async () => {
    const res = await master.req('PUT', '/api/v1/platform/settings/brand', { accent: '#ffd34d' });
    assert.deepEqual([res.status, res.body.code], [422, 'accent_low_contrast']);
  });

  test('писмата носят името на продукта, не твърдото „ChatChat“', () => {
    const mail = renderEmail(
      'it',
      { kind: 'CASE_URGENT', caseNumber: 'CASE-2026-000001', link: 'https://x' },
      { productName: 'Assistenza Quadri' },
    );
    assert.match(mail.subject, /^Assistenza Quadri: /);
    assert.doesNotMatch(mail.subject + mail.text, /ChatChat/);
  });
});

describe('AC-PS-11 · логото', () => {
  test('PNG по магическите байтове → записано, отдава се със своя тип; DELETE го маха', async () => {
    const res = await master.upload(LOGO, png(256, 128), 'image/png');
    assert.equal(res.status, 200, JSON.stringify(res.body));
    const got = await fetch(`${h.base}/brand/logo`);
    assert.equal(got.status, 200);
    assert.equal(got.headers.get('content-type'), 'image/png');
    assert.equal(got.headers.get('x-content-type-options'), 'nosniff');
    const meta = (await fetch(`${h.base}/api/v1/meta`).then((r) => r.json())) as Meta;
    assert.match(meta.logo ?? '', /^\/brand\/logo\?v=\d+$/);
    const audit = await db.auditEvent.findFirstOrThrow({
      where: { action: 'platform.brand.logo' },
    });
    assert.equal((audit.detail as { action: string }).action, 'set');
    assert.equal((await master.del(LOGO)).status, 200);
    assert.equal((await fetch(`${h.base}/brand/logo`)).status, 404);
  });

  test('SVG и HTML — никога (415), каквото и да казва заглавката', async () => {
    const svg = Buffer.from(
      '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>',
    );
    assert.equal((await master.upload(LOGO, svg, 'image/png')).status, 415);
    const html = Buffer.from('<!doctype html><title>x</title>');
    assert.equal((await master.upload(LOGO, html, 'image/png')).status, 415);
  });

  test('над 256 KB → 413; над 1024 px → 422 logo_too_large', async () => {
    assert.equal((await master.upload(LOGO, png(200, 200, 257 * 1024), 'image/png')).status, 413);
    const big = await master.upload(LOGO, png(2048, 512), 'image/png');
    assert.deepEqual([big.status, big.body.code], [422, 'logo_too_large']);
  });

  test('антивирус: без него → 503; заразено → 422 и нищо не се записва', async () => {
    rig.scanner.mode = 'failed';
    const down = await master.upload(LOGO, png(64, 64), 'image/png');
    assert.deepEqual([down.status, down.body.code], [503, 'av_unavailable']);
    rig.scanner.mode = 'auto';
    const infected = await master.upload(
      LOGO,
      Buffer.concat([pngHeader(64, 64), Buffer.from(EICAR)]),
      'image/png',
    );
    assert.deepEqual([infected.status, infected.body.code], [422, 'infected']);
    assert.equal((await fetch(`${h.base}/brand/logo`)).status, 404);
  });

  test('администраторът на клиент не качва лого (403)', async () => {
    assert.equal((await w.tenantAdmin.upload(LOGO, png(64, 64), 'image/png')).status, 403);
  });
});
