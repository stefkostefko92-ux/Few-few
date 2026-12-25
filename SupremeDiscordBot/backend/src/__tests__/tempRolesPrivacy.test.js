// backend/src/__tests__/tempRolesPrivacy.test.js
// 3.20.0 (ВР4.3, ВР6) — временни роли и личните данни: снимка, износ, изтриване, ретенция, текстовете.
import { describe, it, expect, vi, beforeEach } from "vitest";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import express from "express";
import request from "supertest";
import { createPrismaMock } from "./testUtils/prismaMock.js";

process.env.API_SECRET = "test-bot-secret";
const prismaMock = createPrismaMock();
vi.mock("../lib/prisma.js", () => ({ prisma: prismaMock }));

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
const read = (p) => readFileSync(join(ROOT, p), "utf8");
const flat = (s) => s.replace(/\n>? ?/g, " ").replace(/\{" "\}/g, " ").replace(/[*_`]/g, "").replace(/\s+/g, " ");
const SID = "111111111111111111", USER = "222222222222222222", TEMP = "333333333333333333", KEEP = "444444444444444444";

beforeEach(() => vi.clearAllMocks());

describe("ВР4.3 — снимката на ролите не прави временната роля постоянна", () => {
  it("временните роли не влизат в снимката при напускане", async () => {
    const { default: botRouter } = await import("../routes/bot.js");
    const a = express();
    a.use(express.json());
    a.use("/api/bot", botRouter);
    prismaMock.server.findUnique.mockResolvedValue({ stickyRolesEnabled: true });
    prismaMock.tempRole.findMany.mockResolvedValue([{ roleId: TEMP }]);
    prismaMock.memberRoleSnapshot.upsert.mockResolvedValue({});
    const res = await request(a).post(`/api/bot/member-roles/${SID}/${USER}`).set("x-bot-secret", "test-bot-secret").send({ roleIds: [TEMP, KEEP] });
    expect(res.status).toBe(200);
    expect(prismaMock.tempRole.findMany.mock.calls[0][0].where).toEqual({ serverId: SID, userId: USER });
    expect(prismaMock.memberRoleSnapshot.upsert.mock.calls[0][0].create.roleIds).toEqual([KEEP]);
  });

  it("купената завинаги роля влиза в снимката, дори да е дадена и като временна (ВР3.6)", async () => {
    const { default: botRouter } = await import("../routes/bot.js");
    const a = express();
    a.use(express.json());
    a.use("/api/bot", botRouter);
    prismaMock.server.findUnique.mockResolvedValue({ stickyRolesEnabled: true });
    prismaMock.tempRole.findMany.mockResolvedValue([{ roleId: TEMP }]);
    prismaMock.shopPurchase.findMany.mockResolvedValue([{ roleId: TEMP }]);
    prismaMock.memberRoleSnapshot.upsert.mockResolvedValue({});
    await request(a).post(`/api/bot/member-roles/${SID}/${USER}`).set("x-bot-secret", "test-bot-secret").send({ roleIds: [TEMP, KEEP] });
    expect(prismaMock.shopPurchase.findMany.mock.calls.at(-1)[0].where).toEqual({ serverId: SID, userId: USER, itemType: "ROLE", roleId: { in: [TEMP] }, revokedAt: null, expiresAt: null });
    expect(prismaMock.memberRoleSnapshot.upsert.mock.calls.at(-1)[0].create.roleIds).toEqual([TEMP, KEEP]);
  });
});

describe("ВР6.1 — какво пазим за човека", () => {
  it("/privacy info брои временните роли", async () => {
    const { summarizeDiscordUser } = await import("../lib/dsr.js");
    prismaMock.user.findUnique.mockResolvedValue(null);
    prismaMock.tempRole.count.mockResolvedValue(3);
    expect((await summarizeDiscordUser(USER)).counts.tempRoles).toBe(3);
    expect(prismaMock.tempRole.count).toHaveBeenCalledWith({ where: { userId: USER } });
  });

  it("износът носи своите роли и дадените от човека — без ID-то на получателя", () => {
    const src = read("backend/src/routes/gdpr.js");
    expect(src).toMatch(/temporary_roles:/);
    expect(src).toMatch(/temporary_roles_granted:/);
    const granted = src.slice(src.indexOf("grantedById: userId"));
    const select = granted.slice(0, granted.indexOf("}", granted.indexOf("select:")));
    expect(select).toContain("roleId: true");
    expect(select).not.toContain("userId: true");
  });

  it("админ конзолата и ботът показват бройката", () => {
    expect(read("frontend/src/pages/AdminOpsTabs.jsx")).toMatch(/c\.tempRoles/);
    expect(read("bot/src/commands/privacy.js")).toMatch(/c\.tempRoles/);
  });
});

describe("ВР6.3 — ретенция", () => {
  const src = read("backend/src/jobs/dataRetention.js");
  it("роля, която не може да се махне, стои най-много 30 дни след срока", () => {
    expect(src).toMatch(/tempRole\.deleteMany\(\{\s*where: \{ expiresAt: \{ lt: /);
  });
  it("сървър без бот: редовете се чистят с останалите данни", () => {
    expect(src).toMatch(/prisma\.tempRole\.deleteMany\(\{ where: \{ serverId \} \}\)/);
  });
});

describe("ВР6.4 — текстовете казват каквото прави кодът", () => {
  it("регистърът има дейност 24 със срока и правата", () => {
    const ropa = read("legal/ROPA.md");
    const a = flat(ropa.slice(ropa.indexOf("## Processing Activity 24")));
    expect(a).toMatch(/Temporary roles/i);
    expect(a).toMatch(/TempRole/);
    expect(a).toMatch(/30 days/);
    expect(a).toMatch(/Article 6\(1\)\(f\)/);
  });
  it("политиката и таблицата с данните ги изброяват", () => {
    const p = flat(read("frontend/src/pages/PrivacyPage.jsx"));
    expect(p).toMatch(/Temporary roles/);
    expect(p).toMatch(/30 days after (?:it was due to end|its end)/);
  });
  it("отговорите за прегледа в Discord и коментарът в кода описват новата употреба на GuildMembers", () => {
    const doc = read("docs/DISCORD_VERIFICATION.md");
    const s = flat(doc.slice(doc.indexOf("### 3.2 Server Members"), doc.indexOf("### 3.3")));
    expect(s).toMatch(/Temporary roles/);
    expect(s).toMatch(/Items 1–6/);
    const idx = read("bot/src/index.js");
    const comment = idx.slice(idx.indexOf("GUILD_MEMBER_ADD/UPDATE/REMOVE"), idx.indexOf("GatewayIntentBits.GuildMembers"));
    expect(comment).toMatch(/временн/);
  });
});
