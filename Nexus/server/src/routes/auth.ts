import { Router } from 'express';
import bcrypt from 'bcryptjs';
import crypto from 'crypto';
import { z } from 'zod';
import { getDb } from '../db';
import { signToken, authRequired } from '../middleware/auth';
import { logFromRequest } from '../lib/logger';
import { clientIp, clientHwid, isBanEvasion } from '../lib/bans';
import { sendPasswordResetEmail, emailConfigured } from '../lib/email';
import { withMonitoring } from '../lib/observability';

const router = Router();

/**
 * PII minimisation for event_log (GDPR Art. 5(1)(c)). Lets us correlate
 * repeat unknown-identifier attempts for forensics without dumping raw
 * usernames or emails into a log that's exported with a DB backup.
 */
function hashIdentifier(s: string): string {
  return crypto.createHash('sha256').update(s.trim().toLowerCase()).digest('hex').slice(0, 12);
}

// Ensure the password-reset bookkeeping table exists. Idempotent — runs
// on every server boot via the route registration.
const db = getDb();
db.exec(`
  CREATE TABLE IF NOT EXISTS password_resets (
    token       TEXT PRIMARY KEY,
    user_id     INTEGER NOT NULL,
    expires_at  INTEGER NOT NULL,
    used_at     INTEGER NOT NULL DEFAULT 0,
    created_at  INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_password_resets_user ON password_resets(user_id);
  -- Търсенето по имейл е без регистър (lower(email) = lower(?)). НЕуникален: старите редове може да
  -- имат дубли по регистър и уникален индекс би спрял старта. Спец: docs/spec-auth-identity-2026-11.md.
  CREATE INDEX IF NOT EXISTS idx_users_email_lower ON users(lower(email));
`);

// Audit #14: 6-char minimum was below OWASP guidance. Push to 8 chars
// and reject the 50 most common breached passwords. The username / email
// local-part check needs the account, so it lives in identityPasswordError().
const COMMON_PASSWORDS = new Set([
  'password','12345678','qwerty12','iloveyou','welcome1','admin123','password1',
  'letmein1','dragon12','football','baseball','password!','qwertyui','asdfghjk',
  'zxcvbnm1','monkey12','master12','sunshine','princess','qwerty123','password123',
  'iloveyou1','welcome123','12345abc','abcd1234','1q2w3e4r','passw0rd','p@ssword',
  'qazwsxedc','starwars','superman','batman123','spider123','hello1234','trustno1',
]);
// Shared so other routes that mint or rotate passwords (admin user
// create, account change-password) enforce the same floor.
export const passwordRule = z.string().min(8).max(100)
  .refine((p) => !COMMON_PASSWORDS.has(p.toLowerCase()), 'Password is too common');
export const PASSWORD_BCRYPT_ROUNDS = 12;

/**
 * Паролата не съдържа потребителското име или локалната част на имейла (без регистър). Локална част
 * под 3 знака не се проверява — иначе почти всяка парола би паднала. Ползва се навсякъде, където се
 * задава парола: /register, /reset, смяна на парола, админ създаване. null = разрешено.
 */
export function identityPasswordError(password: string, username: string, email: string): string | null {
  const pw = password.toLowerCase();
  const local = String(email).split('@')[0] ?? '';
  for (const part of [username, local]) {
    const p = String(part).toLowerCase();
    if (p.length >= 3 && pw.includes(p)) return 'Password must not contain your username or email';
  }
  return null;
}

/**
 * Имейл: trim → само ASCII → формат → малки букви. Само ASCII, защото lower() на SQLite сваля само
 * ASCII, а toLowerCase() на JS и Unicode (знакът Келвин U+212A става „k“) — така двете функции дават
 * едно и също за всеки нов ред. Споделен с админ създаването.
 */
export const emailField = z.string().trim().max(200)
  .regex(/^[\x21-\x7e]+$/, 'Email must use ASCII characters only')
  .email()
  .transform((e) => e.toLowerCase());

type IdentityColumns = 'id' | 'username' | 'email' | 'password_hash' | 'is_admin' | 'token_version' | 'banned' | 'banned_reason' | 'banned_until';
/**
 * Потребител по име ИЛИ имейл — една заявка, еднозначен ред. Имейлът се сравнява без регистър; при
 * стари дубли по регистър печели точното съвпадение (спрямо входа само с trim), после най-старият id.
 * /login и /forgot ползват ЕДНА функция, за да изберат един и същ ред.
 */
function findUserByIdentifier<T>(identifier: string, columns: IdentityColumns[]): T | undefined {
  const ident = identifier.trim();
  return getDb()
    .prepare(`SELECT ${columns.join(', ')} FROM users
               WHERE username = ? OR lower(email) = lower(?)
               ORDER BY (username = ?) DESC, (email = ?) DESC, id ASC LIMIT 1`)
    .get(ident, ident, ident, ident) as T | undefined;
}

// GDPR Art. 8 — digital consent age varies per member state. Bulgaria and
// Italy set the floor at 14 (ЗЗЛД 25е / Codice Privacy 2-quinquies); France
// 15; Germany / most other EU 16; non-EU 13 as a global floor.
const AGE_OF_DIGITAL_CONSENT: Record<string, number> = {
  BG: 14, IT: 14, FR: 15,
  DE: 16, AT: 16, IE: 16, HU: 16, NL: 16, LU: 16, LT: 16, RO: 16, SK: 16, HR: 16,
  default: 16,
};

/** Общ age gate (регистрация + акаунти, създадени от админ). null = разрешено. */
export function ageGateError(dateOfBirth: string, country: string): { status: number; error: string } | null {
  const minAge = AGE_OF_DIGITAL_CONSENT[country] ?? AGE_OF_DIGITAL_CONSENT.default;
  const age = ageFromDob(dateOfBirth);
  if (!Number.isFinite(age) || age < 0 || age > 130) return { status: 400, error: 'Invalid date of birth' };
  if (age < minAge) return { status: 403, error: `Registration requires age ${minAge}+ in ${country}.` };
  return null;
}

function ageFromDob(dob: string, now = new Date()): number {
  const d = new Date(dob);
  let age = now.getFullYear() - d.getFullYear();
  const m = now.getMonth() - d.getMonth();
  if (m < 0 || (m === 0 && now.getDate() < d.getDate())) age--;
  return age;
}

const registerSchema = z.object({
  username: z.string().min(3).max(20).regex(/^[a-zA-Z0-9_]+$/, 'Use letters, numbers, underscores only'),
  email: emailField,
  password: passwordRule,
  // ISO date (YYYY-MM-DD) — never displayed back. Used once at register
  // time for the age gate and stored hashed-less so the user can later
  // amend it via a support request (no self-service field).
  dateOfBirth: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Date of birth required'),
  country: z.string().length(2).regex(/^[A-Z]{2}$/),
}).superRefine((v, ctx) => {
  const err = identityPasswordError(v.password, v.username, v.email);
  if (err) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['password'], message: err });
});

router.post('/register', withMonitoring(async (req, res) => {
  const parse = registerSchema.safeParse(req.body);
  if (!parse.success) {
    res.status(400).json({ error: parse.error.flatten() });
    return;
  }
  const { username, email, password, dateOfBirth, country } = parse.data;
  // Анти-евейжън: банато IP/устройство не може да си прави НОВ акаунт.
  const evade = isBanEvasion(clientIp(req), clientHwid(req));
  if (evade.banned) {
    logFromRequest(req, { category: 'moderation', action: 'register_blocked_ban', level: 'warn', message: 'register from banned ip/device' });
    res.status(403).json({ error: 'banned', reason: evade.reason || 'Access from this device or network is banned.', until: evade.until ?? 0 });
    return;
  }
  // Server-side age gate — the client UI also blocks but a hand-rolled
  // POST would bypass it. We refuse the registration entirely below the
  // threshold instead of asking for parental consent (the operator does
  // not have the parental-consent infrastructure yet).
  const gate = ageGateError(dateOfBirth, country);
  if (gate) {
    res.status(gate.status).json({ error: gate.error });
    return;
  }
  const db = getDb();
  const existing = db.prepare('SELECT id FROM users WHERE username = ? OR lower(email) = lower(?)').get(username, email);
  if (existing) {
    res.status(409).json({ error: 'Username or email already in use' });
    return;
  }
  const hash = await bcrypt.hash(password, 12);  // audit #14: rounds 12 ≥ OWASP guidance
  const now = Date.now();
  let uid: number;
  try {
    const info = db
      .prepare('INSERT INTO users (username, email, password_hash, date_of_birth, country, created_at, last_seen_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(username, email, hash, dateOfBirth, country, now, now);
    uid = info.lastInsertRowid as number;
  } catch (e: any) {
    // Audit (backend round): two concurrent /register calls for the SAME
    // username/email both pass the `existing` check above (neither has
    // inserted yet), then the SECOND insert hits the UNIQUE constraint.
    // This throw used to be unhandled (the handler was a bare `async`
    // with no try/catch, and no wrapper) — Express 4 does not catch
    // async-handler rejections, so the loser's request just hung forever
    // (confirmed live: curl never got a response). withMonitoring() above
    // is the generic safety net for any OTHER unexpected throw; this
    // catch turns the ONE expected race outcome into the same clean 409
    // a slower duplicate registration gets normally, instead of a 500.
    if (e?.code === 'SQLITE_CONSTRAINT_UNIQUE' || /UNIQUE constraint failed/.test(String(e?.message))) {
      res.status(409).json({ error: 'Username or email already in use' });
      return;
    }
    throw e;
  }
  const token = signToken({ uid, username }, 0);
  // Do NOT put the raw email in meta: logEvent mirrors meta to stdout and
  // fans it out to any configured webhook (incl. non-EU ones like Discord),
  // which would be an undeclared PII transfer. A one-way hash keeps the
  // event useful for support without leaking the address.
  logFromRequest(req, { category: 'auth', action: 'register', user_id: uid, message: `New user ${username}`, meta: { email_hash: hashIdentifier(email), country, age: ageFromDob(dateOfBirth) } });
  res.status(201).json({ token, user: { id: uid, username, email, is_admin: 0 } });
}));

const loginSchema = z.object({
  username: z.string(),
  password: z.string(),
});

router.post('/login', withMonitoring(async (req, res) => {
  const parse = loginSchema.safeParse(req.body);
  if (!parse.success) {
    res.status(400).json({ error: parse.error.flatten() });
    return;
  }
  const { username, password } = parse.data;
  const db = getDb();
  const user = findUserByIdentifier<{ id: number; username: string; email: string; password_hash: string; is_admin: number; token_version: number; banned: number; banned_reason: string; banned_until: number }>(
    username, ['id', 'username', 'email', 'password_hash', 'is_admin', 'token_version', 'banned', 'banned_reason', 'banned_until']);
  // Audit #5: always run a bcrypt to flatten the timing difference between
  // unknown-user and bad-password branches. The cost MUST match the real
  // hashes (bcrypt.hash(..., 12)) — a cheaper cost-10 dummy ran ~4x faster
  // and re-opened the user-enumeration timing oracle this is meant to close.
  const dummyHash = '$2b$12$0123456789012345678901u4qHYAxvqlH/2DH9MlYrFkH4q/Tj0aae';
  if (!user) {
    await bcrypt.compare(password, dummyHash).catch(() => false);
    logFromRequest(req, { category: 'auth', action: 'login_failed', level: 'warn', message: `Unknown identifier ${hashIdentifier(username)}` });
    res.status(401).json({ error: 'Invalid credentials' });
    return;
  }
  const ok = await bcrypt.compare(password, user.password_hash);
  if (!ok) {
    logFromRequest(req, { category: 'auth', action: 'login_failed', level: 'warn', user_id: user.id, message: `Bad password for ${user.username}` });
    res.status(401).json({ error: 'Invalid credentials' });
    return;
  }
  // Бан: самият акаунт (изтеклите временни банове не важат), или текущото
  // IP/устройство (анти-евейжън).
  const bu = user.banned_until ?? 0;
  if (user.banned === 1 && (bu === 0 || bu > Date.now())) {
    res.status(403).json({ error: 'banned', reason: user.banned_reason || 'Account banned.', until: bu });
    return;
  }
  const evade = isBanEvasion(clientIp(req), clientHwid(req));
  if (evade.banned) {
    res.status(403).json({ error: 'banned', reason: evade.reason || 'Access from this device or network is banned.', until: evade.until ?? 0 });
    return;
  }
  db.prepare('UPDATE users SET last_seen_at = ? WHERE id = ?').run(Date.now(), user.id);
  const token = signToken({ uid: user.id, username: user.username }, user.token_version || 0);
  logFromRequest(req, { category: 'auth', action: 'login', user_id: user.id, message: `Login ${user.username}` });
  res.json({ token, user: { id: user.id, username: user.username, email: user.email, is_admin: user.is_admin } });
}));

/* =========================================================================
   Password reset — token-based flow.
   The reset link is delivered by email (SMTP через Register.it, see
   lib/email.ts). The token is NEVER returned in the response — доставя се
   само по имейл (иначе всеки, който знае потребителско име, може да поеме
   акаунта). Само в dev, ако SMTP не е конфигуриран, връщаме devToken за
   локално тестване.
   ========================================================================= */
const forgotSchema = z.object({ identifier: z.string().min(1) });

router.post('/forgot', withMonitoring(async (req, res) => {
  const parse = forgotSchema.safeParse(req.body);
  if (!parse.success) { res.status(400).json({ error: parse.error.flatten() }); return; }
  const { identifier } = parse.data;
  const db = getDb();
  const user = findUserByIdentifier<{ id: number; username: string; email: string }>(identifier, ['id', 'username', 'email']);
  // Always pretend it worked, to avoid an account-enumeration oracle.
  if (!user) {
    logFromRequest(req, { category: 'auth', action: 'forgot_unknown', level: 'warn', message: `forgot for unknown ${hashIdentifier(identifier)}` });
    res.json({ ok: true });
    return;
  }
  const token = crypto.randomBytes(24).toString('hex');
  const expires = Date.now() + 60 * 60 * 1000; // 1 hour
  db.prepare('INSERT INTO password_resets (token, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)')
    .run(token, user.id, expires, Date.now());
  logFromRequest(req, { category: 'auth', action: 'forgot', user_id: user.id, message: `password reset requested ${user.username}` });

  // Доставка по имейл — best-effort (записът в password_resets вече е там).
  // sendPasswordResetEmail никога не хвърля.
  if (user.email) {
    void sendPasswordResetEmail(user.email, user.username, token);
  }

  // Токенът НИКОГА не излиза в отговора. Единственото изключение: dev БЕЗ
  // конфигуриран SMTP — за да може локалният поток да се тества без пощенски
  // сървър. В продукция това е недостижимо (emailConfigured() е задължителен).
  const body: any = { ok: true };
  if (process.env.NODE_ENV !== 'production' && !emailConfigured()) {
    body.devToken = token;
    body.expiresAt = expires;
  }
  res.json(body);
}));

const resetSchema = z.object({
  // Audit fix: regex-validate hex shape but don't lock to one length,
  // so future randomBytes(32) tokens still pass.
  token: z.string().trim().regex(/^[a-f0-9]{32,128}$/, 'malformed token'),
  newPassword: passwordRule,  // същото правило като /register (досега само min(8) — честите пароли минаваха)
});

router.post('/reset', withMonitoring(async (req, res) => {
  const parse = resetSchema.safeParse(req.body);
  if (!parse.success) { res.status(400).json({ error: parse.error.flatten() }); return; }
  const { token, newPassword } = parse.data;
  const db = getDb();
  const row = db.prepare('SELECT * FROM password_resets WHERE token=?').get(token) as
    | { user_id: number; expires_at: number; used_at: number } | undefined;
  if (!row || row.used_at || row.expires_at < Date.now()) {
    res.status(400).json({ error: 'Invalid or expired token' });
    return;
  }
  // Изтрит потребител (токен, останал отпреди изтриването да чисти password_resets) → 400, не 500.
  const owner = db.prepare('SELECT username, email FROM users WHERE id = ?').get(row.user_id) as { username: string; email: string } | undefined;
  if (!owner) {
    res.status(400).json({ error: 'Invalid or expired token' });
    return;
  }
  // Преди CAS-а: отказ заради името/имейла НЕ изразходва токена — човекът опитва пак.
  const identityErr = identityPasswordError(newPassword, owner.username, owner.email);
  if (identityErr) {
    res.status(400).json({ error: identityErr });
    return;
  }
  // CAS the claim: two concurrent /reset calls with the same token both
  // passed the `used_at` read above before either wrote it. Gate the
  // actual claim on an atomic UPDATE so only one wins; the loser sees
  // changes===0 and gets a clean 400 instead of silently re-hashing the
  // password a second time (harmless here since both use the SAME
  // newPassword, but the pattern must match every other claim route).
  const claim = db.prepare('UPDATE password_resets SET used_at = ? WHERE token = ? AND used_at = 0').run(Date.now(), token);
  if (claim.changes !== 1) { res.status(400).json({ error: 'Invalid or expired token' }); return; }
  const hash = await bcrypt.hash(newPassword, 12);
  // Bump token_version to immediately invalidate every existing JWT
  // for this user (audit #6).
  db.prepare('UPDATE users SET password_hash=?, token_version=token_version+1 WHERE id=?').run(hash, row.user_id);
  logFromRequest(req, { category: 'auth', action: 'password_reset', user_id: row.user_id, message: 'password updated via reset token' });
  res.json({ ok: true });
}));

/**
 * Изход на сървъра. Вдига token_version → всички JWT на потребителя спират веднага (излиза от ВСИЧКИ
 * устройства — token_version е единственият механизъм за отмяна в Nexus). Без това клиентът само
 * триеше токена, а той оставаше валиден до 7 дни. Bearer заглавие, не бисквитка → няма CSRF.
 */
router.post('/logout', authRequired, (req, res) => {
  getDb().prepare('UPDATE users SET token_version = token_version + 1 WHERE id = ?').run(req.auth!.uid);
  logFromRequest(req, { category: 'auth', action: 'logout', user_id: req.auth!.uid, message: 'logout (all sessions)' });
  res.json({ ok: true });
});

export default router;
