// backend/src/__tests__/integration/compliance318.integration.test.js
// 3.18.0 — съответствие с Discord и GDPR (спец: docs/AGENCY_REMOVAL_SPEC.md, раздел К).
// Срещу ЖИВ Postgres, в СОБСТВЕНИ бази (не supreme_it): две бази се създават наново на всяко пускане,
// мигрират се с истинския `prisma migrate deploy` (както в продукцията и в setup.js).
//
//   К19  миграция v66_compliance: колоните, +30 дни за съществуващите токени, изтрити сесии, празен migrate diff;
//   К2.7 runAtRestBackfill срещу истински редове: запечатва, втори пуск 0, updatedAt непроменен,
//        условният запис не губи паралелна редакция.
//
// Докато кодът не съществува, всеки тест пада с ясна причина (липсва папката на миграцията / модулът
// lib/atRestBackfill.js), а не със синтактична грешка. Модулите се зареждат с `await import` вътре в теста.
//
// Как работи К19: `migrate deploy` вече е приложил всичко, което е в папката. Затова ВСЕКИ тест първо връща
// състоянието ПРЕДИ v66 (маха двете нови колони със суров DDL), сее своя сценарий със суров SQL, пуска SQL-а
// на миграцията и чете резултата със суров SQL. Суров SQL е нарочно: Prisma клиентът не познава колоните
// преди миграцията, а моделна заявка би ги селектирала.
import { describe, it, expect, beforeAll, beforeEach, afterAll, vi } from "vitest";
import { execFileSync, spawnSync } from "node:child_process";
import { readFileSync, readdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { PrismaClient } from "@prisma/client";

const HERE = dirname(fileURLToPath(import.meta.url));
const BACKEND = join(HERE, "..", "..", "..");
const MIG = join(BACKEND, "prisma", "migrations");
const v66Dir = readdirSync(MIG).find((d) => /_v66_compliance$/.test(d));
const v65Dir = readdirSync(MIG).find((d) => /_v65_agency_removal$/.test(d));
const SQL = v66Dir ? readFileSync(join(MIG, v66Dir, "migration.sql"), "utf8") : null;

const DAY = 86_400;
const MISSING_V66 = "липсва prisma/migrations/<време>_v66_compliance/ (функцията още не е написана)";

// ─── собствени бази ───────────────────────────────────────────────────────────
const BASE_URL = process.env.DATABASE_URL;
const DB_MAIN = "supreme_compliance318_it";
const DB_DIFF = "supreme_compliance318_diff_it";

function urlFor(db) {
  const u = new URL(BASE_URL);
  u.pathname = `/${db}`;
  return u.toString();
}

function assertLocal() {
  // Пакетът трие данни и прави бази — само локално, както setup.js.
  if (!BASE_URL) throw new Error("DATABASE_URL липсва (интеграционният пакет иска жив Postgres)");
  if (!/^(localhost|127\.0\.0\.1|\[::1\]|postgres)$/.test(new URL(BASE_URL).hostname)) {
    throw new Error("DATABASE_URL сочи навън — отказвам да създавам и трия бази");
  }
  if (new URL(BASE_URL).pathname === `/${DB_MAIN}` || new URL(BASE_URL).pathname === `/${DB_DIFF}`) {
    throw new Error("DATABASE_URL сочи към собствената база на този тест");
  }
}

async function createFreshDb(name) {
  assertLocal();
  const admin = new PrismaClient({ datasourceUrl: urlFor("postgres") });
  try {
    await admin.$executeRawUnsafe(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`);
    await admin.$executeRawUnsafe(`CREATE DATABASE "${name}"`);
  } finally {
    await admin.$disconnect();
  }
  execFileSync("npx", ["prisma", "migrate", "deploy"], {
    cwd: BACKEND,
    stdio: "pipe",
    env: { ...process.env, DATABASE_URL: urlFor(name) },
    maxBuffer: 64 * 1024 * 1024,
  });
}

const newClient = (db) => new PrismaClient({ datasourceUrl: urlFor(db) });

// ─── изпълнение на SQL-а на миграцията ───────────────────────────────────────
// Prisma не пуска няколко команди в една заявка → режем по `;` (извън низове, $$ блокове и
// коментари) и ги изпълняваме в ЕДНА транзакция, както `migrate deploy`.
function splitSql(sql) {
  const out = [];
  let cur = "";
  let i = 0;
  const push = () => { if (cur.trim()) out.push(cur.trim()); cur = ""; };
  while (i < sql.length) {
    const c = sql[i];
    if (sql.startsWith("--", i)) { const nl = sql.indexOf("\n", i); i = nl === -1 ? sql.length : nl; continue; }
    if (sql.startsWith("/*", i)) { const end = sql.indexOf("*/", i + 2); i = end === -1 ? sql.length : end + 2; continue; }
    if (c === "'" || c === '"') {
      let j = i + 1;
      while (j < sql.length) {
        if (sql[j] === c) { if (sql[j + 1] === c) { j += 2; continue; } break; }
        j++;
      }
      cur += sql.slice(i, j + 1); i = j + 1; continue;
    }
    if (c === "$") {
      const m = /^\$[A-Za-z_]*\$/.exec(sql.slice(i));
      if (m) {
        const end = sql.indexOf(m[0], i + m[0].length);
        const stop = end === -1 ? sql.length : end + m[0].length;
        cur += sql.slice(i, stop); i = stop; continue;
      }
    }
    if (c === ";") { push(); i++; continue; }
    cur += c; i++;
  }
  push();
  return out;
}

async function runV66(p) {
  const statements = splitSql(SQL).filter((s) => !/^(BEGIN|COMMIT)$/i.test(s));
  await p.$transaction(async (tx) => {
    for (const s of statements) await tx.$executeRawUnsafe(s);
  }, { timeout: 20_000 });
}

async function resetAll(p) {
  const rows = await p.$queryRaw`
    SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename NOT LIKE '_prisma%'`;
  const list = rows.map((r) => `"public"."${r.tablename}"`).join(", ");
  await p.$executeRawUnsafe(`TRUNCATE ${list} RESTART IDENTITY CASCADE`);
}

// ═════════════════════════════════════════════════════════════════════════════
// К19: миграция v66_compliance
// ═════════════════════════════════════════════════════════════════════════════
describe("К19: миграция v66_compliance (след v65)", () => {
  let p;

  beforeAll(async () => {
    await createFreshDb(DB_MAIN);
    p = newClient(DB_MAIN);
  }, 240_000);

  // Връщаме състоянието ПРЕДИ v66 (двете колони не съществуват) и празна база.
  beforeEach(async () => {
    expect(v66Dir, MISSING_V66).toBeDefined();
    await p.$executeRawUnsafe(`ALTER TABLE "servers" DROP COLUMN IF EXISTS "customBotIdleSince"`);
    await p.$executeRawUnsafe(`ALTER TABLE "tickets" DROP COLUMN IF EXISTS "archiveTokenExpiresAt"`);
    await resetAll(p);
  });

  afterAll(async () => {
    // Връщаме базата в състоянието СЛЕД v66, за да може К2.7 да ползва моделни заявки.
    if (SQL && p) await runV66(p);
    if (p) await p.$disconnect();
  });

  const insertServer = (id) => p.$executeRaw`
    INSERT INTO "servers" ("id","name","ownerId","updatedAt") VALUES (${id}, 'Тестов сървър', 'owner_1', NOW())`;

  const insertUser = (id) => p.$executeRaw`
    INSERT INTO "users" ("id","username","updatedAt") VALUES (${id}, ${id}, NOW())`;

  const insertTicket = async ({ id, serverId = "s_1", creatorId = "u_1", token = null }) => p.$executeRaw`
    INSERT INTO "tickets" ("id","serverId","creatorId","archiveToken","updatedAt")
    VALUES (${id}, ${serverId}, ${creatorId}, ${token}, NOW())`;

  async function seedBase() {
    await insertServer("s_1");
    await insertUser("u_1");
  }

  const colInfo = async (table, column) => (await p.$queryRaw`
    SELECT data_type, datetime_precision::int AS precision, is_nullable
    FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = ${table} AND column_name = ${column}`)[0];

  // Секунди от NOW() до стойността — в SQL, за да е независимо от часовата зона и от часовника на Node.
  const expirySecondsAhead = async (id) => (await p.$queryRaw`
    SELECT EXTRACT(EPOCH FROM ("archiveTokenExpiresAt" - NOW()))::float8 AS s FROM "tickets" WHERE "id" = ${id}`)[0].s;

  const countOf = async (table) => (await p.$queryRawUnsafe(`SELECT COUNT(*)::int AS n FROM "${table}"`))[0].n;

  it("К19: миграцията е след v65 и има собствена папка", () => {
    expect(v66Dir, MISSING_V66).toBeDefined();
    expect(v65Dir, "v65 трябва да съществува").toBeDefined();
    expect(v66Dir > v65Dir).toBe(true);
  });

  it("К19: servers.customBotIdleSince е nullable TIMESTAMP(3)", async () => {
    await runV66(p);
    expect(await colInfo("servers", "customBotIdleSince")).toEqual({
      data_type: "timestamp without time zone", precision: 3, is_nullable: "YES",
    });
  });

  it("К19: tickets.archiveTokenExpiresAt е nullable TIMESTAMP(3)", async () => {
    await runV66(p);
    expect(await colInfo("tickets", "archiveTokenExpiresAt")).toEqual({
      data_type: "timestamp without time zone", precision: 3, is_nullable: "YES",
    });
  });

  it("К19: съществуващ токен получава срок СЕГА + 30 дни, а самият токен не се пипа", async () => {
    await seedBase();
    await insertTicket({ id: "t_tok", token: "tok_secret_1" });
    await runV66(p);
    const secs = await expirySecondsAhead("t_tok");
    expect(secs).toBeGreaterThan(30 * DAY - 120);
    expect(secs).toBeLessThan(30 * DAY + 120);
    const [{ archiveToken }] = await p.$queryRaw`SELECT "archiveToken" FROM "tickets" WHERE "id" = 't_tok'`;
    expect(archiveToken).toBe("tok_secret_1");
  });

  it("К19: тикет без токен остава с archiveTokenExpiresAt = NULL", async () => {
    await seedBase();
    await insertTicket({ id: "t_notok", token: null });
    await runV66(p);
    const [row] = await p.$queryRaw`SELECT "archiveTokenExpiresAt" AS at FROM "tickets" WHERE "id" = 't_notok'`;
    expect(row.at).toBeNull();
  });

  it("К19: всеки от няколко съществуващи токена получава срок, а тикетите без токен — не", async () => {
    await seedBase();
    await insertTicket({ id: "t_a", token: "tok_a" });
    await insertTicket({ id: "t_b", token: "tok_b" });
    await insertTicket({ id: "t_c", token: null });
    await runV66(p);
    const rows = await p.$queryRaw`SELECT "id", ("archiveTokenExpiresAt" IS NOT NULL) AS has FROM "tickets" ORDER BY "id"`;
    expect(rows).toEqual([
      { id: "t_a", has: true },
      { id: "t_b", has: true },
      { id: "t_c", has: false },
    ]);
  });

  it("К19: вторият пуск не пада и не удължава вече зададен срок", async () => {
    await seedBase();
    await insertTicket({ id: "t_twice", token: "tok_twice" });
    await runV66(p);
    // Срокът на този токен вече е почти изтекъл (2 дни) — повторният пуск не бива да го върне на 30.
    await p.$executeRaw`UPDATE "tickets" SET "archiveTokenExpiresAt" = NOW() + INTERVAL '2 days' WHERE "id" = 't_twice'`;
    await expect(runV66(p)).resolves.toBeUndefined();
    const secs = await expirySecondsAhead("t_twice");
    expect(secs).toBeGreaterThan(2 * DAY - 120);
    expect(secs).toBeLessThan(2 * DAY + 120);
  });

  it("К19: express_sessions се изпразва (еднократен изход на всички)", async () => {
    await p.$executeRaw`INSERT INTO "express_sessions" ("sid","sess","expire") VALUES ('sid_1', '{"cookie":{}}'::json, NOW() + INTERVAL '1 day')`;
    await p.$executeRaw`INSERT INTO "express_sessions" ("sid","sess","expire") VALUES ('sid_2', '{"cookie":{}}'::json, NOW() + INTERVAL '2 days')`;
    expect(await countOf("express_sessions")).toBe(2);
    await runV66(p);
    expect(await countOf("express_sessions")).toBe(0);
  });

  it("К19: sessions (OAuth токените) се изпразва, а потребителите и сървърите остават", async () => {
    await seedBase();
    await p.$executeRaw`INSERT INTO "sessions" ("id","userId","accessToken","expiresAt") VALUES ('os_1', 'u_1', 'tok_a', NOW() + INTERVAL '1 day')`;
    await p.$executeRaw`INSERT INTO "sessions" ("id","userId","accessToken","expiresAt") VALUES ('os_2', 'u_1', 'tok_b', NOW() + INTERVAL '1 day')`;
    expect(await countOf("sessions")).toBe(2);
    await runV66(p);
    expect(await countOf("sessions")).toBe(0);
    expect(await countOf("users")).toBe(1);
    expect(await countOf("servers")).toBe(1);
  });

  it("К19: миграцията не трие тикети и не променя другите им колони", async () => {
    await seedBase();
    await insertTicket({ id: "t_keep", token: "tok_keep" });
    await p.$executeRaw`UPDATE "tickets" SET "closeReason" = 'причина' WHERE "id" = 't_keep'`;
    await runV66(p);
    const [row] = await p.$queryRaw`SELECT "serverId","creatorId","closeReason" FROM "tickets" WHERE "id" = 't_keep'`;
    expect(row).toEqual({ serverId: "s_1", creatorId: "u_1", closeReason: "причина" });
  });
});

// ═════════════════════════════════════════════════════════════════════════════
// К19: migrate deploy от нула + празен migrate diff (отделна, чисто мигрирана база)
// ═════════════════════════════════════════════════════════════════════════════
describe("К19: схемата след миграциите съвпада със schema.prisma", () => {
  let p;

  beforeAll(async () => {
    await createFreshDb(DB_DIFF);
    p = newClient(DB_DIFF);
  }, 240_000);

  afterAll(async () => { if (p) await p.$disconnect(); });

  // 3.18.0, кръг 2: след v66 дойде v67_audit_free_text (само данни) — v66 вече не е последна.
  // Проверката остава строга: v66 е приложена, не е върната, идва след v65 и всичко след нея е приложено.
  it("К19: `prisma migrate deploy` от нула прилага v66_compliance успешно (след v65; следващите също минават)", async () => {
    expect(v66Dir, MISSING_V66).toBeDefined();
    const rows = await p.$queryRaw`
      SELECT "migration_name", ("finished_at" IS NOT NULL) AS finished, ("rolled_back_at" IS NOT NULL) AS rolled_back
      FROM "_prisma_migrations" ORDER BY "migration_name"`;
    const i = rows.findIndex((r) => r.migration_name === v66Dir);
    expect(i).toBeGreaterThan(0);
    expect(rows[i - 1].migration_name).toMatch(/_v65_agency_removal$/);
    for (const r of rows.slice(i)) {
      expect(r.finished, r.migration_name).toBe(true);
      expect(r.rolled_back, r.migration_name).toBe(false);
    }
  });

  it("К19: `prisma migrate diff` между живата база и schema.prisma е празен (код 0)", () => {
    expect(v66Dir, MISSING_V66).toBeDefined();
    const r = spawnSync("npx", [
      "prisma", "migrate", "diff",
      "--from-url", urlFor(DB_DIFF),
      "--to-schema-datamodel", "prisma/schema.prisma",
      "--exit-code",
    ], { cwd: BACKEND, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
    // 0 = няма разлика, 2 = има разлика, 1 = грешка.
    expect(r.status, `${r.stdout}\n${r.stderr}`).toBe(0);
  });

  it("К19: новите колони са безопасни за връщане назад по scripts/schema-drift-extra-only.mjs", async () => {
    expect(v66Dir, MISSING_V66).toBeDefined();
    const { extraColumnsSafe } = await import("../../../scripts/schema-drift-extra-only.mjs");
    const query = async (table, column) => (await p.$queryRaw`
      SELECT is_nullable, column_default FROM information_schema.columns
      WHERE table_schema = current_schema() AND table_name = ${table} AND column_name = ${column}`)[0] || null;
    const res = await extraColumnsSafe([
      { table: "servers", column: "customBotIdleSince" },
      { table: "tickets", column: "archiveTokenExpiresAt" },
    ], query);
    expect(res).toEqual({ ok: true });
  });
});

// ═════════════════════════════════════════════════════════════════════════════
// К2.7: runAtRestBackfill срещу истински редове
// ═════════════════════════════════════════════════════════════════════════════
describe("К2.7: runAtRestBackfill (догонване на старите редове)", () => {
  const KEY = "0123456789abcdef".repeat(4);
  const CANARY = "КАНАРЧЕ_К27_ТАЙНА";
  const ERASED = "[erased]";
  const OLD_UPDATED = "2026-01-02 03:04:05.678"; // дата, която никое запазване „сега“ не може да налучка

  let p;
  let prevKey;

  const backfill = async () => {
    let mod;
    try {
      mod = await import("../../lib/atRestBackfill.js");
    } catch (e) {
      throw new Error(`липсва/не се зарежда backend/src/lib/atRestBackfill.js (функцията още не е написана): ${e.message}`);
    }
    expect(typeof mod.runAtRestBackfill, "runAtRestBackfill трябва да е функция").toBe("function");
    return mod.runAtRestBackfill;
  };

  const unseal = async (v) => {
    expect(typeof v).toBe("string");
    expect(v.startsWith("enc1:"), `очаквах префикс enc1:, получих: ${String(v).slice(0, 12)}`).toBe(true);
    const { decrypt } = await import("../../lib/crypto.js");
    return decrypt(v.slice("enc1:".length));
  };

  beforeAll(async () => {
    prevKey = process.env.ENCRYPTION_KEY;
    process.env.ENCRYPTION_KEY = KEY;
    // Базата е същата като в К19, но състоянието след v66 се възстановява от afterAll на К19 — а нов
    // клиент гарантира нови връзки (без кеширани планове от времето, когато колоните ги нямаше).
    p = newClient(DB_MAIN);
    if (SQL) await runV66(p);
  }, 60_000);

  beforeEach(async () => {
    await resetAll(p);
  });

  afterAll(async () => {
    if (prevKey === undefined) delete process.env.ENCRYPTION_KEY; else process.env.ENCRYPTION_KEY = prevKey;
    if (p) await p.$disconnect();
  });

  // ─── сеене на наследени (открити) редове ────────────────────────────────────
  async function seedBase() {
    await p.user.create({ data: { id: "u_creator", username: "creator", adminNote: "бележка на екипа", blacklistReason: "причина за черния списък" } });
    await p.server.create({ data: { id: "srv_k27", name: "Тестов сървър", ownerId: "owner_1" } });
    await p.form.create({ data: { id: "form_k27", serverId: "srv_k27", name: "Кандидатура", isApplication: true } });
  }

  async function seedLegacy() {
    await seedBase();
    await p.ticket.create({
      data: {
        id: "t_k27", serverId: "srv_k27", creatorId: "u_creator",
        closeReason: `Решен — ${CANARY}`, feedbackComment: "Много доволен от помощта",
      },
    });
    await p.ticketMessage.create({
      data: {
        id: "m_plain", ticketId: "t_k27", authorId: "u_creator", authorTag: "creator#0",
        content: `Здравей, имам проблем ${CANARY}`, originalContent: "Първоначален текст преди редакция",
        attachments: ["https://cdn.discordapp.com/attachments/1/2/тайно-име.png", "https://cdn.discordapp.com/attachments/1/3/b.pdf"],
      },
    });
    await p.application.create({
      data: {
        id: "app_k27", serverId: "srv_k27", formId: "form_k27", userId: "u_creator",
        answers: { q1: `Отговор едно ${CANARY}`, q2: "Отговор две" }, reviewNote: "Внимателно с този кандидат",
      },
    });
    await fixUpdatedAt();
  }

  async function fixUpdatedAt() {
    await p.$executeRawUnsafe(`UPDATE "tickets" SET "updatedAt" = '${OLD_UPDATED}'::timestamp`);
    await p.$executeRawUnsafe(`UPDATE "applications" SET "updatedAt" = '${OLD_UPDATED}'::timestamp`);
  }

  const readMsg = async (id) => (await p.$queryRaw`
    SELECT "content","originalContent","attachments" FROM "ticket_messages" WHERE "id" = ${id}`)[0];

  async function snapshot() {
    return {
      messages: await p.$queryRaw`SELECT "id","content","originalContent","attachments" FROM "ticket_messages" ORDER BY "id"`,
      tickets: await p.$queryRaw`SELECT "id","closeReason","feedbackComment","updatedAt" FROM "tickets" ORDER BY "id"`,
      applications: await p.$queryRaw`SELECT "id","answers","reviewNote","updatedAt" FROM "applications" ORDER BY "id"`,
    };
  }

  it("К2.7: първият пуск запечатва съобщенията — content, originalContent и всеки елемент на attachments", async () => {
    await seedLegacy();
    const run = await backfill();
    const res = await run({ prisma: p });
    expect(res.errors).toBe(0);
    expect(res.sealed).toBeGreaterThan(0);
    const m = await readMsg("m_plain");
    expect(await unseal(m.content)).toBe(`Здравей, имам проблем ${CANARY}`);
    expect(await unseal(m.originalContent)).toBe("Първоначален текст преди редакция");
    expect(m.attachments).toHaveLength(2);
    expect(await unseal(m.attachments[0])).toBe("https://cdn.discordapp.com/attachments/1/2/тайно-име.png");
    expect(await unseal(m.attachments[1])).toBe("https://cdn.discordapp.com/attachments/1/3/b.pdf");
  });

  it("К2.7: запечатва Application.answers (като JSON низ) и reviewNote", async () => {
    await seedLegacy();
    const run = await backfill();
    await run({ prisma: p });
    const app = await p.application.findUnique({ where: { id: "app_k27" } });
    expect(JSON.parse(await unseal(app.answers))).toEqual({ q1: `Отговор едно ${CANARY}`, q2: "Отговор две" });
    expect(await unseal(app.reviewNote)).toBe("Внимателно с този кандидат");
  });

  it("К2.7: запечатва Ticket.feedbackComment и closeReason", async () => {
    await seedLegacy();
    const run = await backfill();
    await run({ prisma: p });
    const t = await p.ticket.findUnique({ where: { id: "t_k27" } });
    expect(await unseal(t.feedbackComment)).toBe("Много доволен от помощта");
    expect(await unseal(t.closeReason)).toBe(`Решен — ${CANARY}`);
  });

  it("К2.7: не пипа User.adminNote и blacklistReason (бележките на екипа не се шифроват)", async () => {
    await seedLegacy();
    const run = await backfill();
    await run({ prisma: p });
    const u = await p.user.findUnique({ where: { id: "u_creator" } });
    expect(u.adminNote).toBe("бележка на екипа");
    expect(u.blacklistReason).toBe("причина за черния списък");
  });

  it("К2.7: втори пуск запечатва 0 и не променя нито един ред (няма двойно запечатване)", async () => {
    await seedLegacy();
    const run = await backfill();
    const first = await run({ prisma: p });
    expect(first.sealed).toBeGreaterThan(0);
    const before = await snapshot();
    const second = await run({ prisma: p });
    expect(second).toMatchObject({ sealed: 0, errors: 0 });
    expect(await snapshot()).toEqual(before);
  });

  it("К2.7: Ticket.updatedAt и Application.updatedAt остават непроменени", async () => {
    await seedLegacy();
    const t0 = (await p.ticket.findUnique({ where: { id: "t_k27" } })).updatedAt;
    const a0 = (await p.application.findUnique({ where: { id: "app_k27" } })).updatedAt;
    const run = await backfill();
    const res = await run({ prisma: p });
    expect(res.sealed).toBeGreaterThan(0); // без това тестът би минал и без догонване
    expect((await p.ticket.findUnique({ where: { id: "t_k27" } })).updatedAt).toEqual(t0);
    expect((await p.application.findUnique({ where: { id: "app_k27" } })).updatedAt).toEqual(a0);
  });

  it("К2.7: празно съдържание и празни/липсващи полета остават празни (не става 'enc1:')", async () => {
    await seedBase();
    await p.ticket.create({ data: { id: "t_empty", serverId: "srv_k27", creatorId: "u_creator" } });
    await p.ticketMessage.create({
      data: { id: "m_empty", ticketId: "t_empty", authorId: "u_creator", authorTag: "creator#0", content: "", attachments: [] },
    });
    // Един истински наследен ред, за да има какво да се запечата в същия пуск.
    await p.ticketMessage.create({
      data: { id: "m_real", ticketId: "t_empty", authorId: "u_creator", authorTag: "creator#0", content: "истински текст", attachments: [] },
    });
    const run = await backfill();
    await run({ prisma: p });
    const empty = await readMsg("m_empty");
    expect(empty).toEqual({ content: "", originalContent: null, attachments: [] });
    const t = await p.ticket.findUnique({ where: { id: "t_empty" } });
    expect(t.closeReason).toBeNull();
    expect(t.feedbackComment).toBeNull();
    expect(await unseal((await readMsg("m_real")).content)).toBe("истински текст");
  });

  it("К2.7: вече запечатан ред не се пипа (същият шифротекст, байт за байт)", async () => {
    await seedBase();
    const { encrypt } = await import("../../lib/crypto.js");
    const sealed = `enc1:${encrypt("вече шифровано")}`;
    await p.ticket.create({ data: { id: "t_sealed", serverId: "srv_k27", creatorId: "u_creator" } });
    await p.ticketMessage.create({
      data: { id: "m_sealed", ticketId: "t_sealed", authorId: "u_creator", authorTag: "creator#0", content: sealed, attachments: [] },
    });
    await p.ticketMessage.create({
      data: { id: "m_legacy", ticketId: "t_sealed", authorId: "u_creator", authorTag: "creator#0", content: "стар текст", attachments: [] },
    });
    const run = await backfill();
    await run({ prisma: p });
    expect((await readMsg("m_sealed")).content).toBe(sealed);
    expect(await unseal((await readMsg("m_legacy")).content)).toBe("стар текст");
  });

  it("К2.7: маркерът за изтрито ({\"[erased]\": true}) в answers остава непроменен", async () => {
    await seedBase();
    await p.application.create({
      data: { id: "app_erased", serverId: "srv_k27", formId: "form_k27", userId: "u_creator", answers: { [ERASED]: true }, reviewNote: null },
    });
    await p.ticket.create({ data: { id: "t_x", serverId: "srv_k27", creatorId: "u_creator", closeReason: "за да има работа" } });
    const run = await backfill();
    await run({ prisma: p });
    const app = await p.application.findUnique({ where: { id: "app_erased" } });
    expect(app.answers).toEqual({ [ERASED]: true });
    expect(app.reviewNote).toBeNull();
  });

  it("К2.7: стар открит текст, който прилича на шифротекст (iv:tag:hex), пак се запечатва и се връща цял", async () => {
    await seedBase();
    const lookalike = `${"a".repeat(24)}:${"b".repeat(32)}:cc`;
    await p.ticket.create({ data: { id: "t_look", serverId: "srv_k27", creatorId: "u_creator" } });
    await p.ticketMessage.create({
      data: { id: "m_look", ticketId: "t_look", authorId: "u_creator", authorTag: "creator#0", content: lookalike, attachments: [] },
    });
    const run = await backfill();
    await run({ prisma: p });
    expect(await unseal((await readMsg("m_look")).content)).toBe(lookalike);
  });

  it("К2.7: курсор по id — при batch=2 един пуск запечатва и 5-те реда", async () => {
    await seedBase();
    await p.ticket.create({ data: { id: "t_batch", serverId: "srv_k27", creatorId: "u_creator" } });
    for (let i = 1; i <= 5; i++) {
      await p.ticketMessage.create({
        data: { id: `m_b${i}`, ticketId: "t_batch", authorId: "u_creator", authorTag: "creator#0", content: `съобщение ${i}`, attachments: [] },
      });
    }
    const run = await backfill();
    const res = await run({ prisma: p, batch: 2 });
    expect(res.errors).toBe(0);
    expect(res.sealed).toBeGreaterThanOrEqual(5);
    for (let i = 1; i <= 5; i++) expect(await unseal((await readMsg(`m_b${i}`)).content)).toBe(`съобщение ${i}`);
    expect(await run({ prisma: p, batch: 2 })).toMatchObject({ sealed: 0, errors: 0 });
  });

  it("К2.7: не пише текст в лога", async () => {
    await seedLegacy();
    const spies = ["log", "info", "warn", "error", "debug"].map((m) => vi.spyOn(console, m).mockImplementation(() => {}));
    try {
      const run = await backfill();
      await run({ prisma: p });
      const logged = spies.flatMap((s) => s.mock.calls).map((args) => args.map((a) => (typeof a === "string" ? a : JSON.stringify(a))).join(" ")).join("\n");
      expect(logged).not.toContain(CANARY);
      expect(logged).not.toContain("Здравей, имам проблем");
      expect(logged).not.toContain("Отговор две");
    } finally {
      for (const s of spies) s.mockRestore();
    }
  });

  // ─── условният запис: паралелна редакция между четенето и записа ─────────────
  // Подменяме клиента така, че ПРЕДИ първия запис върху модела да се случи редакция през истинската
  // база — точно прозорецът между четенето и записа. Не зависим от начина на четене (findMany/курсор).
  function withEditBeforeFirstWrite(model, editSql) {
    const state = { fired: false, id: null };
    const wrapDelegate = (delegate) => new Proxy(delegate, {
      get(target, prop) {
        const v = target[prop];
        if (prop === "update" || prop === "updateMany") {
          return async (args) => {
            if (!state.fired) {
              state.fired = true;
              state.id = args?.where?.id ?? null;
              await p.$executeRawUnsafe(editSql, state.id);
            }
            return target[prop](args);
          };
        }
        return typeof v === "function" ? v.bind(target) : v;
      },
    });
    const client = new Proxy(p, {
      get(target, prop) {
        if (prop === model) return wrapDelegate(target[model]);
        const v = target[prop];
        return typeof v === "function" ? v.bind(target) : v;
      },
    });
    return { client, state };
  }

  it("К2.7: паралелна редакция на съобщение между четенето и записа не се губи", async () => {
    await seedBase();
    await p.ticket.create({ data: { id: "t_race", serverId: "srv_k27", creatorId: "u_creator" } });
    for (const id of ["m_r1", "m_r2"]) {
      await p.ticketMessage.create({
        data: { id, ticketId: "t_race", authorId: "u_creator", authorTag: "creator#0", content: `старо ${id}`, attachments: [] },
      });
    }
    const EDITED = "редактирано паралелно — не бива да се изгуби";
    const { client, state } = withEditBeforeFirstWrite("ticketMessage", `UPDATE "ticket_messages" SET "content" = '${EDITED}' WHERE "id" = $1`);
    const run = await backfill();
    await run({ prisma: client });
    expect(state.fired, "backfill-ът не е записал през ticketMessage.update/updateMany").toBe(true);
    // Редакцията оцелява, а запечатаното СТАРО съдържание не я е презаписало.
    expect((await readMsg(state.id)).content).toBe(EDITED);
    // Следващият пуск подбира реда и запечатва НОВИЯ текст.
    await run({ prisma: p });
    expect(await unseal((await readMsg(state.id)).content)).toBe(EDITED);
  });

  it("К2.7: паралелна редакция на feedbackComment на тикет не се губи", async () => {
    await seedBase();
    await p.ticket.create({
      data: { id: "t_race2", serverId: "srv_k27", creatorId: "u_creator", closeReason: "стара причина", feedbackComment: "стар коментар" },
    });
    const EDITED = "нов коментар от потребителя";
    const { client, state } = withEditBeforeFirstWrite("ticket", `UPDATE "tickets" SET "feedbackComment" = '${EDITED}' WHERE "id" = $1`);
    const run = await backfill();
    await run({ prisma: client });
    expect(state.fired, "backfill-ът не е записал през ticket.update/updateMany").toBe(true);
    expect((await p.ticket.findUnique({ where: { id: "t_race2" } })).feedbackComment).toBe(EDITED);
    await run({ prisma: p });
    const t = await p.ticket.findUnique({ where: { id: "t_race2" } });
    expect(await unseal(t.feedbackComment)).toBe(EDITED);
    expect(await unseal(t.closeReason)).toBe("стара причина");
  });

  it("К2.7: паралелна редакция на reviewNote на кандидатура не се губи", async () => {
    await seedBase();
    await p.application.create({
      data: { id: "app_race", serverId: "srv_k27", formId: "form_k27", userId: "u_creator", answers: { q: "отговор" }, reviewNote: "стара бележка" },
    });
    const EDITED = "нова бележка на ревюера";
    const { client, state } = withEditBeforeFirstWrite("application", `UPDATE "applications" SET "reviewNote" = '${EDITED}' WHERE "id" = $1`);
    const run = await backfill();
    await run({ prisma: client });
    expect(state.fired, "backfill-ът не е записал през application.update/updateMany").toBe(true);
    expect((await p.application.findUnique({ where: { id: "app_race" } })).reviewNote).toBe(EDITED);
    await run({ prisma: p });
    expect(await unseal((await p.application.findUnique({ where: { id: "app_race" } })).reviewNote)).toBe(EDITED);
  });

  // ─── 3.18.0 поправки: KB3, LG8, VP6 срещу истински Postgres ─────────────────
  // Обвивка на клиента: вижда какво връща всеки findMany и може да действа след него.
  function watchFinds(onFind) {
    const seen = [];
    const wrap = (model, delegate) => new Proxy(delegate, {
      get(target, prop) {
        const v = target[prop];
        if (prop === "findMany") {
          return async (args) => {
            const rows = await target.findMany(args);
            seen.push({ model, ids: rows.map((r) => r.id) });
            if (onFind) await onFind(model, rows);
            return rows;
          };
        }
        return typeof v === "function" ? v.bind(target) : v;
      },
    });
    const client = new Proxy(p, {
      get(target, prop) {
        const v = target[prop];
        if (["ticketMessage", "application", "ticket", "webhook"].includes(prop)) return wrap(prop, v);
        return typeof v === "function" ? v.bind(target) : v;
      },
    });
    return { client, seen, rowsOf: (m) => seen.filter((s) => s.model === m).flatMap((s) => s.ids) };
  }

  it("KB3: изтрит курсорен ред между пакетите → останалите пак се запечатват в същия пуск", async () => {
    await seedBase();
    await p.ticket.create({ data: { id: "t_kb3", serverId: "srv_k27", creatorId: "u_creator" } });
    for (let i = 1; i <= 5; i++) {
      await p.ticketMessage.create({
        data: { id: `m_kb3_${i}`, ticketId: "t_kb3", authorId: "u_creator", authorTag: "creator#0", content: `ред ${i}`, attachments: [] },
      });
    }
    let deleted = null;
    const { client } = watchFinds(async (model, rows) => {
      if (deleted || model !== "ticketMessage" || rows.length < 2) return;
      deleted = rows[rows.length - 1].id; // паралелна чистка трие точно реда на курсора
      await p.$executeRawUnsafe(`DELETE FROM "ticket_messages" WHERE "id" = $1`, deleted);
    });
    const run = await backfill();
    const res = await run({ prisma: client, batch: 2 });
    expect(deleted).toBe("m_kb3_2");
    expect(res.errors).toBe(0);
    for (const i of [3, 4, 5]) expect(await unseal((await readMsg(`m_kb3_${i}`)).content)).toBe(`ред ${i}`);
  });

  it("LG8: заварен открит Webhook.url се шифрова (decryptSafe го връща цял), шифрованият не се пипа", async () => {
    const { encrypt, decryptSafe } = await import("../../lib/crypto.js");
    await seedBase();
    const URL_PLAIN = `https://discord.com/api/webhooks/123456789012345678/${CANARY}`;
    const already = encrypt("https://example.org/вече-шифрован");
    await p.webhook.create({ data: { id: "wh_plain", serverId: "srv_k27", name: "стар", url: URL_PLAIN, createdBy: "u_creator" } });
    await p.webhook.create({ data: { id: "wh_sealed", serverId: "srv_k27", name: "нов", url: already, createdBy: "u_creator" } });
    const run = await backfill();
    const res = await run({ prisma: p });
    expect(res.errors).toBe(0);
    const rows = await p.$queryRaw`SELECT "id","url" FROM "webhooks" ORDER BY "id"`;
    const byId = Object.fromEntries(rows.map((r) => [r.id, r.url]));
    expect(byId.wh_plain).toMatch(/^[0-9a-f]{24}:[0-9a-f]{32}:[0-9a-f]+$/i);
    expect(byId.wh_plain).not.toContain(CANARY);
    expect(decryptSafe(byId.wh_plain)).toBe(URL_PLAIN);
    expect(byId.wh_sealed).toBe(already);
    expect(await run({ prisma: p })).toMatchObject({ sealed: 0, errors: 0 });
  });

  it("VP6: вторият пуск не чете запечатаните редове — Ticket и Webhook 0, TicketMessage само с прикачени файлове", async () => {
    await seedLegacy();
    await p.ticketMessage.create({
      data: { id: "m_noatt", ticketId: "t_k27", authorId: "u_creator", authorTag: "creator#0", content: "без прикачени", attachments: [] },
    });
    await p.ticketMessage.create({
      data: { id: "m_empty", ticketId: "t_k27", authorId: "u_creator", authorTag: "creator#0", content: "", attachments: [] },
    });
    await p.ticket.create({ data: { id: "t_null", serverId: "srv_k27", creatorId: "u_creator" } }); // NULL колони
    await p.webhook.create({ data: { id: "wh_vp6", serverId: "srv_k27", name: "h", url: "https://example.org/h", createdBy: "u_creator" } });
    const run = await backfill();
    await run({ prisma: p });
    const { client, rowsOf } = watchFinds();
    expect(await run({ prisma: client })).toMatchObject({ sealed: 0, errors: 0 });
    expect(rowsOf("ticket"), "NULL/запечатани тикети се четат").toEqual([]);
    expect(rowsOf("webhook"), "шифрованите уебкуки се четат").toEqual([]);
    expect(rowsOf("ticketMessage"), "само редът с прикачени файлове (String[] няма честен филтър)").toEqual(["m_plain"]);
  });
});
