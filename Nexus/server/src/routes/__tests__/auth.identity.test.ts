// Изолирана in-memory база — средата се задава в _testEnv, внесен ПРЪВ (ESM вдига import-ите).
import './_testEnv';

import test from 'node:test';
import assert from 'node:assert';
import express, { Router } from 'express';
import request from 'supertest';
import bcrypt from 'bcryptjs';
import authRouter, { identityPasswordError } from '../auth';
import accountRouter from '../account';
import { registerUsers } from '../admin/users';
import { authRequired, signToken } from '../../middleware/auth';
import { adminRequired } from '../../middleware/admin';
import { eraseUser } from '../../lib/erasure';
import { makeAuthLimiter } from '../../lib/authLimits';
import { getDb } from '../../db';

/**
 * Спец: Nexus/docs/spec-auth-identity-2026-11.md (A — имейл без регистър, B — парола без
 * самоличност, C — изход на сървъра). Намерено при сляпа оценка (29.11.2026), планът прегледан
 * от Разбивача преди кода. Всеки тест носи номера на критерия си.
 */

function buildApp() {
  const app = express();
  app.use(express.json());
  app.use('/api/auth', authRouter);
  app.use('/api/account', accountRouter);
  const admin = Router();
  admin.use(authRequired, adminRequired);
  registerUsers(admin);
  app.use('/api/admin', admin);
  return app;
}
const app = buildApp();

let seq = 0;
/** Уникално, кратко (≤ 20 знака) потребителско име — изолация между тестовете. */
const uname = (p: string) => `${p}${Date.now() % 100000}${seq++}`.slice(0, 20);
const PW = 'Lantern-Quarry-77';

function register(over: Record<string, unknown> = {}) {
  const username = uname('u');
  return request(app).post('/api/auth/register').send({
    username, email: `${username}@example.com`, password: PW, dateOfBirth: '1990-01-01', country: 'BG', ...over,
  });
}
const login = (username: string, password = PW) => request(app).post('/api/auth/login').send({ username, password });

/** Ред „отпреди поправката“ — имейлът е записан буквално, със смесен регистър. */
function legacyUser(email: string, password = PW): { id: number; username: string } {
  const username = uname('legacy');
  const now = Date.now();
  const info = getDb()
    .prepare('INSERT INTO users (username, email, password_hash, created_at, last_seen_at) VALUES (?, ?, ?, ?, ?)')
    .run(username, email, bcrypt.hashSync(password, 4), now, now);
  return { id: Number(info.lastInsertRowid), username };
}

function adminToken(): string {
  const username = uname('adm');
  const now = Date.now();
  const info = getDb()
    .prepare('INSERT INTO users (username, email, password_hash, created_at, last_seen_at, is_admin) VALUES (?, ?, ?, ?, ?, 1)')
    .run(username, `${username}@example.com`, bcrypt.hashSync(PW, 4), now, now);
  return signToken({ uid: Number(info.lastInsertRowid), username }, 0);
}

/* ---------------- A. Имейлът е без регистър и без интервали ---------------- */

test('A1: /register пази имейла в малки букви и без интервали', async () => {
  const username = uname('a1');
  const r = await register({ username, email: `  ${username.toUpperCase()}.Petrov@Example.COM ` });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  assert.equal(r.body.user.email, `${username}.petrov@example.com`);
  const row = getDb().prepare('SELECT email FROM users WHERE username = ?').get(username) as { email: string };
  assert.equal(row.email, `${username}.petrov@example.com`);
});

test('A2: същият имейл в друг регистър → 409', async () => {
  const first = await register();
  assert.equal(first.status, 201);
  const again = await register({ email: String(first.body.user.email).toUpperCase() });
  assert.equal(again.status, 409);
});

test('A3: стар ред със смесен регистър блокира регистрация в малки букви → 409', async () => {
  const email = `Old.${uname('a3')}@Example.com`;
  legacyUser(email);
  const r = await register({ email: email.toLowerCase() });
  assert.equal(r.status, 409);
});

test('A4: вход с имейла в друг регистър и с интервали — нов и стар ред', async () => {
  const fresh = await register();
  assert.equal((await login(`  ${String(fresh.body.user.email).toUpperCase()} `)).status, 200);
  const email = `Mixed.${uname('a4')}@Example.com`;
  legacyUser(email);
  assert.equal((await login(email.toLowerCase())).status, 200);
  assert.equal((await login(email)).status, 200);
});

test('A7: стари дубли по регистър — точното съвпадение печели, иначе най-старият; чужда парола → 401', async () => {
  // Букви след първата — иначе „смесеният“ регистър съвпада с ГЛАВНИТЕ (цифрите нямат регистър).
  const base = `dupe${uname('x')}`.slice(0, 20);
  const a = legacyUser(`${base.toUpperCase()}@x.com`, 'Alpha-Password-1');
  const b = legacyUser(`${base}@x.com`, 'Bravo-Password-2');
  const asA = await login(`${base.toUpperCase()}@x.com`, 'Alpha-Password-1');
  assert.equal(asA.status, 200);
  assert.equal(asA.body.user.id, a.id);
  const asB = await login(`${base}@x.com`, 'Bravo-Password-2');
  assert.equal(asB.status, 200);
  assert.equal(asB.body.user.id, b.id);
  // Трети регистър — няма точно съвпадение → най-старият (А); паролата на Б не отваря А.
  const mixed = `${base.charAt(0).toUpperCase()}${base.slice(1)}@x.com`;
  assert.equal((await login(mixed, 'Bravo-Password-2')).status, 401);
  assert.equal((await login(mixed, 'Alpha-Password-1')).body.user.id, a.id);
});

test('A8: /forgot избира същия ред като /login и не зависи от регистъра', async () => {
  const fresh = await register();
  const r = await request(app).post('/api/auth/forgot').send({ identifier: String(fresh.body.user.email).toUpperCase() });
  assert.equal(r.status, 200);
  assert.ok(r.body.devToken, 'в dev без SMTP се връща devToken');
  const row = getDb().prepare('SELECT user_id FROM password_resets WHERE token = ?').get(r.body.devToken) as { user_id: number };
  assert.equal(row.user_id, fresh.body.user.id);
});

test('A9: имейл извън ASCII → 400 (и знакът Келвин, който toLowerCase прави на „k“)', async () => {
  assert.equal((await register({ email: 'Ívan@example.com' })).status, 400);
  assert.equal((await register({ email: 'Kate@example.com' })).status, 400);
  const token = adminToken();
  const username = uname('a9');
  const r = await request(app).post('/api/admin/users').set('Authorization', `Bearer ${token}`)
    .send({ username, email: 'Kate@example.com', password: PW, dateOfBirth: '1990-01-01', country: 'BG' });
  assert.equal(r.status, 400);
});

test('A10: паролата не се подрязва и не се сваля към малки букви', async () => {
  const username = uname('a10');
  const r = await register({ username, password: ` ${PW}` });
  assert.equal(r.status, 201);
  assert.equal((await login(username, PW)).status, 401);
  assert.equal((await login(username, ` ${PW}`.toUpperCase())).status, 401);
  assert.equal((await login(username, ` ${PW}`)).status, 200);
});

test('A6: админ създаване — дубликат по имейл без регистър → 409', async () => {
  const email = `Adm.${uname('a6')}@Example.com`;
  legacyUser(email);
  const r = await request(app).post('/api/admin/users').set('Authorization', `Bearer ${adminToken()}`)
    .send({ username: uname('a6n'), email: email.toLowerCase(), password: PW, dateOfBirth: '1990-01-01', country: 'BG' });
  assert.equal(r.status, 409);
});

test('A11: търсенето по имейл ползва индекса lower(email)', () => {
  const plan = getDb().prepare('EXPLAIN QUERY PLAN SELECT id FROM users WHERE lower(email) = lower(?)').all('x@y.z') as { detail: string }[];
  assert.ok(plan.some((p) => /idx_users_email_lower/.test(p.detail)), JSON.stringify(plan));
});

/* ---------------- B. Паролата не съдържа името или имейла ---------------- */

test('B (правило): без регистър; локална част под 3 знака не се проверява', () => {
  assert.ok(identityPasswordError('xxIVANxx-77', 'ivan', 'other@example.com'));
  assert.ok(identityPasswordError('Secret-petrov-9', 'zed', 'Petrov@example.com'));
  assert.equal(identityPasswordError('ab-Lantern-77', 'zed', 'ab@example.com'), null);
  assert.equal(identityPasswordError(PW, 'zed', 'zed@example.com'), null);
});

test('B1: /register отказва парола с името или с локалната част на имейла', async () => {
  const username = uname('b1');
  assert.equal((await register({ username, password: `X-${username.toUpperCase()}-1` })).status, 400);
  assert.equal((await register({ email: 'quarry.master@example.com', password: 'My-Quarry.Master-1' })).status, 400);
  // Локална част под 3 знака („ab“) не се проверява — иначе почти всяка парола би паднала.
  assert.equal((await register({ email: `ab@${uname('d')}.example.com`, password: 'ab-Lantern-77' })).status, 201);
});

test('B2: смяна на парола с името → 400, старата паролата остава', async () => {
  const username = uname('b2');
  const r = await register({ username });
  const res = await request(app).post('/api/account/password').set('Authorization', `Bearer ${r.body.token}`)
    .send({ current: PW, next: `New-${username}-Pass` });
  assert.equal(res.status, 400);
  assert.equal((await login(username)).status, 200);
});

test('B3: /reset — парола с името → 400 и токенът НЕ е изразходван; честа парола → 400', async () => {
  const username = uname('b3');
  await register({ username });
  const f = await request(app).post('/api/auth/forgot').send({ identifier: username });
  const token = f.body.devToken as string;
  assert.equal((await request(app).post('/api/auth/reset').send({ token, newPassword: `Z-${username}-9` })).status, 400);
  assert.equal((await request(app).post('/api/auth/reset').send({ token, newPassword: 'password123' })).status, 400);
  assert.equal((await request(app).post('/api/auth/reset').send({ token, newPassword: 'Granite-Harbor-42' })).status, 200);
  assert.equal((await login(username, 'Granite-Harbor-42')).status, 200);
});

test('B4: админ създаване — парола с името → 400', async () => {
  const username = uname('b4');
  const r = await request(app).post('/api/admin/users').set('Authorization', `Bearer ${adminToken()}`)
    .send({ username, email: `${username}@example.com`, password: `Q-${username}-1`, dateOfBirth: '1990-01-01', country: 'BG' });
  assert.equal(r.status, 400);
});

test('B5: изтриването на акаунт трие токените за нулиране; токен на изтрит потребител → 400, не 500', async () => {
  const username = uname('b5');
  const r = await register({ username });
  const f = await request(app).post('/api/auth/forgot').send({ identifier: username });
  const token = f.body.devToken as string;
  eraseUser(getDb(), r.body.user.id);
  const left = getDb().prepare('SELECT COUNT(*) AS c FROM password_resets WHERE user_id = ?').get(r.body.user.id) as { c: number };
  assert.equal(left.c, 0);
  // Ред, оставен от изтриване ОТПРЕДИ поправката — пак 400, никога 500.
  getDb().prepare('INSERT INTO password_resets (token, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)')
    .run('ab'.repeat(24), 987654, Date.now() + 60_000, Date.now());
  assert.equal((await request(app).post('/api/auth/reset').send({ token, newPassword: 'Granite-Harbor-42' })).status, 400);
  assert.equal((await request(app).post('/api/auth/reset').send({ token: 'ab'.repeat(24), newPassword: 'Granite-Harbor-42' })).status, 400);
});

/* ---------------- C. Изход на сървъра ---------------- */

test('C1: изход → 200, после същият токен → 401', async () => {
  const r = await register();
  const out = await request(app).post('/api/auth/logout').set('Authorization', `Bearer ${r.body.token}`);
  assert.equal(out.status, 200);
  assert.deepEqual(out.body, { ok: true });
  assert.equal((await request(app).get('/api/account/me').set('Authorization', `Bearer ${r.body.token}`)).status, 401);
});

test('C2: изход без токен → 401', async () => {
  assert.equal((await request(app).post('/api/auth/logout')).status, 401);
});

test('C3: изходът затваря всички устройства и се записва без имейл', async () => {
  const username = uname('c3');
  await register({ username });
  const phone = (await login(username)).body.token as string;
  const laptop = (await login(username)).body.token as string;
  assert.equal((await request(app).get('/api/account/me').set('Authorization', `Bearer ${laptop}`)).status, 200);
  assert.equal((await request(app).post('/api/auth/logout').set('Authorization', `Bearer ${phone}`)).status, 200);
  assert.equal((await request(app).get('/api/account/me').set('Authorization', `Bearer ${laptop}`)).status, 401);
  assert.equal((await login(username)).status, 200, 'след изхода входът пак работи');
  const rows = getDb().prepare("SELECT message, meta_json AS meta FROM event_log WHERE action = 'logout'").all() as { message: string; meta: string | null }[];
  assert.ok(rows.length >= 1, 'изходът е в event_log');
  assert.ok(rows.every((x) => !/@/.test(`${x.message} ${x.meta ?? ''}`)), 'без имейл в event_log');
});

test('C6: изходът не харчи квотата на входа (authLimiter), входът остава лимитиран', async () => {
  const username = uname('c6');
  const tokens = [] as string[];
  await register({ username });
  for (let i = 0; i < 3; i++) tokens.push((await login(username)).body.token as string);
  // Същият лимитер като в server.ts, с таван 1 на минута — нова инстанция, собствен брояч.
  const limited = express();
  limited.use(express.json());
  limited.use('/api/auth', makeAuthLimiter(() => 1));
  limited.use('/api/auth', authRouter);
  for (const tok of tokens) {
    assert.equal((await request(limited).post('/api/auth/logout').set('Authorization', `Bearer ${tok}`)).status !== 429, true, 'изходът не е лимитиран');
  }
  assert.equal((await request(limited).post('/api/auth/login').send({ username, password: PW })).status, 200, 'квотата е цяла след три изхода');
  assert.equal((await request(limited).post('/api/auth/login').send({ username, password: PW })).status, 429, 'входът пак се лимитира');
});
