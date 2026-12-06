// Смоук на уеба за офиса в истински Chromium (SPEC инв. 47–50, 75): вход с парола и TOTP като човек, всяка
// страница на телефон и на десктоп, в светла и тъмна тема. Проверява грешки в конзолата и страницата, отговори 5xx,
// хоризонтален скрол и CLS (< 0,1); пише снимки и JSON отчет. Не е в `npm test`: иска пуснат сървър с уеба
// и акаунт OWNER в база за проба (никога продукционната).
//
//   E2E_BASE=http://127.0.0.1:4390 E2E_EMAIL=… E2E_PASSWORD=… [E2E_TOTP_SECRET=…] [E2E_OUT=.tmp/e2e] [E2E_TILES=yes] \
//     node tests/e2e/office-smoke.mjs
//
// Playwright не е зависимост на проекта: идва от средата (глобален модул през NODE_PATH, CI изображение).
// ESM не чете NODE_PATH, затова се зарежда през createRequire.
import { createHmac } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { join } from 'node:path';

const { chromium } = createRequire(import.meta.url)('playwright');

const BASE = process.env.E2E_BASE ?? 'http://127.0.0.1:4390';
const EMAIL = process.env.E2E_EMAIL;
const PASSWORD = process.env.E2E_PASSWORD;
const OUT = process.env.E2E_OUT ?? '.tmp/e2e';
if (!EMAIL || !PASSWORD) {
  process.stderr.write('E2E_EMAIL и E2E_PASSWORD са задължителни\n');
  process.exit(2);
}

const PAGES = [
  '/',
  '/piano',
  '/commesse',
  '/commesse/nuova',
  '/viaggi',
  '/viaggi/nuovo',
  '/autisti',
  '/mezzi',
  '/clienti',
  '/km',
  '/scadenze',
  '/manutenzione',
  '/tachigrafo',
  '/fatture',
  '/margini',
  '/subvettori',
  '/tariffe',
  '/pallet',
  '/mappa',
  '/messaggi',
  '/segnalazioni',
  '/presenze',
  '/carburante',
  '/impostazioni',
  '/abbonamento',
  '/integrazioni',
];
const VIEWPORTS = {
  desktop: { width: 1440, height: 900 },
  phone: { width: 390, height: 844 },
};
const THEMES = ['light', 'dark'];
const CLS_MAX = 0.1;

/** RFC 6238: 30 s, 6 цифри, SHA-1 — това, което прави приложението за удостоверяване. */
function totp(base32, at = Date.now()) {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  let bits = '';
  for (const c of base32.replace(/[\s=]/g, '').toUpperCase()) {
    const v = alphabet.indexOf(c);
    if (v < 0) throw new Error('невалиден base32');
    bits += v.toString(2).padStart(5, '0');
  }
  const key = Buffer.from(bits.match(/.{8}/g).map((b) => parseInt(b, 2)));
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(at / 30_000)));
  const h = createHmac('sha1', key).update(counter).digest();
  const o = h[h.length - 1] & 0xf;
  const n = ((h[o] & 0x7f) << 24) | (h[o + 1] << 16) | (h[o + 2] << 8) | h[o + 3];
  return String(n % 1_000_000).padStart(6, '0');
}

async function login(page) {
  await page.goto(`${BASE}/accedi`);
  await page.locator('input[type="email"]').fill(EMAIL);
  await page.locator('input[type="password"]').fill(PASSWORD);
  const answer = page.waitForResponse((r) => r.url().endsWith('/api/v1/auth/login'));
  await page.locator('input[type="password"]').press('Enter');
  const body = await (await answer).json();
  const uri = body.otpauthUri;
  const secret =
    process.env.E2E_TOTP_SECRET ?? (uri ? new URL(uri).searchParams.get('secret') : null);
  if (body.status !== 'OK') {
    if (!secret) throw new Error(`вход: ${body.status} без тайна за TOTP (E2E_TOTP_SECRET)`);
    const code = page.locator('input[autocomplete="one-time-code"]');
    await code.fill(totp(secret));
    const done = page.waitForResponse((r) => r.url().endsWith('/api/v1/auth/totp'));
    await code.press('Enter');
    const r = await done;
    if (!r.ok()) throw new Error(`TOTP: ${r.status()}`);
  }
  await page.waitForURL((u) => !u.pathname.startsWith('/accedi'), { timeout: 15_000 });
  return secret;
}

async function setTheme(page, theme) {
  const r = await page.request.patch(`${BASE}/api/v1/me`, {
    data: { theme },
    headers: { origin: BASE },
  });
  if (!r.ok()) throw new Error(`тема ${theme}: ${r.status()}`);
}

/**
 * Плочките на картата (`/tiles/`) се слагат отделно (`tiles/setup.sh`); без тях картата показва бележка, а
 * HEAD проверката ѝ дава 404 — това е среда без плочки, не грешка. Всяко друго 4xx/5xx е проблем.
 */
const TILES_OPTIONAL = process.env.E2E_TILES !== 'yes';

async function visit(page, path, problems, notes) {
  const errors = [];
  // „Failed to load resource“ в конзолата повтаря отговора по-долу — броят се там, с пътя.
  const onConsole = (m) =>
    m.type() === 'error' &&
    !m.text().startsWith('Failed to load resource') &&
    errors.push(`console: ${m.text()}`);
  const onError = (e) => errors.push(`page: ${e.message}`);
  const onResponse = (r) => {
    if (r.status() < 400) return;
    const at = new URL(r.url()).pathname;
    if (TILES_OPTIONAL && r.status() === 404 && at.startsWith('/tiles/'))
      notes.add(`без плочки: ${at}`);
    else errors.push(`${r.status()} ${at}`);
  };
  page.on('console', onConsole);
  page.on('pageerror', onError);
  page.on('response', onResponse);
  await page.goto(`${BASE}${path}`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(800);
  const m = await page.evaluate(() => ({
    cls: window.__cls ?? 0,
    overflow: document.scrollingElement.scrollWidth - window.innerWidth,
    h1: document.querySelectorAll('h1').length,
  }));
  page.off('console', onConsole);
  page.off('pageerror', onError);
  page.off('response', onResponse);
  if (m.cls >= CLS_MAX) errors.push(`CLS ${m.cls.toFixed(3)}`);
  if (m.overflow > 1) errors.push(`хоризонтален скрол ${m.overflow}px`);
  if (m.h1 !== 1) errors.push(`h1 × ${m.h1}`);
  if (errors.length) problems.push({ path, errors });
  return m;
}

async function main() {
  await mkdir(OUT, { recursive: true });
  const browser = await chromium.launch();
  const report = [];
  const problems = [];
  const notes = new Set();
  try {
    let secret = null;
    for (const theme of THEMES) {
      for (const [vp, size] of Object.entries(VIEWPORTS)) {
        const context = await browser.newContext({ viewport: size, locale: 'it-IT' });
        const page = await context.newPage();
        // Една сесия на контекст; следващите входове ползват вече потвърдената тайна.
        await page.addInitScript(() => {
          window.__cls = 0;
          new PerformanceObserver((list) => {
            for (const e of list.getEntries()) if (!e.hadRecentInput) window.__cls += e.value;
          }).observe({ type: 'layout-shift', buffered: true });
        });
        const got = await login(page);
        secret ??= got;
        if (secret) process.env.E2E_TOTP_SECRET = secret;
        await setTheme(page, theme);
        for (const path of PAGES) {
          const own = [];
          const m = await visit(page, path, own, notes);
          const name = `${theme}-${vp}${path === '/' ? '-home' : path.replaceAll('/', '-')}.png`;
          await page.screenshot({ path: join(OUT, name), fullPage: false });
          report.push({ theme, viewport: vp, path, ...m, errors: own.flatMap((p) => p.errors) });
          for (const p of own) problems.push({ theme, viewport: vp, ...p });
        }
        await context.close();
        // Следващият вход иска нов 30-секунден прозорец за TOTP (повтор на кода се отказва).
        await new Promise((ok) => setTimeout(ok, 31_000 - (Date.now() % 30_000)));
      }
    }
  } finally {
    await browser.close();
  }
  await writeFile(join(OUT, 'report.json'), JSON.stringify(report, null, 2));
  const worst = report.reduce((a, r) => (r.cls > a.cls ? r : a), { cls: 0 });
  process.stdout.write(
    `${report.length} изгледа · проблеми: ${problems.length} · най-висок CLS ${worst.cls.toFixed(3)} (${worst.path ?? '—'})\n`,
  );
  for (const n of notes) process.stdout.write(`  бележка: ${n}\n`);
  for (const p of problems)
    process.stdout.write(`  ${p.theme}/${p.viewport} ${p.path}: ${p.errors.join(' | ')}\n`);
  process.exit(problems.length ? 1 : 0);
}

main().catch((e) => {
  process.stderr.write(`${e instanceof Error ? e.message : String(e)}\n`);
  process.exit(1);
});
