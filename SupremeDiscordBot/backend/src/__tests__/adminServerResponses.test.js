// backend/src/__tests__/adminServerResponses.test.js
// К3 (C4) на docs/AGENCY_REMOVAL_SPEC.md — админските отговори не носят тайни.
//
// ДЕФЕКТЪТ: `GET /api/admin/servers/:id` връща `adminServerView(server)` (без тайни, с адрес на
// иконата), но `PATCH …/premium`, `PATCH …/plan` и `PATCH /servers/:id` връщаха суровия ред от
// `prisma.server.update` — с белия токен на бота (шифротекст), Stripe клиента/абонамента и
// `grantRef` (Stripe абонамента на бившата агенция). Един изглед, три врати.
//
// Тестът ИЗПЪЛНЯВА трите маршрута с мокната Prisma и гледа тялото на отговора; статичният гейт
// (К3.2) хваща четвърта врата, която пак връща сурово. Канарчетата се сглобяват в runtime.
import { describe, it, expect, vi, beforeEach } from "vitest";
import express from "express";
import request from "supertest";
import { readFileSync, readdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { createPrismaMock } from "./testUtils/prismaMock.js";

const prismaMock = createPrismaMock();
vi.mock("../lib/prisma.js", () => ({ prisma: prismaMock }));
vi.mock("../middleware/mfa.js", () => ({
  requireMfa: (_req, _res, next) => next(),
  requireFreshMfa: () => (_req, _res, next) => next(),
}));
vi.mock("../middleware/auth.js", () => ({
  requireAuth: (_req, _res, next) => next(),
  loadUser: (req, _res, next) => { req.user = { id: "admin1", username: "admin", globalRole: "MAIN_OWNER" }; next(); },
  requireSuperUser: (_req, _res, next) => next(),
  requireMainOwner: (_req, _res, next) => next(),
}));

const adminRouter = (await import("../routes/admin.js")).default;

function buildApp() {
  const app = express();
  app.use(express.json());
  app.use("/api/admin", adminRouter);
  return app;
}

const GUILD = "123456789012345678";
const ICON_HASH = "0123456789abcdef0123456789abcdef";
const ICON_URL = `https://cdn.discordapp.com/icons/${GUILD}/${ICON_HASH}.png?size=128`;

// Канарчета: не изглеждат като истински тайни (secret-scan), но са уникални в сериализирания изход.
const CAN = {
  token: ["CANARY", "bottoken", "k3a"].join("-"),
  customer: ["CANARY", "stripecustomer", "k3b"].join("-"),
  subscription: ["CANARY", "stripesub", "k3c"].join("-"),
  grantRef: ["CANARY", "grantref", "k3d"].join("-"),
};

/** Суров ред, какъвто го връща `prisma.server.update` — с всички тайни. */
function dirtyRow(over = {}) {
  return {
    id: GUILD,
    name: "Guild",
    icon: ICON_HASH,
    isPremium: true,
    plan: "premium",
    planSource: "manual",
    customBotToken: CAN.token,
    customBotName: "Моят бот",
    stripeCustomerId: CAN.customer,
    stripeSubscriptionId: CAN.subscription,
    grantPlan: "whitelabel",
    grantUntil: new Date("2027-01-15T00:00:00Z"),
    grantReason: "agency_ended",
    grantRef: CAN.grantRef,
    ...over,
  };
}

/** Чист ред преди промяната: без активен абонамент, та гейтовете на маршрутите да минат. */
const before = () => ({
  id: GUILD, name: "Guild", icon: ICON_HASH, plan: "free", planSource: null,
  isPremium: false, stripeStatus: null, premiumSince: null, grantPlan: null, grantUntil: null,
});

function expectClean(body) {
  const out = JSON.stringify(body);
  for (const [k, v] of Object.entries(CAN)) expect(out, `канарчето ${k} изтича в отговора`).not.toContain(v);
  for (const key of ["customBotToken", "stripeCustomerId", "stripeSubscriptionId", "grantRef"]) {
    expect(body, `ключът ${key} не бива да присъства`).not.toHaveProperty(key);
  }
}

beforeEach(() => {
  vi.resetAllMocks();
  prismaMock.$transaction.mockImplementation(async (arg) => (typeof arg === "function" ? arg(prismaMock) : Promise.all(arg)));
  prismaMock.$executeRaw.mockResolvedValue(0);
  prismaMock.$queryRaw.mockResolvedValue([]);
  prismaMock.server.findUnique.mockResolvedValue(before());
  prismaMock.server.update.mockResolvedValue(dirtyRow());
});

describe("К3.1 — PATCH на админ маршрутите връща adminServerView, не сурови редове", () => {
  it("PATCH /servers/:id/premium — без белия токен, Stripe полетата и grantRef", async () => {
    const res = await request(buildApp())
      .patch(`/api/admin/servers/${GUILD}/premium`)
      .send({ enabled: true, reason: "partner gift" });
    expect(res.status).toBe(200);
    expectClean(res.body);
    // Безвредните полета остават — изгледът не е празен.
    expect(res.body).toMatchObject({ id: GUILD, plan: "premium", grantPlan: "whitelabel" });
  });

  it("PATCH /servers/:id/plan — без белия токен, Stripe полетата и grantRef", async () => {
    const res = await request(buildApp())
      .patch(`/api/admin/servers/${GUILD}/plan`)
      .send({ plan: "premium", reason: "partner gift" });
    expect(res.status).toBe(200);
    expectClean(res.body);
    expect(res.body).toMatchObject({ id: GUILD });
  });

  it("PATCH /servers/:id/plan до free (другият клон на записа) — също чист", async () => {
    prismaMock.server.findUnique.mockResolvedValue({ ...before(), plan: "premium", planSource: "manual", isPremium: true, stripeStatus: "manual" });
    prismaMock.server.update.mockResolvedValue(dirtyRow({ plan: "free", isPremium: false }));
    const res = await request(buildApp())
      .patch(`/api/admin/servers/${GUILD}/plan`)
      .send({ plan: "free", reason: "end of gift" });
    expect(res.status).toBe(200);
    expectClean(res.body);
  });

  it("PATCH /servers/:id — без белия токен, Stripe полетата и grantRef", async () => {
    const res = await request(buildApp())
      .patch(`/api/admin/servers/${GUILD}`)
      .send({ name: "Ново име" });
    expect(res.status).toBe(200);
    expectClean(res.body);
    expect(res.body).toMatchObject({ id: GUILD });
  });

  it("иконата във всеки PATCH е готов адрес в същия формат като в GET /servers/:id", async () => {
    // Еталонът е самият GET — „един изглед, три врати“, не копие на формата.
    prismaMock.server.findUnique.mockResolvedValue({ ...before(), icon: ICON_HASH });
    const get = await request(buildApp()).get(`/api/admin/servers/${GUILD}`);
    expect(get.status).toBe(200);
    expect(get.body.icon).toBe(ICON_URL);

    for (const [path, body] of [
      [`/api/admin/servers/${GUILD}/premium`, { enabled: true }],
      [`/api/admin/servers/${GUILD}/plan`, { plan: "premium" }],
      [`/api/admin/servers/${GUILD}`, { name: "Х" }],
    ]) {
      const res = await request(buildApp()).patch(path).send(body);
      expect(res.status, path).toBe(200);
      expect(res.body.icon, `${path}: иконата е хеш, не адрес`).toBe(get.body.icon);
    }
  });
});

// ─── К3.2 — статичен гейт ───────────────────────────────────────────────────

const ROUTES = join(dirname(fileURLToPath(import.meta.url)), "..", "routes");

function stripComments(src) {
  return src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
}

/**
 * Маршрути, които връщат с `res.json` сурово нещо, получено от `<x>.server.update(...)`
 * (директно, през променлива или през деструктуриране) без `adminServerView`.
 */
function rawServerRowResponses(src) {
  const chunks = stripComments(src).split(/^(?=router\.(?:get|post|put|patch|delete)\()/m);
  const bad = [];
  let updates = 0;
  for (const chunk of chunks) {
    const head = chunk.split("\n", 1)[0];
    const tainted = new Set();
    for (const m of chunk.matchAll(/\b(\w+)\s*=\s*await\s+\w+\.server\.update\(/g)) { tainted.add(m[1]); updates++; }
    for (const m of chunk.matchAll(/\bres\.json\(\s*await\s+\w+\.server\.update\(/g)) { updates++; bad.push(head); }
    for (const m of chunk.matchAll(/\.\.\.(\w+)\s*\}\s*=\s*(\w+)\s*;/g)) if (tainted.has(m[2])) tainted.add(m[1]);
    for (const name of tainted) {
      const re = new RegExp(`res\\.json\\(\\s*(?:\\{\\s*\\.\\.\\.\\s*)?${name}\\b(?!\\s*\\.)`);
      if (re.test(chunk)) bad.push(head);
    }
  }
  return { bad: [...new Set(bad)], updates };
}

describe("К3.2 — статичен гейт: няма res.json(<ред от server.update>) без adminServerView", () => {
  it("детекторът хваща сурова врата и пропуска чистата (не е сляп)", () => {
    const dirty = `router.patch("/x", async (req, res) => {\n  const updated = await prisma.server.update({});\n  res.json(updated);\n});`;
    const dirtyDestructured = `router.patch("/x", async (req, res) => {\n  const updated = await prisma.server.update({});\n  const { customBotToken: _t, ...safe } = updated;\n  res.json(safe);\n});`;
    const clean = `router.patch("/x", async (req, res) => {\n  const updated = await prisma.server.update({});\n  res.json(adminServerView(updated));\n});`;
    expect(rawServerRowResponses(dirty).bad).toHaveLength(1);
    expect(rawServerRowResponses(dirtyDestructured).bad).toHaveLength(1);
    expect(rawServerRowResponses(clean).bad).toEqual([]);
  });

  it("нито един routes/admin*.js не връща суров ред на сървър", () => {
    const files = readdirSync(ROUTES).filter((f) => /^admin.*\.js$/.test(f));
    expect(files, "няма admin*.js — гейтът е сляп").toContain("admin.js");
    const offenders = [];
    let updates = 0;
    for (const f of files) {
      const r = rawServerRowResponses(readFileSync(join(ROUTES, f), "utf8"));
      updates += r.updates;
      for (const h of r.bad) offenders.push(`${f}: ${h}`);
    }
    expect(updates, "няма server.update в admin*.js — гейтът е сляп").toBeGreaterThanOrEqual(3);
    expect(offenders, `сурови отговори:\n${offenders.join("\n")}`).toEqual([]);
  });
});
