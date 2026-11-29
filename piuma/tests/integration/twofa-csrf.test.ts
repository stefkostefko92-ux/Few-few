/**
 * Вторият фактор при вход минава през CSRF като всяка друга форма на панела.
 * Без токен: 403 и сесията остава без втори фактор, дори кодът да е верен. С токен: обичайният път.
 * Срещу жива PostgreSQL (DATABASE_URL), като останалите интеграционни тестове.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import type { AddressInfo } from 'node:net';

const hasDatabase = Boolean(process.env.DATABASE_URL);

process.env.NODE_ENV ??= 'test';
process.env.PUBLIC_BASE_URL ??= 'https://piuma.example.com';
process.env.REDIS_URL ??= 'redis://127.0.0.1:6379/15';
process.env.IG_APP_ID ??= '123456';
process.env.IG_APP_SECRET ??= 'app-secret';
process.env.IG_REDIRECT_URI ??= 'https://piuma.example.com/auth/instagram/callback';
process.env.TOKEN_ENC_KEY ??= 'a'.repeat(64);
process.env.DATABASE_URL ??= 'postgresql://postgres@127.0.0.1:5432/piuma_test';
process.env.LOG_LEVEL ??= 'silent';

const { prisma } = await import('../../src/db.js');
const { hashPassword } = await import('../../src/auth/password.js');
const { encryptSecret } = await import('../../src/crypto.js');
const { generateTotpSecret, totpCode } = await import('../../src/auth/totp.js');
const { MemoryNonceStore } = await import('../../src/agent/nonce-store.js');
const { createServer } = await import('../../src/server.js');

class Browser {
  private cookies = new Map<string, string>();
  constructor(private readonly base: string) {}

  private header(): string {
    return [...this.cookies.entries()].map(([k, v]) => `${k}=${v}`).join('; ');
  }

  private absorb(res: Response): void {
    for (const raw of res.headers.getSetCookie()) {
      const [pair] = raw.split(';');
      const [name, value] = (pair ?? '').split('=');
      if (name && value) this.cookies.set(name.trim(), value);
    }
  }

  async get(path: string): Promise<Response> {
    const res = await fetch(this.base + path, {
      headers: { cookie: this.header() },
      redirect: 'manual',
    });
    this.absorb(res);
    return res;
  }

  async form(path: string, fields: Record<string, string>): Promise<Response> {
    const res = await fetch(this.base + path, {
      method: 'POST',
      headers: { cookie: this.header(), 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams(fields),
      redirect: 'manual',
    });
    this.absorb(res);
    return res;
  }
}

/** Токенът от САМАТА форма за кода — не от формата за изход до нея. */
function twoFactorFormCsrf(html: string): string | null {
  const form = html.match(/<form[^>]*action="\/admin\/2fa"[\s\S]*?<\/form>/);
  return form?.[0].match(/name="_csrf" value="([^"]+)"/)?.[1] ?? null;
}

test(
  '2FA при вход: без CSRF токен — 403 и без втори фактор; с токен — влиза',
  { skip: !hasDatabase },
  async (t) => {
    const email = `twofa-csrf-${Date.now()}@example.com`;
    const password = 'PiumaDemo2026!';
    const secret = generateTotpSecret();
    const user = await prisma.user.create({
      data: {
        email,
        name: 'Двуфакторен',
        passwordHash: await hashPassword(password),
        role: 'OWNER',
        totpSecretEnc: encryptSecret(secret, process.env.TOKEN_ENC_KEY!),
        totpEnabledAt: new Date(),
      },
    });

    const app = createServer({ nonceStore: new MemoryNonceStore() });
    const server = app.listen(0);
    await new Promise<void>((resolve) => server.once('listening', resolve));
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    t.after(async () => {
      server.close();
      await prisma.session.deleteMany({ where: { userId: user.id } }).catch(() => undefined);
      await prisma.user.delete({ where: { id: user.id } }).catch(() => undefined);
      await prisma.$disconnect();
    });

    const browser = new Browser(base);
    const login = await browser.form('/admin/login', { email, password });
    assert.equal(login.status, 302);
    assert.equal(login.headers.get('location'), '/admin/2fa');

    const page = await browser.get('/admin/2fa');
    assert.equal(page.status, 200);
    const csrf = twoFactorFormCsrf(await page.text());
    assert.ok(csrf, 'формата за кода трябва да носи скрито поле _csrf');

    const now = Math.floor(Date.now() / 1000);
    // Верен код, но без токен → отказ; стъпката НЕ се изразходва и сесията остава без втори фактор.
    const without = await browser.form('/admin/2fa', { code: totpCode(secret, now) });
    assert.equal(without.status, 403);
    const stillPending = await browser.get('/admin');
    assert.equal(stillPending.status, 302);
    assert.equal(stillPending.headers.get('location'), '/admin/2fa');

    // Чужд токен → отказ.
    const forged = await browser.form('/admin/2fa', {
      code: totpCode(secret, now),
      _csrf: 'x'.repeat(32),
    });
    assert.equal(forged.status, 403);

    // С токена — същият код минава (не е бил изразходван от отказаните заявки).
    const ok = await browser.form('/admin/2fa', { code: totpCode(secret, now), _csrf: csrf });
    assert.equal(ok.status, 302, 'с верен токен и код — пренасочване');
    assert.equal(ok.headers.get('location'), '/admin');
    const inside = await browser.get('/admin');
    assert.equal(inside.status, 200);

    // Без сесия (изтекла, докато човек е на екрана за кода) — към входа, както преди, не 403.
    const stranger = await new Browser(base).form('/admin/2fa', { code: '000000' });
    assert.equal(stranger.status, 302);
    assert.equal(stranger.headers.get('location'), '/admin/login');
  },
);
