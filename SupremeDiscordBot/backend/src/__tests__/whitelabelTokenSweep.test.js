// backend/src/__tests__/whitelabelTokenSweep.test.js
// 3.18.0, раздел К1 (docs/AGENCY_REMOVAL_SPEC.md) — метлата за белия токен. Писани ПРЕДИ кода.
//
// EULA 8.4/8.6 обещава: съхранено копие на токена се унищожава до 30 дни след края на право
// на White-label или след махане на бота. Нищо не го правеше. Тук се пуска самата задача
// `jobs/whitelabelToken.js` → `runWhitelabelTokenSweep({ now })` срещу ФАЛШИВА таблица на
// сървърите в паметта (малък двигател за `where`), не се чете сорсът.
//
//   К1.1 — колоната `customBotIdleSince` (схема + миграция v66)
//   К1.2 — задачата, сроковете, обхватът, 500 по id, разписанието '50 3 * * *'
//   К1.3 — „без право“ (грант, пауза, грешка на getServerTier)
//   К1.4 — първо виждане → idleSince; върнато право → null
//   К1.5 — унищожаване: условен updateMany, одит без токен, reconcileWhitelabel, идемпотентност
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { createPrismaMock } from "./testUtils/prismaMock.js";

const HERE = dirname(fileURLToPath(import.meta.url));
const BACKEND = join(HERE, "../..");
const DAY = 24 * 60 * 60 * 1000;
const NOW = new Date("2027-03-10T12:00:00.000Z");
const ago = (days, from = NOW) => new Date(from.getTime() - days * DAY);

// ── Фалшива таблица `servers` с малък двигател за `where` ───────────────────────────────
const db = { rows: new Map(), writes: [], findManyArgs: [], order: [] };

function cond(v, c) {
  if (c !== null && typeof c === "object" && !(c instanceof Date) && !Array.isArray(c)) {
    return Object.entries(c).every(([op, arg]) => {
      switch (op) {
        case "not": return arg === null ? v != null : !cond(v, arg);
        case "gt": return v != null && v > arg;
        case "gte": return v != null && v >= arg;
        case "lt": return v != null && v < arg;
        case "lte": return v != null && v <= arg;
        case "in": return arg.includes(v);
        case "notIn": return !arg.includes(v);
        case "equals": return cond(v, arg);
        default: throw new Error(`двигателят не знае оператор „${op}“`);
      }
    });
  }
  if (c === null) return v == null;
  if (c instanceof Date) return v instanceof Date && v.getTime() === c.getTime();
  return v === c;
}
function matches(row, where = {}) {
  return Object.entries(where).every(([k, c]) => {
    if (k === "AND") return [].concat(c).every((w) => matches(row, w));
    if (k === "OR") return c.some((w) => matches(row, w));
    if (k === "NOT") return ![].concat(c).some((w) => matches(row, w));
    return cond(row[k], c);
  });
}
const byId = (a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

const prismaMock = createPrismaMock();
vi.mock("../lib/prisma.js", () => ({ prisma: prismaMock }));

// getServerTier: или контролиран на тест (mock), или истинският (real — за грант/план/trial).
let tierMode = "mock";
const rights = new Map(); // id → bool | Error | (callNo) => bool | throws
const tierCalls = [];
async function fakeTier(id) {
  tierCalls.push(id);
  const callNo = tierCalls.filter((x) => x === id).length;
  let v = rights.get(id) ?? false;
  if (typeof v === "function") v = v(callNo);
  if (v instanceof Error) throw v;
  return { hasWhiteLabel: !!v, plan: v ? "whitelabel" : "free", isPremium: !!v };
}
vi.mock("../lib/premium.js", async (orig) => {
  const real = await orig();
  return { ...real, getServerTier: (id) => (tierMode === "real" ? real.getServerTier(id) : fakeTier(id)) };
});

const reconcileWhitelabel = vi.fn(async () => {});
vi.mock("../services/botNotifier.js", () => ({
  notifyBot: vi.fn(async () => ({ ok: true })),
  notifyBotVerbose: vi.fn(async () => ({ ok: true })),
  dmUser: vi.fn(async () => ({ ok: true })),
  reconcileWhitelabel: (...a) => reconcileWhitelabel(...a),
}));

function applyWrite(kind, args) {
  const hit = [...db.rows.values()].filter((r) => matches(r, args.where));
  const target = kind === "update" ? hit.slice(0, 1) : hit;
  for (const r of target) Object.assign(r, args.data);
  db.writes.push({ kind, where: args.where, data: args.data, count: target.length });
  if (target.length && Object.values(args.data).some((v) => v === null)) db.order.push("write");
  return { target, count: target.length };
}

function installFakes() {
  const s = prismaMock.server;
  for (const m of Object.values(s)) m.mockReset();
  s.findMany.mockImplementation(async (args = {}) => {
    db.findManyArgs.push(args);
    if (db.findManyArgs.length > 80) throw new Error("findMany се върти — странирането не свършва");
    let rows = [...db.rows.values()].filter((r) => matches(r, args.where)).sort(byId);
    if (args.cursor) {
      const i = rows.findIndex((r) => r.id === args.cursor.id);
      rows = i < 0 ? [] : rows.slice(i + (args.skip ?? 0));
    } else if (args.skip) rows = rows.slice(args.skip);
    if (args.take) rows = rows.slice(0, args.take);
    return rows.map((r) => ({ ...r }));
  });
  s.findUnique.mockImplementation(async ({ where }) => { const r = db.rows.get(where.id); return r ? { ...r } : null; });
  s.findFirst.mockImplementation(async ({ where }) => { const r = [...db.rows.values()].find((x) => matches(x, where)); return r ? { ...r } : null; });
  s.update.mockImplementation(async (args) => { const { target } = applyWrite("update", args); if (!target[0]) throw new Error("P2025"); return { ...target[0] }; });
  s.updateMany.mockImplementation(async (args) => ({ count: applyWrite("updateMany", args).count }));
  prismaMock.auditLog.create.mockReset();
  prismaMock.auditLog.create.mockResolvedValue({});
  prismaMock.$transaction.mockImplementation(async (arg) => (typeof arg === "function" ? arg(prismaMock) : Promise.all(arg)));
  reconcileWhitelabel.mockReset();
  reconcileWhitelabel.mockImplementation(async () => { db.order.push("reconcile"); });
}

let seq = 0;
function server(over = {}) {
  seq += 1;
  const id = over.id ?? String(900000000000000000n + BigInt(seq));
  const row = {
    id, ownerId: "100000000000000001",
    customBotToken: `iv${seq}:tag${seq}:cipher${seq}`, customBotName: null, customBotAvatar: null,
    customBotPausedAt: null, customBotIdleSince: null, botRemovedAt: null,
    plan: "free", isPremium: false, grantPlan: null, grantUntil: null, accessUntil: null, gracePlan: null,
    trialEndsAt: null, planSource: null, stripeStatus: null,
    ...over, id,
  };
  db.rows.set(id, row);
  return row;
}
const row = (id) => db.rows.get(id);
const snapshot = () => JSON.stringify([...db.rows.values()].sort(byId));
const audits = () => prismaMock.auditLog.create.mock.calls.map((c) => c[0].data);
const destroyedAudits = () => audits().filter((a) => a.action === "WHITELABEL_TOKEN_DESTROYED");
const errCount = (r) => (Array.isArray(r.errors) ? r.errors.length : Number(r.errors));

async function load(days) {
  vi.resetModules();
  if (days === undefined) delete process.env.WHITELABEL_TOKEN_RETENTION_DAYS;
  else process.env.WHITELABEL_TOKEN_RETENTION_DAYS = String(days);
  const mod = await import("../jobs/whitelabelToken.js");
  return mod.runWhitelabelTokenSweep;
}
async function sweep(now = NOW, days) {
  const run = await load(days);
  return run({ now });
}

beforeEach(() => {
  db.rows.clear(); db.writes.length = 0; db.findManyArgs.length = 0; db.order.length = 0;
  rights.clear(); tierCalls.length = 0; tierMode = "mock"; seq = 0;
  vi.clearAllMocks();
  installFakes();
});
afterEach(() => {
  vi.useRealTimers();
  delete process.env.WHITELABEL_TOKEN_RETENTION_DAYS;
});

// ───────────────────────────────────────────────────────────────────────────────
describe("К1.1 — колоната customBotIdleSince (схема + миграция v66)", () => {
  const stripSql = (s) => s.replace(/--[^\n]*/g, "");
  const stripPrisma = (s) => s.replace(/\/\/[^\n]*/g, "");

  it("модел Server има `customBotIdleSince DateTime?`", () => {
    const schema = stripPrisma(readFileSync(join(BACKEND, "prisma/schema.prisma"), "utf8"));
    const model = schema.match(/model Server\s*\{([\s\S]*?)\n\}/)?.[1] ?? "";
    expect(model).toMatch(/\bcustomBotIdleSince\s+DateTime\?/);
  });

  it("миграция v66 добавя колоната (идемпотентно) към servers", () => {
    const dirs = readdirSync(join(BACKEND, "prisma/migrations")).filter((d) => /_v66_/.test(d));
    expect(dirs, "липсва миграция v66").toHaveLength(1);
    const sql = stripSql(readFileSync(join(BACKEND, "prisma/migrations", dirs[0], "migration.sql"), "utf8"));
    expect(sql).toMatch(/ALTER TABLE "servers" ADD COLUMN IF NOT EXISTS "customBotIdleSince" TIMESTAMP\(3\)/);
  });
});

// ───────────────────────────────────────────────────────────────────────────────
describe("К1.2 — разписание '50 3 * * *' с пулс и провал", () => {
  let jobs; let sweepMock; let captureException;

  beforeEach(async () => {
    vi.resetModules();
    jobs = {};
    sweepMock = vi.fn(async () => ({ marked: 0, cleared: 0, destroyed: 0, errors: 0 }));
    captureException = vi.fn();
    vi.doMock("node-cron", () => ({ default: { schedule: vi.fn((expr, fn) => { jobs[expr] = fn; }) } }));
    vi.doMock("../jobs/whitelabelToken.js", () => ({ runWhitelabelTokenSweep: (...a) => sweepMock(...a) }));
    vi.doMock("@sentry/node", () => ({ captureException, default: { captureException } }));
    prismaMock.form.findMany.mockResolvedValue([]);
  });
  afterEach(() => {
    vi.doUnmock("node-cron"); vi.doUnmock("../jobs/whitelabelToken.js"); vi.doUnmock("@sentry/node");
  });

  it("scheduler-ът регистрира задача на '50 3 * * *' (след дунинга в 45 3), която пуска метлата", async () => {
    await import("../services/scheduler.js");
    expect(jobs["50 3 * * *"], "няма задача на '50 3 * * *'").toBeTypeOf("function");
    await jobs["50 3 * * *"]();
    expect(sweepMock).toHaveBeenCalledTimes(1);
  });

  it("успешен пуск пише пулс JOB_OK_WHITELABEL…", async () => {
    await import("../services/scheduler.js");
    await jobs["50 3 * * *"]?.();
    const actions = prismaMock.auditLog.create.mock.calls.map((c) => c[0].data.action);
    expect(actions.some((a) => /^JOB_OK_WHITELABEL/.test(a)), actions.join(",")).toBe(true);
  });

  it("хвърлена грешка и резултат с errors > 0 се чуват (Sentry), не се гълтат", async () => {
    await import("../services/scheduler.js");
    expect(jobs["50 3 * * *"]).toBeTypeOf("function");
    sweepMock.mockRejectedValueOnce(new Error("boom"));
    await jobs["50 3 * * *"]();
    expect(captureException, "хвърлена грешка").toHaveBeenCalledTimes(1);

    captureException.mockClear();
    sweepMock.mockResolvedValueOnce({ marked: 0, cleared: 0, destroyed: 0, errors: 2 });
    await jobs["50 3 * * *"]();
    expect(captureException, "частичен провал (errors > 0) е развалено правно обещание").toHaveBeenCalledTimes(1);
  });
});

// ───────────────────────────────────────────────────────────────────────────────
describe("К1.2 — обхват и размер на партидите", () => {
  it("обхожда сървъри само с токен, име ИЛИ аватар; ред без нито едно не се пипа", async () => {
    const onlyName = server({ customBotToken: null, customBotName: "Бот" });
    const onlyAvatar = server({ customBotToken: null, customBotAvatar: "https://cdn.example/a.png" });
    const empty = server({ customBotToken: null });
    const before = JSON.stringify(row(empty.id));

    const r = await sweep();

    expect(r.marked).toBe(2);
    expect(row(onlyName.id).customBotIdleSince).toEqual(NOW);
    expect(row(onlyAvatar.id).customBotIdleSince).toEqual(NOW);
    expect(JSON.stringify(row(empty.id))).toBe(before);
    expect(tierCalls).not.toContain(empty.id);
  });

  it("1203 реда → всички обработени, по най-много 500 на заявка, подредени по id", async () => {
    for (let i = 0; i < 1203; i++) server();
    const r = await sweep();
    expect(r.marked).toBe(1203);
    expect([...db.rows.values()].every((x) => x.customBotIdleSince?.getTime() === NOW.getTime())).toBe(true);
    const takes = db.findManyArgs.map((a) => a.take);
    expect(takes.every((t) => Number.isInteger(t) && t <= 500), `take: ${takes}`).toBe(true);
    expect(db.findManyArgs.every((a) => a.orderBy?.id === "asc" || (Array.isArray(a.orderBy) && a.orderBy[0]?.id === "asc")), "orderBy id asc").toBe(true);
  });

  it("резултатът е { marked, cleared, destroyed, errors }", async () => {
    const r = await sweep();
    expect(r).toMatchObject({ marked: 0, cleared: 0, destroyed: 0 });
    expect(errCount(r)).toBe(0);
  });
});

// ───────────────────────────────────────────────────────────────────────────────
describe("К1.3/К1.4 — „без право“ и часовникът на празния ход", () => {
  it("първо виждане без право: customBotIdleSince = now, токенът остава, без одит и без reconcile", async () => {
    const s = server();
    const token = s.customBotToken;
    const r = await sweep();
    expect(r.marked).toBe(1);
    expect(row(s.id).customBotIdleSince).toEqual(NOW);
    expect(row(s.id).customBotToken).toBe(token);
    expect(audits()).toHaveLength(0);
    expect(reconcileWhitelabel).not.toHaveBeenCalled();
  });

  it("право има → нищо не се пише (idleSince остава null)", async () => {
    const s = server();
    rights.set(s.id, true);
    const before = snapshot();
    const r = await sweep();
    expect(r).toMatchObject({ marked: 0, cleared: 0, destroyed: 0 });
    expect(snapshot()).toBe(before);
  });

  // Решение на собственика (22.12.2026): токенът на плащащ клиент не се трие, дори ботът да е махнат.
  it("Д14.3 (3.19.0): махнат бот С право — часовник няма; без право — тръгва от първото виждане", async () => {
    const withRight = server({ botRemovedAt: ago(10) });
    const noRight = server({ botRemovedAt: ago(12) });
    rights.set(withRight.id, true);
    await sweep();
    expect(row(withRight.id).customBotIdleSince).toBeNull();
    expect(row(noRight.id).customBotIdleSince).toEqual(NOW);
  });

  it("вече записан idleSince не се измества напред (остава по-ранният)", async () => {
    const s = server({ customBotIdleSince: ago(5) });
    const r = await sweep();
    expect(row(s.id).customBotIdleSince).toEqual(ago(5));
    expect(r.marked).toBe(0);
  });

  it("правото се върне преди срока: idleSince = null, токенът остава", async () => {
    const s = server({ customBotIdleSince: ago(20) });
    const token = s.customBotToken;
    rights.set(s.id, true);
    const r = await sweep();
    expect(r.cleared).toBe(1);
    expect(row(s.id).customBotIdleSince).toBeNull();
    expect(row(s.id).customBotToken).toBe(token);
    expect(audits()).toHaveLength(0);
  });

  it("повторно присъединяване (botRemovedAt = null) с право чисти часовника, започнал от махането", async () => {
    const s = server({ customBotIdleSince: ago(40), botRemovedAt: null });
    rights.set(s.id, true);
    await sweep();
    expect(row(s.id).customBotIdleSince).toBeNull();
    expect(row(s.id).customBotToken).not.toBeNull();
  });

  it("спрян бот С право не е „без право“: нищо не тръгва, остарял idleSince се чисти", async () => {
    const paused = server({ customBotPausedAt: ago(100) });
    const pausedStale = server({ customBotPausedAt: ago(100), customBotIdleSince: ago(10) });
    rights.set(paused.id, true);
    rights.set(pausedStale.id, true);
    const r = await sweep();
    expect(row(paused.id).customBotIdleSince).toBeNull();
    expect(row(pausedStale.id).customBotIdleSince).toBeNull();
    expect(r).toMatchObject({ marked: 0, cleared: 1, destroyed: 0 });
  });

  it("спрян бот БЕЗ право е „без право“ (паузата не го спасява)", async () => {
    const s = server({ customBotPausedAt: ago(100) });
    await sweep();
    expect(row(s.id).customBotIdleSince).toEqual(NOW);
  });

  it("грешка от getServerTier: редът не се пипа, брои се в errors, останалите се обработват", async () => {
    const bad = server({ customBotIdleSince: ago(90) });
    const good = server();
    rights.set(bad.id, new Error("db down"));
    const before = JSON.stringify(row(bad.id));
    const r = await sweep();
    expect(JSON.stringify(row(bad.id))).toBe(before);
    expect(errCount(r)).toBe(1);
    expect(row(good.id).customBotIdleSince).toEqual(NOW);
    expect(audits()).toHaveLength(0);
  });
});

// ───────────────────────────────────────────────────────────────────────────────
describe("К1.3 — правото през истинския getServerTier (план, грант, trial)", () => {
  beforeEach(() => { tierMode = "real"; vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(NOW); });

  const cases = [
    ["собствен whitelabel план", { plan: "whitelabel", isPremium: true }, false],
    ["гратис след отмяна (accessUntil в бъдещето, gracePlan whitelabel)", { accessUntil: new Date(NOW.getTime() + 5 * DAY), gracePlan: "whitelabel" }, false],
    ["активен грант на White-label (grantUntil > now)", { grantPlan: "whitelabel", grantUntil: new Date(NOW.getTime() + 3 * DAY) }, false],
    ["само Premium план — без право на бял бот", { plan: "premium", isPremium: true }, true],
    ["само trial — дава Premium, не White-label", { trialEndsAt: new Date(NOW.getTime() + 3 * DAY) }, true],
    ["изтекъл грант", { grantPlan: "whitelabel", grantUntil: ago(2) }, true],
    ["безплатен сървър", {}, true],
  ];
  it.each(cases)("%s → idle=%s", async (_name, over, idle) => {
    const s = server(over);
    await sweep();
    expect(row(s.id).customBotIdleSince, _name).toEqual(idle ? NOW : null);
  });

  it("Д14.3 (3.19.0): махнат бот отпреди 40 дни при платен план — токенът остава, завареният часовник се чисти", async () => {
    const s = server({ plan: "whitelabel", isPremium: true, botRemovedAt: ago(40), customBotIdleSince: ago(40) });
    const token = s.customBotToken;
    const r = await sweep();
    expect(r).toMatchObject({ destroyed: 0, cleared: 1 });
    expect(row(s.id)).toMatchObject({ customBotToken: token, customBotIdleSince: null });
    expect(destroyedAudits()).toHaveLength(0);
  });

  it("пълен живот на грант: активен → не; +1 ден след края → маркиран; +27 → още стои; +28 → унищожен", async () => {
    const grantUntil = new Date("2027-03-20T00:00:00.000Z");
    const s = server({ grantPlan: "whitelabel", grantUntil });
    const run = async (at) => { vi.setSystemTime(at); return sweep(at); };

    await run(new Date(grantUntil.getTime() - DAY));
    expect(row(s.id).customBotIdleSince).toBeNull();

    const first = new Date(grantUntil.getTime() + DAY);
    await run(first);
    expect(row(s.id).customBotIdleSince).toEqual(first);

    await run(new Date(first.getTime() + 27 * DAY));
    expect(row(s.id).customBotToken).not.toBeNull();

    const r = await run(new Date(first.getTime() + 28 * DAY));
    expect(r.destroyed).toBe(1);
    expect(row(s.id).customBotToken).toBeNull();
  });
});

// ───────────────────────────────────────────────────────────────────────────────
describe("К1.5 — унищожаване при изтекъл срок (28 дни)", () => {
  it.each([
    [0, false], [27, false], [27.99, false], [28, true], [29, true],
  ])("празен от %s дни → унищожен: %s", async (days, destroyed) => {
    const s = server({ customBotIdleSince: ago(days) });
    const r = await sweep();
    expect(r.destroyed).toBe(destroyed ? 1 : 0);
    expect(row(s.id).customBotToken === null).toBe(destroyed);
  });

  it("записът е УСЛОВЕН updateMany с where { id, customBotIdleSince: { lte: now − 28 дни } }", async () => {
    const s = server({ customBotIdleSince: ago(30) });
    await sweep();
    const w = db.writes.find((x) => x.kind === "updateMany" && x.data.customBotToken === null);
    expect(w, "няма updateMany, което зануляваше токена").toBeTruthy();
    expect(w.where.id).toBe(s.id);
    expect(w.where.customBotIdleSince.lte).toEqual(ago(28));
  });

  it("зачиства токен, име, аватар, пауза и idleSince; пише ЕДИН одит WHITELABEL_TOKEN_DESTROYED; вика reconcileWhitelabel(id) СЛЕД записа", async () => {
    const s = server({ customBotIdleSince: ago(30), customBotName: "Моят бот", customBotAvatar: "https://cdn.example/a.png", customBotPausedAt: ago(40) });
    const r = await sweep();
    expect(r.destroyed).toBe(1);
    expect(row(s.id)).toMatchObject({
      customBotToken: null, customBotName: null, customBotAvatar: null, customBotPausedAt: null, customBotIdleSince: null,
    });
    const a = destroyedAudits();
    expect(a).toHaveLength(1);
    expect([a[0].serverId, a[0].targetId]).toContain(s.id);
    expect(reconcileWhitelabel).toHaveBeenCalledWith(s.id);
    expect(db.order.indexOf("write")).toBeGreaterThanOrEqual(0);
    expect(db.order.indexOf("write")).toBeLessThan(db.order.indexOf("reconcile"));
  });

  it("сървър с име/аватар без токен също се унищожава при срок", async () => {
    const s = server({ customBotToken: null, customBotName: "X", customBotAvatar: "https://cdn.example/a.png", customBotIdleSince: ago(29) });
    await sweep();
    expect(row(s.id)).toMatchObject({ customBotName: null, customBotAvatar: null, customBotIdleSince: null });
  });

  it("одитът, логовете и метаданните не съдържат токена или шифротекста", async () => {
    const s = server({ customBotIdleSince: ago(30) });
    const secret = s.customBotToken;
    const spies = ["log", "info", "warn", "error"].map((k) => vi.spyOn(console, k).mockImplementation(() => {}));
    await sweep();
    const logged = spies.flatMap((sp) => sp.mock.calls).map((c) => c.map(String).join(" ")).join("\n");
    spies.forEach((sp) => sp.mockRestore());
    expect(destroyedAudits()).toHaveLength(1);
    expect(JSON.stringify(prismaMock.auditLog.create.mock.calls)).not.toContain(secret);
    expect(logged).not.toContain(secret);
    expect(logged).not.toContain(secret.split(":")[2]);
  });

  it("покупка в последния момент: втори getServerTier точно преди записа → токенът остава", async () => {
    const s = server({ customBotIdleSince: ago(30) });
    rights.set(s.id, (n) => n >= 2);
    const r = await sweep();
    expect(tierCalls.filter((x) => x === s.id).length).toBeGreaterThanOrEqual(2);
    expect(r.destroyed).toBe(0);
    expect(row(s.id).customBotToken).not.toBeNull();
    expect(destroyedAudits()).toHaveLength(0);
    expect(reconcileWhitelabel).not.toHaveBeenCalled();
  });

  it("грешка от втория getServerTier (преди записа) → не се унищожава, брои се в errors", async () => {
    const s = server({ customBotIdleSince: ago(30) });
    rights.set(s.id, (n) => { if (n >= 2) throw new Error("db down"); return false; });
    const r = await sweep();
    expect(row(s.id).customBotToken).not.toBeNull();
    expect(errCount(r)).toBe(1);
    expect(destroyedAudits()).toHaveLength(0);
  });

  it("надпревара: междувременно idleSince е нулиран → условният запис не улучва, няма одит и reconcile", async () => {
    const s = server({ customBotIdleSince: ago(30) });
    rights.set(s.id, (n) => { if (n >= 2) row(s.id).customBotIdleSince = null; return false; });
    const r = await sweep();
    expect(r.destroyed).toBe(0);
    expect(row(s.id).customBotToken).not.toBeNull();
    expect(destroyedAudits()).toHaveLength(0);
    expect(reconcileWhitelabel).not.toHaveBeenCalled();
  });

  it("идемпотентност: втори пуск не променя нищо и не пише нов одит", async () => {
    server({ customBotIdleSince: ago(30) });
    server();
    server({ customBotIdleSince: ago(3) });
    const first = await sweep();
    expect(first.destroyed).toBe(1);
    const snap = snapshot();
    const auditsBefore = audits().length;
    const reconcileBefore = reconcileWhitelabel.mock.calls.length;
    const second = await sweep();
    expect(second).toMatchObject({ marked: 0, cleared: 0, destroyed: 0 });
    expect(snapshot()).toBe(snap);
    expect(audits()).toHaveLength(auditsBefore);
    expect(reconcileWhitelabel.mock.calls).toHaveLength(reconcileBefore);
  });
});

// ───────────────────────────────────────────────────────────────────────────────
describe("К1.2 — WHITELABEL_TOKEN_RETENTION_DAYS (по подразбиране 28, затиснат в [1, 28] — LG9)", () => {
  const destroyedAt = async (days, env) => {
    const s = server({ customBotIdleSince: ago(days) });
    await sweep(NOW, env);
    return row(s.id).customBotToken === null;
  };

  // LG9 (ревю на 3.18.0): обещанието е „no later than 30 days“, а метлата върви веднъж на 24 ч —
  // при срок 30 унищожаването става на ден 30–31. Таванът е 28: на ден 28–29, в рамките на обещанието.
  it("LG9: 90 се държи като 28: на 27 дни стои, на 28 се унищожава", async () => {
    expect(await destroyedAt(27, 90)).toBe(false);
    expect(await destroyedAt(28, 90)).toBe(true);
  });

  it("LG9: 30 (и 29) също се затискат до 28 — таванът пасва на „до 30 дни“ с 24-часовия прозорец", async () => {
    expect(await destroyedAt(28, 30)).toBe(true);
    expect(await destroyedAt(28, 29)).toBe(true);
    const { retentionDays } = await import("../jobs/whitelabelToken.js");
    for (const v of ["28", "29", "30", "365"]) {
      process.env.WHITELABEL_TOKEN_RETENTION_DAYS = v;
      expect(retentionDays(), `env=${v}`).toBe(28);
    }
  });

  it("отрицателна стойност → 1 ден: на 12 часа стои, на 1 ден се унищожава", async () => {
    expect(await destroyedAt(0.5, -5)).toBe(false);
    expect(await destroyedAt(1, -5)).toBe(true);
  });

  it("валидна стойност в обхвата се зачита (10)", async () => {
    expect(await destroyedAt(9, 10)).toBe(false);
    expect(await destroyedAt(10, 10)).toBe(true);
  });

  it("нечислова стойност пада на подразбиращите се 28 (не „никога не унищожава“)", async () => {
    expect(await destroyedAt(27, "abc")).toBe(false);
    expect(await destroyedAt(28, "abc")).toBe(true);
  });
});
