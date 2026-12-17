// backend/src/__tests__/integration/agencyRemoval.integration.test.js
// 3.18.0 — Agency се маха, местата стават отделен безплатен White-label грант (спец:
// docs/AGENCY_REMOVAL_SPEC.md, раздел Б). Срещу ЖИВ Postgres: миграция v65_agency_removal.
//
// Как работи: `migrate deploy` в setup.js вече е приложил v65 (когато я има) — таблицата `agencies`
// и колоните `agencyId` са изчезнали. Затова ВСЕКИ тест първо ВЪЗСТАНОВЯВА състоянието преди v65
// със суров DDL (по модела Agency от схемата преди махането), сее своя сценарий със суров SQL,
// пуска SQL-а на v65 и чете резултата със суров SQL. Суров SQL е нарочно: Prisma клиентът след
// махането няма модел Agency, а преди добавянето не познава grant* колоните.
//
// Докато папката на миграцията не съществува, всеки тест пада с ясно съобщение (базата не се пипа).
import { describe, it, expect, beforeEach, afterAll } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { prisma, resetDb } from "./db.js";

const MIG = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "prisma", "migrations");
const v65Dir = readdirSync(MIG).find((d) => /_v65_agency_removal$/.test(d));
const SQL = v65Dir ? readFileSync(join(MIG, v65Dir, "migration.sql"), "utf8") : null;

const DAY = 86_400;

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

async function runV65() {
  const statements = splitSql(SQL).filter((s) => !/^(BEGIN|COMMIT)$/i.test(s));
  await prisma.$transaction(async (tx) => {
    for (const s of statements) await tx.$executeRawUnsafe(s);
  }, { timeout: 20_000 });
}

// ─── състоянието ПРЕДИ v65 (по Agency от schema.prisma и миграции v27/v40/v47) ─
async function rebuildPreV65() {
  const ddl = [
    `CREATE TABLE IF NOT EXISTS "agencies" (
      "id" TEXT NOT NULL,
      "ownerUserId" TEXT NOT NULL,
      "plan" TEXT NOT NULL,
      "seatLimit" INTEGER NOT NULL,
      "billingInterval" TEXT,
      "planSource" TEXT NOT NULL DEFAULT 'stripe',
      "stripeCustomerId" TEXT,
      "stripeSubscriptionId" TEXT,
      "stripeStatus" TEXT,
      "pastDueSince" TIMESTAMP(3),
      "accessUntil" TIMESTAMP(3),
      "discordEntitlementId" TEXT,
      "discordSkuId" TEXT,
      "active" BOOLEAN NOT NULL DEFAULT false,
      "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updatedAt" TIMESTAMP(3) NOT NULL,
      CONSTRAINT "agencies_pkey" PRIMARY KEY ("id")
    )`,
    `CREATE UNIQUE INDEX IF NOT EXISTS "agencies_stripeCustomerId_key" ON "agencies"("stripeCustomerId")`,
    `CREATE UNIQUE INDEX IF NOT EXISTS "agencies_stripeSubscriptionId_key" ON "agencies"("stripeSubscriptionId")`,
    `CREATE UNIQUE INDEX IF NOT EXISTS "agencies_discordEntitlementId_key" ON "agencies"("discordEntitlementId")`,
    `CREATE INDEX IF NOT EXISTS "agencies_ownerUserId_idx" ON "agencies"("ownerUserId")`,
    `CREATE INDEX IF NOT EXISTS "agencies_accessUntil_idx" ON "agencies"("accessUntil")`,
    `ALTER TABLE "servers" ADD COLUMN IF NOT EXISTS "agencyId" TEXT`,
    `CREATE INDEX IF NOT EXISTS "servers_agencyId_idx" ON "servers"("agencyId")`,
    `DO $$ BEGIN
       IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'servers_agencyId_fkey') THEN
         ALTER TABLE "servers" ADD CONSTRAINT "servers_agencyId_fkey"
           FOREIGN KEY ("agencyId") REFERENCES "agencies"("id") ON DELETE SET NULL ON UPDATE CASCADE;
       END IF;
     END $$`,
    `ALTER TABLE "payment_logs" ADD COLUMN IF NOT EXISTS "agencyId" TEXT`,
    `CREATE INDEX IF NOT EXISTS "payment_logs_agencyId_idx" ON "payment_logs"("agencyId")`,
    `DO $$ BEGIN
       IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'payment_logs_agencyId_fkey') THEN
         ALTER TABLE "payment_logs" ADD CONSTRAINT "payment_logs_agencyId_fkey"
           FOREIGN KEY ("agencyId") REFERENCES "agencies"("id") ON DELETE CASCADE ON UPDATE CASCADE;
       END IF;
     END $$`,
    `ALTER TABLE "servers" DROP COLUMN IF EXISTS "grantPlan"`,
    `ALTER TABLE "servers" DROP COLUMN IF EXISTS "grantUntil"`,
    `ALTER TABLE "servers" DROP COLUMN IF EXISTS "grantReason"`,
    `ALTER TABLE "servers" DROP COLUMN IF EXISTS "grantRef"`,
  ];
  for (const stmt of ddl) await prisma.$executeRawUnsafe(stmt);
}

// ─── сеене (суров SQL; `days` е спрямо NOW() на базата, null → NULL) ──────────
const insertAgency = ({ id, active, planSource = "stripe", plan = "agency5", sub = null, days = null }) =>
  prisma.$executeRaw`
    INSERT INTO "agencies" ("id","ownerUserId","plan","seatLimit","planSource","stripeSubscriptionId","active","accessUntil","updatedAt")
    VALUES (${id}, ${"owner_" + id}, ${plan}, ${plan === "agency10" ? 10 : 5}, ${planSource}, ${sub}, ${active},
            NOW() + (${days}::int * INTERVAL '1 day'), NOW())`;

const insertServer = ({
  id, agencyId = null, isPremium = false, plan = "free", gracePlan = null, planSource = null,
  discordEntitlementId = null, accessDays = null, archiveRetentionDays = 30,
}) => prisma.$executeRaw`
    INSERT INTO "servers" ("id","name","ownerId","updatedAt","agencyId","isPremium","plan","gracePlan","planSource",
                           "discordEntitlementId","accessUntil","archiveRetentionDays")
    VALUES (${id}, 'Тестов сървър', 'owner_1', NOW(), ${agencyId}, ${isPremium}, ${plan}, ${gracePlan}, ${planSource},
            ${discordEntitlementId}, NOW() + (${accessDays}::int * INTERVAL '1 day'), ${archiveRetentionDays})`;

// Само собствените колони — работи и ПРЕДИ миграцията (grant* още ги няма). Нарочно не е `SELECT *`:
// Postgres отказва кеширан план, чийто набор колони се е променил между две заявки.
const readOwn = async (id) => (await prisma.$queryRaw`
  SELECT "isPremium","plan","planSource","discordEntitlementId","accessUntil","gracePlan","archiveRetentionDays"
  FROM "servers" WHERE "id" = ${id}`)[0];

const readServer = async (id) => (await prisma.$queryRaw`
  SELECT "isPremium","plan","planSource","discordEntitlementId","accessUntil","gracePlan","archiveRetentionDays",
         "grantPlan","grantUntil","grantReason","grantRef"
  FROM "servers" WHERE "id" = ${id}`)[0];

// Секунди от NOW() до grantUntil — в SQL, за да е независимо от часовата зона и от часовника на Node.
const grantSecondsAhead = async (id) =>
  (await prisma.$queryRaw`SELECT EXTRACT(EPOCH FROM ("grantUntil" - NOW()))::float8 AS s FROM "servers" WHERE "id" = ${id}`)[0].s;

const columnExists = async (table, column) =>
  (await prisma.$queryRaw`SELECT COUNT(*)::int AS n FROM information_schema.columns
                          WHERE table_schema = 'public' AND table_name = ${table} AND column_name = ${column}`)[0].n === 1;

beforeEach(async () => {
  expect(v65Dir, "липсва prisma/migrations/20261221000000_v65_agency_removal/ (функцията още не е написана)").toBeDefined();
  await rebuildPreV65();
  await resetDb();
});

afterAll(async () => {
  // Връщаме базата в състоянието СЛЕД v65, за да не счупим останалите интеграционни файлове.
  if (SQL) await runV65();
  await prisma.$disconnect();
});

describe("Б1: нови колони за гранта", () => {
  it("Б1: servers получава nullable grantPlan, grantUntil, grantReason и grantRef", async () => {
    await runV65();
    const cols = await prisma.$queryRaw`
      SELECT column_name, data_type, is_nullable FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'servers' AND column_name IN ('grantPlan','grantUntil','grantReason','grantRef')
      ORDER BY column_name`;
    expect(cols).toEqual([
      { column_name: "grantPlan", data_type: "text", is_nullable: "YES" },
      { column_name: "grantReason", data_type: "text", is_nullable: "YES" },
      { column_name: "grantRef", data_type: "text", is_nullable: "YES" },
      { column_name: "grantUntil", data_type: "timestamp without time zone", is_nullable: "YES" },
    ]);
  });
});

describe("Б2: грант за сървър в жива агенция", () => {
  it("Б2: платено до след 200 дни (Stripe) → grantUntil е точно това платено-до", async () => {
    await insertAgency({ id: "ag_long", active: true, sub: "sub_long", days: 200 });
    await insertServer({ id: "s_long", agencyId: "ag_long" });
    const [{ at }] = await prisma.$queryRaw`SELECT "accessUntil" AS at FROM "agencies" WHERE "id" = 'ag_long'`;
    await runV65();
    const s = await readServer("s_long");
    expect(s.grantPlan).toBe("whitelabel");
    expect(s.grantUntil).toEqual(at);
  });

  it("Б2: платено до само след 5 дни → grantUntil е поне 30 дни от сега", async () => {
    await insertAgency({ id: "ag_short", active: true, sub: "sub_short", days: 5 });
    await insertServer({ id: "s_short", agencyId: "ag_short" });
    await runV65();
    const secs = await grantSecondsAhead("s_short");
    expect(secs).toBeGreaterThan(30 * DAY - 120);
    expect(secs).toBeLessThan(30 * DAY + 120);
  });

  it("Б2: ръчна (подарена) агенция без платено-до → 30 дни от сега", async () => {
    await insertAgency({ id: "ag_manual", active: true, planSource: "manual", days: null });
    await insertServer({ id: "s_manual", agencyId: "ag_manual" });
    await runV65();
    const secs = await grantSecondsAhead("s_manual");
    expect(secs).toBeGreaterThan(30 * DAY - 120);
    expect(secs).toBeLessThan(30 * DAY + 120);
  });

  it("Б2: агенция с active=false, но платено-до в бъдещето, още е жива → има грант", async () => {
    await insertAgency({ id: "ag_paid_inactive", active: false, sub: "sub_pi", days: 10 });
    await insertServer({ id: "s_pi", agencyId: "ag_paid_inactive" });
    await runV65();
    const s = await readServer("s_pi");
    expect(s.grantPlan).toBe("whitelabel");
    expect(await grantSecondsAhead("s_pi")).toBeGreaterThan(30 * DAY - 120);
  });

  it("Б2: причината на гранта е agency_ended", async () => {
    await insertAgency({ id: "ag_r", active: true, sub: "sub_r", days: 40 });
    await insertServer({ id: "s_r", agencyId: "ag_r" });
    await runV65();
    expect((await readServer("s_r")).grantReason).toBe("agency_ended");
  });

  it("Б2: grantRef е stripeSubscriptionId на агенцията", async () => {
    await insertAgency({ id: "ag_ref", active: true, sub: "sub_ref_123", days: 40 });
    await insertServer({ id: "s_ref", agencyId: "ag_ref" });
    await runV65();
    expect((await readServer("s_ref")).grantRef).toBe("sub_ref_123");
  });

  it("Б2: за ръчна агенция grantRef е NULL", async () => {
    await insertAgency({ id: "ag_mref", active: true, planSource: "manual" });
    await insertServer({ id: "s_mref", agencyId: "ag_mref" });
    await runV65();
    const s = await readServer("s_mref");
    expect(s.grantPlan).toBe("whitelabel");
    expect(s.grantRef).toBeNull();
  });

  it("Б2: isPremium става true, дори да е бил false след тих провал на синхрона", async () => {
    await insertAgency({ id: "ag_p", active: true, sub: "sub_p", days: 40 });
    await insertServer({ id: "s_p", agencyId: "ag_p", isPremium: false });
    await runV65();
    const s = await readServer("s_p");
    expect(s.grantPlan).toBe("whitelabel");
    expect(s.isPremium).toBe(true);
  });

  it("Б2: сървър без агенция не получава грант и не става платен", async () => {
    await insertAgency({ id: "ag_other", active: true, sub: "sub_o", days: 40 });
    await insertServer({ id: "s_plain", agencyId: null });
    await runV65();
    const s = await readServer("s_plain");
    expect(s.grantPlan).toBeNull();
    expect(s.grantUntil).toBeNull();
    expect(s.grantReason).toBeNull();
    expect(s.grantRef).toBeNull();
    expect(s.isPremium).toBe(false);
  });
});

describe("Б3: собствените колони на сървъра не се пипат", () => {
  it("Б3: сървър с място и собствен Discord Premium запазва plan, planSource, discordEntitlementId, accessUntil, gracePlan и archiveRetentionDays", async () => {
    await insertAgency({ id: "ag_own", active: true, sub: "sub_own", days: 60 });
    await insertServer({
      id: "s_own", agencyId: "ag_own", isPremium: true, plan: "premium", planSource: "discord",
      discordEntitlementId: "ent_own_1", accessDays: 3, gracePlan: "premium", archiveRetentionDays: 90,
    });
    const keep = ["plan", "planSource", "discordEntitlementId", "accessUntil", "gracePlan", "archiveRetentionDays"];
    const before = await readOwn("s_own");
    await runV65();
    const after = await readServer("s_own");
    expect(after.grantPlan).toBe("whitelabel"); // без това тестът би минал и без миграция
    for (const k of keep) expect(after[k], k).toEqual(before[k]);
  });
});

describe("Б4: мъртва агенция не дава грант", () => {
  it("Б4: неактивна агенция с платено-до в миналото → без грант", async () => {
    await insertAgency({ id: "ag_dead_past", active: false, sub: "sub_dp", days: -3 });
    await insertServer({ id: "s_dp", agencyId: "ag_dead_past" });
    await runV65();
    const s = await readServer("s_dp");
    expect(s.grantPlan).toBeNull();
    expect(s.grantUntil).toBeNull();
  });

  it("Б4: неактивна агенция без платено-до → без грант", async () => {
    await insertAgency({ id: "ag_dead_null", active: false, planSource: "manual", days: null });
    await insertServer({ id: "s_dn", agencyId: "ag_dead_null" });
    await runV65();
    const s = await readServer("s_dn");
    expect(s.grantPlan).toBeNull();
    expect(s.grantUntil).toBeNull();
  });

  it("Б4: сървър в мъртва агенция не получава isPremium=true", async () => {
    await insertAgency({ id: "ag_dead_p", active: false, sub: "sub_dd", days: -3 });
    await insertServer({ id: "s_dd", agencyId: "ag_dead_p", isPremium: false });
    await runV65();
    expect((await readServer("s_dd")).isPremium).toBe(false);
  });
});

describe("Б5: остатъчни agency5/agency10", () => {
  it("Б5: plan 'agency5' и 'agency10' стават 'whitelabel'", async () => {
    await insertServer({ id: "s_a5", plan: "agency5", isPremium: true });
    await insertServer({ id: "s_a10", plan: "agency10", isPremium: true });
    await runV65();
    expect((await readServer("s_a5")).plan).toBe("whitelabel");
    expect((await readServer("s_a10")).plan).toBe("whitelabel");
  });

  it("Б5: gracePlan 'agency5' и 'agency10' стават 'whitelabel'", async () => {
    await insertServer({ id: "s_g5", gracePlan: "agency5" });
    await insertServer({ id: "s_g10", gracePlan: "agency10" });
    await runV65();
    expect((await readServer("s_g5")).gracePlan).toBe("whitelabel");
    expect((await readServer("s_g10")).gracePlan).toBe("whitelabel");
  });

  it("Б5: обикновените plan и gracePlan (premium) не се променят", async () => {
    await insertServer({ id: "s_prem", plan: "premium", gracePlan: "premium", isPremium: true });
    await runV65();
    const s = await readServer("s_prem");
    expect(s.plan).toBe("premium");
    expect(s.gracePlan).toBe("premium");
  });
});

describe("Б6: одит за преместените сървъри", () => {
  async function seedTwoMovedOneDead() {
    await insertAgency({ id: "ag_live", active: true, sub: "sub_live", days: 90, plan: "agency10" });
    await insertAgency({ id: "ag_dead", active: false, sub: "sub_dead", days: -5 });
    await insertServer({ id: "s_m1", agencyId: "ag_live" });
    await insertServer({ id: "s_m2", agencyId: "ag_live" });
    await insertServer({ id: "s_nm", agencyId: "ag_dead" });
  }

  it("Б6: по един ред AGENCY_SEAT_MOVED за всеки преместен сървър и нито един за сървъра в мъртвата агенция", async () => {
    await seedTwoMovedOneDead();
    await runV65();
    const rows = await prisma.$queryRaw`SELECT "serverId" FROM "audit_logs" WHERE "action" = 'AGENCY_SEAT_MOVED' ORDER BY "serverId"`;
    expect(rows.map((r) => r.serverId)).toEqual(["s_m1", "s_m2"]);
  });

  it("Б6: редът е със actorTag SYSTEM_MIGRATION и targetId = id на сървъра", async () => {
    await seedTwoMovedOneDead();
    await runV65();
    const [row] = await prisma.$queryRaw`SELECT "serverId","targetId","actorTag" FROM "audit_logs" WHERE "action" = 'AGENCY_SEAT_MOVED' AND "serverId" = 's_m1'`;
    expect(row).toEqual({ serverId: "s_m1", targetId: "s_m1", actorTag: "SYSTEM_MIGRATION" });
  });

  it("Б6: metadata носи agencyId, agencyPlan и agencySource", async () => {
    await seedTwoMovedOneDead();
    await runV65();
    const [row] = await prisma.$queryRaw`SELECT "metadata" FROM "audit_logs" WHERE "action" = 'AGENCY_SEAT_MOVED' AND "serverId" = 's_m1'`;
    expect(row.metadata).toMatchObject({ agencyId: "ag_live", agencyPlan: "agency10", agencySource: "stripe" });
  });

  it("Б6: metadata.grantUntil е същата дата като grantUntil на сървъра", async () => {
    await seedTwoMovedOneDead();
    await runV65();
    const [row] = await prisma.$queryRaw`
      SELECT (a."metadata"->>'grantUntil')::timestamp = s."grantUntil" AS same
      FROM "audit_logs" a JOIN "servers" s ON s."id" = a."serverId"
      WHERE a."action" = 'AGENCY_SEAT_MOVED' AND a."serverId" = 's_m1'`;
    expect(row.same).toBe(true);
  });
});

describe("Б7: платежни записи на агенциите", () => {
  async function seedPayments() {
    await insertAgency({ id: "ag_pay", active: true, sub: "sub_pay", days: 40 });
    await insertServer({ id: "s_pay" });
    await prisma.$executeRaw`INSERT INTO "payment_logs" ("id","agencyId","stripeInvoiceId","amount","status") VALUES ('pl_ag1', 'ag_pay', 'in_ag1', 3999, 'paid')`;
    await prisma.$executeRaw`INSERT INTO "payment_logs" ("id","agencyId","stripeInvoiceId","amount","status") VALUES ('pl_ag2', 'ag_pay', 'in_ag2', 3999, 'paid')`;
    await prisma.$executeRaw`INSERT INTO "payment_logs" ("id","serverId","stripeInvoiceId","amount","status") VALUES ('pl_srv', 's_pay', 'in_srv', 999, 'paid')`;
  }

  it("Б7: редовете с agencyId се трият", async () => {
    await seedPayments();
    await runV65();
    const rows = await prisma.$queryRaw`SELECT "id" FROM "payment_logs" WHERE "id" IN ('pl_ag1','pl_ag2')`;
    expect(rows).toEqual([]);
  });

  it("Б7: плащанията на сървър се запазват", async () => {
    await seedPayments();
    await runV65();
    const rows = await prisma.$queryRaw`SELECT "id","serverId","amount" FROM "payment_logs"`;
    expect(rows).toEqual([{ id: "pl_srv", serverId: "s_pay", amount: 999 }]);
  });

  it("Б7: колоната payment_logs.agencyId е махната", async () => {
    await seedPayments();
    await runV65();
    expect(await columnExists("payment_logs", "agencyId")).toBe(false);
  });
});

describe("Б8: връзката и таблицата на агенциите изчезват", () => {
  it("Б8: колоната servers.agencyId е махната", async () => {
    await insertAgency({ id: "ag_c", active: true, sub: "sub_c", days: 40 });
    await insertServer({ id: "s_c", agencyId: "ag_c" });
    await runV65();
    expect(await columnExists("servers", "agencyId")).toBe(false);
  });

  it("Б8: таблицата agencies е махната", async () => {
    await insertAgency({ id: "ag_t", active: true, sub: "sub_t", days: 40 });
    await runV65();
    const [{ reg }] = await prisma.$queryRaw`SELECT to_regclass('public.agencies')::text AS reg`;
    expect(reg).toBeNull();
  });
});

describe("Б9: одитът не се трие", () => {
  it("Б9: съществуващите audit_logs редове, вкл. WITHDRAWAL_CONSENT, остават непокътнати", async () => {
    await insertAgency({ id: "ag_aud", active: true, sub: "sub_aud", days: 40 });
    await insertServer({ id: "s_aud", agencyId: "ag_aud" });
    await prisma.$executeRaw`
      INSERT INTO "audit_logs" ("id","serverId","actorTag","action","targetId","metadata")
      VALUES ('al_consent', NULL, 'user_consent', 'WITHDRAWAL_CONSENT', 'ag_aud', '{"kind":"agency"}'::jsonb)`;
    await prisma.$executeRaw`
      INSERT INTO "audit_logs" ("id","serverId","actorTag","action","targetId","metadata")
      VALUES ('al_other', 's_aud', 'SYSTEM', 'TICKET_CLOSED', 't_1', '{"n":1}'::jsonb)`;
    await runV65();
    const rows = await prisma.$queryRaw`
      SELECT "id","serverId","actorTag","action","targetId","metadata" FROM "audit_logs"
      WHERE "id" IN ('al_consent','al_other') ORDER BY "id"`;
    expect(rows).toEqual([
      { id: "al_consent", serverId: null, actorTag: "user_consent", action: "WITHDRAWAL_CONSENT", targetId: "ag_aud", metadata: { kind: "agency" } },
      { id: "al_other", serverId: "s_aud", actorTag: "SYSTEM", action: "TICKET_CLOSED", targetId: "t_1", metadata: { n: 1 } },
    ]);
  });
});

describe("Б10: повторно пускане", () => {
  it("Б10: вторият пуск на SQL-а не пада", async () => {
    await insertAgency({ id: "ag_twice", active: true, sub: "sub_twice", days: 40 });
    await insertServer({ id: "s_twice", agencyId: "ag_twice" });
    await runV65();
    await expect(runV65()).resolves.toBeUndefined();
  });

  it("Б10: вторият пуск не губи гранта и не дублира одита", async () => {
    await insertAgency({ id: "ag_twice2", active: true, sub: "sub_twice2", days: 40 });
    await insertServer({ id: "s_twice2", agencyId: "ag_twice2" });
    await runV65();
    const first = await readServer("s_twice2");
    await runV65();
    const second = await readServer("s_twice2");
    expect(second.grantPlan).toBe("whitelabel");
    expect(second.grantUntil).toEqual(first.grantUntil);
    const [{ n }] = await prisma.$queryRaw`SELECT COUNT(*)::int AS n FROM "audit_logs" WHERE "action" = 'AGENCY_SEAT_MOVED'`;
    expect(n).toBe(1);
  });
});
