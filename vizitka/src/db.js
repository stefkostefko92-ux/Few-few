// SQLite база (better-sqlite3, WAL) — схема и миграции.
import Database from 'better-sqlite3';
import fs from 'node:fs';
import { join, resolve } from 'node:path';

export const DATA_DIR = resolve(process.env.DATA_DIR || 'data');
export const UPLOADS_DIR = join(DATA_DIR, 'uploads');

fs.mkdirSync(UPLOADS_DIR, { recursive: true });

const db = new Database(join(DATA_DIR, 'vizitka.db'));
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY,
    email TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    is_admin INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS sessions (
    id TEXT PRIMARY KEY,               -- sha256 на токена от бисквитката
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    csrf_token TEXT NOT NULL,
    expires_at INTEGER NOT NULL,       -- unix ms
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  -- Еднократни токени за нулиране на паролата (само sha256 хеш се пази).
  CREATE TABLE IF NOT EXISTS password_resets (
    id INTEGER PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    token_hash TEXT NOT NULL UNIQUE,
    expires_at INTEGER NOT NULL,       -- unix ms
    used INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS profiles (
    id INTEGER PRIMARY KEY,
    user_id INTEGER NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
    slug TEXT NOT NULL UNIQUE,
    type TEXT NOT NULL DEFAULT 'personal' CHECK (type IN ('personal', 'company')),
    display_name TEXT NOT NULL,
    headline TEXT NOT NULL DEFAULT '',   -- длъжност / слоган
    company TEXT NOT NULL DEFAULT '',
    phone TEXT NOT NULL DEFAULT '',
    contact_email TEXT NOT NULL DEFAULT '',
    website TEXT NOT NULL DEFAULT '',
    address TEXT NOT NULL DEFAULT '',
    bio TEXT NOT NULL DEFAULT '',
    facebook TEXT NOT NULL DEFAULT '',
    instagram TEXT NOT NULL DEFAULT '',
    linkedin TEXT NOT NULL DEFAULT '',
    photo TEXT NOT NULL DEFAULT '',      -- име на файл в data/uploads
    is_public INTEGER NOT NULL DEFAULT 0, -- privacy-by-default (чл. 25(2) ОРЗД)
    theme TEXT NOT NULL DEFAULT 'blue',  -- цветова тема на визитката
    accent TEXT NOT NULL DEFAULT '',     -- собствен цвят (hex) — заменя темата
    avatar_shape TEXT NOT NULL DEFAULT 'circle', -- circle | rounded | square
    font TEXT NOT NULL DEFAULT 'system', -- system | serif | rounded | mono
    cover TEXT NOT NULL DEFAULT '',      -- корична снимка (файл в data/uploads)
    views INTEGER NOT NULL DEFAULT 0,    -- брой преглеждания (без собственика)
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  -- Собствени бутони/връзки на визитката (Linktree-стил).
  CREATE TABLE IF NOT EXISTS links (
    id INTEGER PRIMARY KEY,
    profile_id INTEGER NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
    icon TEXT NOT NULL DEFAULT '',
    label TEXT NOT NULL,
    url TEXT NOT NULL,
    sort_order INTEGER NOT NULL DEFAULT 0
  );

  -- Рекламни банери, управлявани от админ панела (first-party, без чужди тракери).
  CREATE TABLE IF NOT EXISTS banners (
    id INTEGER PRIMARY KEY,
    title TEXT NOT NULL,               -- вътрешно име (не се показва)
    image TEXT NOT NULL DEFAULT '',    -- име на файл в data/uploads
    alt TEXT NOT NULL DEFAULT '',      -- alt текст за достъпност
    link_url TEXT NOT NULL DEFAULT '',
    placement TEXT NOT NULL DEFAULT 'home',
    is_active INTEGER NOT NULL DEFAULT 1,
    sort_order INTEGER NOT NULL DEFAULT 0,
    clicks INTEGER NOT NULL DEFAULT 0,
    impressions INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  -- Одитна следа за админските действия върху ЧУЖДИ визитки. Админ панелът дава
  -- достъп до всички профили; без запис кой какво е направил няма отчетност
  -- (чл. 5(2) ОРЗД) и няма как да се разследва спор.
  CREATE TABLE IF NOT EXISTS admin_audit (
    id INTEGER PRIMARY KEY,
    admin_user_id INTEGER NOT NULL,
    admin_email TEXT NOT NULL,
    profile_id INTEGER NOT NULL,
    action TEXT NOT NULL,              -- hide | unhide | edit | photo | cover
    detail TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  -- Регистрации на устройства за Apple Wallet auto-update (пуш при промяна).
  CREATE TABLE IF NOT EXISTS apple_pass_registrations (
    id INTEGER PRIMARY KEY,
    device_library_id TEXT NOT NULL,   -- идентификатор на устройството от Apple
    pass_type_id TEXT NOT NULL,
    serial_number TEXT NOT NULL,       -- = profile.id (стабилен, не slug)
    push_token TEXT NOT NULL,          -- APNs токен на устройството
    updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    UNIQUE(device_library_id, serial_number)
  );

  CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);
  CREATE INDEX IF NOT EXISTS idx_banners_active ON banners(placement, is_active, sort_order);
  CREATE INDEX IF NOT EXISTS idx_links_profile ON links(profile_id, sort_order);
  CREATE INDEX IF NOT EXISTS idx_pass_reg_serial ON apple_pass_registrations(serial_number);
`);

// Леки миграции: добавяне на колони върху съществуваща база (idempotent).
const profileCols = new Set(
  db
    .prepare('PRAGMA table_info(profiles)')
    .all()
    .map((c) => c.name)
);
if (!profileCols.has('theme'))
  db.exec("ALTER TABLE profiles ADD COLUMN theme TEXT NOT NULL DEFAULT 'blue'");
if (!profileCols.has('views'))
  db.exec('ALTER TABLE profiles ADD COLUMN views INTEGER NOT NULL DEFAULT 0');
if (!profileCols.has('accent'))
  db.exec("ALTER TABLE profiles ADD COLUMN accent TEXT NOT NULL DEFAULT ''");
if (!profileCols.has('avatar_shape'))
  db.exec("ALTER TABLE profiles ADD COLUMN avatar_shape TEXT NOT NULL DEFAULT 'circle'");
if (!profileCols.has('font'))
  db.exec("ALTER TABLE profiles ADD COLUMN font TEXT NOT NULL DEFAULT 'system'");
if (!profileCols.has('cover'))
  db.exec("ALTER TABLE profiles ADD COLUMN cover TEXT NOT NULL DEFAULT ''");
// Скрита ли е визитката от АДМИН (модерация), а не от самия собственик. Разликата
// е важна: админът може да върне собственото си скриване, но НЕ може да публикува
// визитка, която потребителят сам е скрил (privacy-by-default, чл. 25(2) ОРЗД).
if (!profileCols.has('hidden_by_admin'))
  db.exec('ALTER TABLE profiles ADD COLUMN hidden_by_admin INTEGER NOT NULL DEFAULT 0');
// Съгласие визитката да се вижда през MCP конектора (ChatGPT/Claude). ПО
// ПОДРАЗБИРАНЕ 0 и това не е предпазливост, а последователност: robots.txt спира
// GPTBot/ClaudeBot от /p/, значи да подадем същите данни на същите доставчици през
// наш конектор без изричен избор би било заобикаляне на собственото ни правило.
// Публичността на визитката НЕ е съгласие за това (чл. 25(2) ОРЗД).
if (!profileCols.has('ai_discoverable'))
  db.exec('ALTER TABLE profiles ADD COLUMN ai_discoverable INTEGER NOT NULL DEFAULT 0');
// Кога съгласието последно е дадено или оттеглено (чл. 7(1) ОРЗД — администраторът
// трябва да може да докаже съгласието). NULL = никога не е пипано.
if (!profileCols.has('ai_consent_at'))
  db.exec('ALTER TABLE profiles ADD COLUMN ai_consent_at TEXT');
// Таблицата `links` се създава в главната схема по-горе (CREATE TABLE IF NOT EXISTS).

const userCols = new Set(
  db
    .prepare('PRAGMA table_info(users)')
    .all()
    .map((c) => c.name)
);
if (!userCols.has('is_admin'))
  db.exec('ALTER TABLE users ADD COLUMN is_admin INTEGER NOT NULL DEFAULT 0');
// Двуфакторно влизане (TOTP). Тайната е ШИФРОВАНА (src/totp.js); `totp_pending` е
// тайната по време на включването — става активна едва след първия верен код, за да
// не заключи акаунта, ако потребителят не е сканирал QR кода докрай.
if (!userCols.has('totp_secret')) db.exec('ALTER TABLE users ADD COLUMN totp_secret TEXT');
if (!userCols.has('totp_pending')) db.exec('ALTER TABLE users ADD COLUMN totp_pending TEXT');
if (!userCols.has('totp_enabled'))
  db.exec('ALTER TABLE users ADD COLUMN totp_enabled INTEGER NOT NULL DEFAULT 0');
// Последната ползвана 30-секундна стъпка — код от нея или по-стара се отказва (повторение).
if (!userCols.has('totp_last_step'))
  db.exec('ALTER TABLE users ADD COLUMN totp_last_step INTEGER NOT NULL DEFAULT 0');
// Кога човекът е натиснал връзката в писмото (NULL — още не е). Не спира нищо: само го
// казваме в таблото — грешно написан имейл значи загубен акаунт при забравена парола.
if (!userCols.has('email_verified_at'))
  db.exec('ALTER TABLE users ADD COLUMN email_verified_at TEXT');

const sessionCols = new Set(
  db
    .prepare('PRAGMA table_info(sessions)')
    .all()
    .map((c) => c.name)
);
// Груб етикет на устройството („Chrome · Windows“) — за списъка „Активни сесии“.
// НЕ пазим IP адрес: за да разпознаеш собственото си устройство етикетът стига.
if (!sessionCols.has('device'))
  db.exec("ALTER TABLE sessions ADD COLUMN device TEXT NOT NULL DEFAULT ''");

db.exec(`
  -- Резервни кодове за 2FA (изгубен телефон): само sha256, еднократни.
  CREATE TABLE IF NOT EXISTS recovery_codes (
    id INTEGER PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    code_hash TEXT NOT NULL,
    used_at TEXT
  );
  CREATE INDEX IF NOT EXISTS idx_recovery_user ON recovery_codes(user_id);

  -- Адресите на изтрити визитки. „Слъгът е обещание“: отпечатаните QR кодове на
  -- изтрития потребител продължават да сочат /p/<slug>, затова адресът НИКОГА не се
  -- дава на друг — иначе някой би го заел и би се представял за него пред всички,
  -- които сканират старите му визитки. Пазим само адреса и датата.
  CREATE TABLE IF NOT EXISTS retired_slugs (
    slug TEXT PRIMARY KEY,
    retired_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  -- Еднократни връзки по имейл: потвърждаване на адреса ('verify') и смяна ('change').
  -- email е адресът, до който е пратена връзката (за 'change' — новият). Само sha256.
  CREATE TABLE IF NOT EXISTS email_tokens (
    id INTEGER PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    purpose TEXT NOT NULL CHECK (purpose IN ('verify', 'change')),
    email TEXT NOT NULL,
    token_hash TEXT NOT NULL UNIQUE,
    expires_at INTEGER NOT NULL,       -- unix ms
    used_at TEXT
  );
  CREATE INDEX IF NOT EXISTS idx_email_tokens_user ON email_tokens(user_id);

  -- Пощата на сайта, настроена от админ панела (/admin/poshta — Brevo SMTP, моделът на rilievi).
  -- Един ред; ключът е ШИФРОВАН (src/seal.js) и никога не се показва. Изключена (active = 0)
  -- остава записана, а писмата се връщат към SMTP_* от средата.
  CREATE TABLE IF NOT EXISTS mail_settings (
    id TEXT PRIMARY KEY CHECK (id = 'mail'),
    host TEXT NOT NULL CHECK (length(trim(host)) > 0),
    port INTEGER NOT NULL CHECK (port IN (465, 587, 2525)),
    username TEXT NOT NULL CHECK (length(trim(username)) > 0),
    pass_enc TEXT NOT NULL CHECK (length(pass_enc) > 0),
    from_name TEXT NOT NULL CHECK (length(trim(from_name)) > 0),
    from_email TEXT NOT NULL CHECK (length(trim(from_email)) > 0),
    active INTEGER NOT NULL DEFAULT 1,
    updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_by INTEGER REFERENCES users(id) ON DELETE SET NULL
  );

  -- Дневна статистика (без лични данни — само брой на ден). Стари редове се чистят.
  CREATE TABLE IF NOT EXISTS profile_views_daily (
    profile_id INTEGER NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
    day TEXT NOT NULL,                 -- YYYY-MM-DD (UTC)
    views INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (profile_id, day)
  );
`);

// Пенсионираните id-та на изтрития акаунт (прегледът на Кодаджията, #550). Таблиците са без
// AUTOINCREMENT, затова SQLite дава на нов ред max(id)+1 — изтрит ПОСЛЕДЕН профил би предал id-то
// си на следващата регистрация, а то излиза навън: сериен номер и objectId на портфейлите, одитът.
const retiredCols = new Set(
  db
    .prepare('PRAGMA table_info(retired_slugs)')
    .all()
    .map((c) => c.name)
);
if (!retiredCols.has('user_id')) db.exec('ALTER TABLE retired_slugs ADD COLUMN user_id INTEGER');
if (!retiredCols.has('profile_id'))
  db.exec('ALTER TABLE retired_slugs ADD COLUMN profile_id INTEGER');

/**
 * Нов акаунт (потребител + скрит профил) с id-та над ВСИЧКИ издавани досега — живи и изтрити.
 * Синхронно и в една транзакция: между избора на id-та и записа няма друга заявка.
 */
export function createAccount({ email, passwordHash, isAdmin = 0, slug, type, displayName }) {
  return db.transaction(() => {
    const ids = db
      .prepare(
        `SELECT MAX(COALESCE((SELECT MAX(id) FROM users), 0),
                    COALESCE((SELECT MAX(user_id) FROM retired_slugs), 0)) + 1 AS userId,
                MAX(COALESCE((SELECT MAX(id) FROM profiles), 0),
                    COALESCE((SELECT MAX(profile_id) FROM retired_slugs), 0)) + 1 AS profileId`
      )
      .get();
    db.prepare('INSERT INTO users (id, email, password_hash, is_admin) VALUES (?, ?, ?, ?)').run(
      ids.userId,
      email,
      passwordHash,
      isAdmin ? 1 : 0
    );
    // Privacy-by-default: профилът тръгва СКРИТ (чл. 25(2) ОРЗД).
    db.prepare(
      'INSERT INTO profiles (id, user_id, slug, type, display_name, is_public) VALUES (?, ?, ?, ?, ?, 0)'
    ).run(ids.profileId, ids.userId, slug, type, displayName);
    return ids;
  })();
}

/** Изтриването пенсионира адреса И id-тата — нито едното не се дава на друг. */
export function retireAccount({ slug, userId, profileId }) {
  db.prepare(
    `INSERT INTO retired_slugs (slug, user_id, profile_id) VALUES (?, ?, ?)
     ON CONFLICT(slug) DO UPDATE SET user_id = excluded.user_id, profile_id = excluded.profile_id`
  ).run(slug, userId, profileId);
}

// Пазим дневната статистика 13 месеца — година назад плюс сравнение със същия месец.
export const VIEWS_RETENTION_DAYS = 400;
export function purgeOldDailyViews() {
  db.prepare("DELETE FROM profile_views_daily WHERE day < date('now', ?)").run(
    `-${VIEWS_RETENTION_DAYS} days`
  );
}

// Изтекли/използвани връзки по имейл и нулирания на паролата — не се пазят (минимизация).
export function purgeExpiredTokens() {
  const now = Date.now();
  db.prepare('DELETE FROM email_tokens WHERE expires_at < ? OR used_at IS NOT NULL').run(now);
  db.prepare('DELETE FROM password_resets WHERE expires_at < ? OR used = 1').run(now);
}

// Периодично чистене на изтекли сесии.
export function purgeExpiredSessions() {
  db.prepare('DELETE FROM sessions WHERE expires_at < ?').run(Date.now());
}

export default db;
