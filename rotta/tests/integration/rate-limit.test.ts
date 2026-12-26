import { test, before, after, describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  enabled,
  startHarness,
  seedCompany,
  login,
  call,
  activateDevice,
  type Harness,
  type SeedCompany,
} from './harness.js';

const skip = !enabled && 'нужен е TEST_DATABASE_URL към база *_test';

/**
 * Налучкване на пароли и кодове (SPEC инв. 46): таванът е по IP за 15 минути, отделен за refresh-а;
 * подправен X-Forwarded-For не дава нов бюджет, когато сървърът не стои зад доверен прокси.
 */
describe('ограничения на заявките: вход, кодове, refresh', { skip }, () => {
  let h: Harness;
  let A: SeedCompany;
  const LIMIT = 4;

  before(async () => {
    h = await startHarness({ authRateLimit: LIMIT, refreshRateLimit: 50 });
    A = await seedCompany(h, 'delta');
  });
  after(async () => {
    await h?.close();
  });

  test('46: офисът — след тавана 429 RATE_LIMITED; X-Forwarded-For не помага; /totp е в същия бюджет', async () => {
    const bad = { email: A.users.OWNER.email, password: 'wrong-password-123' };
    for (let i = 0; i < LIMIT; i++) {
      const r = await call(h, 'POST', '/api/v1/auth/login', { body: bad });
      assert.equal(r.status, 401, `опит ${i + 1}`);
    }
    const blocked = await call(h, 'POST', '/api/v1/auth/login', { body: bad });
    assert.equal(blocked.status, 429);
    assert.equal(blocked.json.error, 'RATE_LIMITED');
    assert.ok(blocked.headers.get('ratelimit-policy'), 'стандартната заглавка казва тавана');
    // harness.call не праща свои заглавки (файлът е над 300 реда) — подправената заявка е с fetch.
    const spoofed = await fetch(`${h.base}/api/v1/auth/login`, {
      method: 'POST',
      headers: {
        origin: h.config.appOrigin,
        'content-type': 'application/json',
        'x-forwarded-for': '203.0.113.9',
      },
      body: JSON.stringify(bad),
    });
    assert.equal(spoofed.status, 429, 'без trust proxy заглавката не сменя ключа');
    const totp = await call(h, 'POST', '/api/v1/auth/totp', {
      body: { challenge: 'x'.repeat(40), code: '000000' },
    });
    assert.equal(totp.status, 429, 'кодът от приложението не е отделен бюджет');
    // Правилната парола също чака: таванът е преди проверката, иначе отговорът издава познатата парола.
    const right = await call(h, 'POST', '/api/v1/auth/login', {
      body: { email: A.users.OWNER.email, password: A.users.OWNER.password },
    });
    assert.equal(right.status, 429);
  });

  test('46: телефонът — активиране и вход са в бюджета; refresh-ът е отделен и продължава', async () => {
    const fresh = await startHarness({ authRateLimit: LIMIT, refreshRateLimit: 50 });
    try {
      const B = await seedCompany(fresh, 'epsilon');
      const disp = await login(fresh, B.users.DISPATCHER);
      const tokens = await activateDevice(fresh, disp, B.drivers[0]!.id);
      // Логинът на диспечера и активирането вече са изхарчили 2 от бюджета на същия IP.
      let last = 0;
      for (let i = 0; i < LIMIT; i++) {
        const r = await call(fresh, 'POST', '/api/driver/v1/activate', {
          body: { code: 'ZZZZ-ZZZZ', label: 'X' },
          origin: null,
        });
        last = r.status;
      }
      assert.equal(last, 429, 'налучкването на кодове за активиране спира');
      const login429 = await call(fresh, 'POST', '/api/driver/v1/login', {
        body: { email: 'nobody@example.test', password: 'whatever-123', label: 'X' },
        origin: null,
      });
      assert.equal(login429.status, 429);
      const refresh = await call(fresh, 'POST', '/api/driver/v1/token/refresh', {
        body: { refreshToken: tokens.refreshToken },
        origin: null,
      });
      assert.equal(refresh.status, 200, 'шофьорите на общ IP (CGNAT) не губят сесията си');
    } finally {
      await fresh.close();
    }
  });
});
