// backend/src/__tests__/dmPurposes.test.js
// К11.1, К11.2 и К11.4 (docs/AGENCY_REMOVAL_SPEC.md) — ЛС само с цел.
//
// Защо: `dmUser(userId, embed)` приемаше всякакъв получател и всякакво съдържание;
// единствената защита беше `x-bot-secret`. Discord иска ЛС от бота да е
// очакван, свързан с услугата. Договорът:
//   К11.1  `lib/dmPurposes.js` — замразена карта с точно тези цели, всяка с `recipient`.
//   К11.2  `dmUser(userId, embed, { purpose, serverId, ticketId })`:
//            без/непозната цел → { ok:false, reason:"dm_purpose_not_allowed" } (без бота);
//            грешен получател  → { ok:false, reason:"dm_recipient_mismatch" };
//            userId минава през /^\d{17,20}$/.
//   К11.4  статичен гейт в backend: брой `dmUser(` и `notifyBot("DM_USER"` по файл
//          срещу списък с причина.
// (К11.3 — ботът и паритетът между пакетите — е на друг тестов дял.)
//
// Поведението се изпълнява (реалният botNotifier + реалните извикващи), мокнати са
// само базата и мрежата (axios). Гейтът чете сорса САМО за пътя „кой файл вика“, след
// като махне коментарите и скрие низовете — виж scanner-а най-долу.
import { describe, it, expect, vi, beforeEach } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, dirname, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { createPrismaMock } from "./testUtils/prismaMock.js";

const prismaMock = createPrismaMock();
vi.mock("../lib/prisma.js", () => ({ prisma: prismaMock }));

const axiosPost = vi.fn();
vi.mock("axios", () => ({ default: { post: (...a) => axiosPost(...a), get: vi.fn() } }));

// dunning.js е с мокнат premium (както в dunning.test.js) — тук се тества само ЛС-ът.
vi.mock("../lib/premium.js", async (orig) => ({ ...(await orig()), syncServerPaidFlag: vi.fn() }));

const SRC = join(dirname(fileURLToPath(import.meta.url)), "..");

// ─── Данни ───────────────────────────────────────────────────────────────────
const OWNER = "111111111111111111";        // 18 цифри
const ASSIGNEE = "222222222222222222";
const STRANGER = "333333333333333333";
const MAIN_OWNER = "444444444444444444";
const SID = "555555555555555555";
const OTHER_SID = "666666666666666666";
const TID = "ticket-1";

const EMBED = { title: "Заглавие", description: "Текст", color: 0xff0000 };
const PURPOSES = ["PAYMENT_FAILED", "PREMIUM_OFF_DUNNING", "PREMIUM_ENDED", "SCA_REQUIRED", "SLA_BREACH", "SECURITY_ALERT"];
const RECIPIENT = {
  PAYMENT_FAILED: "server_owner",
  PREMIUM_OFF_DUNNING: "server_owner",
  PREMIUM_ENDED: "server_owner",
  SCA_REQUIRED: "server_owner",
  SLA_BREACH: "ticket_assignee_or_owner",
  SECURITY_ALERT: "main_owner",
};

let servers; // id → { id, ownerId }
let tickets; // id → { id, serverId, assigneeId }

function wireDb() {
  servers = { [SID]: { id: SID, ownerId: OWNER }, [OTHER_SID]: { id: OTHER_SID, ownerId: STRANGER } };
  tickets = { [TID]: { id: TID, serverId: SID, assigneeId: ASSIGNEE } };
  const srv = async ({ where }) => servers[where?.id] ?? null;
  prismaMock.server.findUnique.mockImplementation(srv);
  prismaMock.server.findFirst.mockImplementation(srv);
  const tkt = async ({ where }) => {
    const t = tickets[where?.id];
    if (!t) return null;
    if (where?.serverId && where.serverId !== t.serverId) return null; // изолация по сървър
    return { ...t, server: servers[t.serverId] ?? null };
  };
  prismaMock.ticket.findUnique.mockImplementation(tkt);
  prismaMock.ticket.findFirst.mockImplementation(tkt);
}

beforeEach(() => {
  vi.resetAllMocks();
  process.env.API_SECRET = "test-api-secret";
  process.env.BOT_API_URL = "http://bot.test:3001";
  process.env.MAIN_OWNER_ID = MAIN_OWNER;
  process.env.SECURITY_ALERTS_DM = "true";
  axiosPost.mockResolvedValue({ data: { ok: true } });
  wireDb();
});

const importDmPurposes = async () => (await import("../lib/dmPurposes.js")).DM_PURPOSES;
const importDmUser = async () => (await import("../services/botNotifier.js")).dmUser;

// ─── К11.1 ────────────────────────────────────────────────────────────────────
describe("К11.1 — lib/dmPurposes.js е замразена карта с точно тези цели", () => {
  it("ключовете са точно разрешените цели", async () => {
    const map = await importDmPurposes();
    expect(Object.keys(map).sort()).toEqual([...PURPOSES].sort());
  });

  it("всяка цел има recipient от трите допустими вида — и точно този, който ѝ е съдбата", async () => {
    const map = await importDmPurposes();
    for (const key of PURPOSES) {
      expect(map[key].recipient, key).toBe(RECIPIENT[key]);
    }
    for (const v of Object.values(map)) {
      expect(["server_owner", "ticket_assignee_or_owner", "main_owner"]).toContain(v.recipient);
    }
  });

  it("картата е замразена (и вложените записи): не може да се добави цел в движение", async () => {
    const map = await importDmPurposes();
    expect(Object.isFrozen(map)).toBe(true);
    for (const v of Object.values(map)) expect(Object.isFrozen(v)).toBe(true);
    expect(() => { "use strict"; map.MARKETING = { recipient: "server_owner" }; }).toThrow();
    expect(map).not.toHaveProperty("MARKETING");
  });
});

// ─── К11.2 ────────────────────────────────────────────────────────────────────
describe("К11.2 — dmUser отказва без цел или с непозната цел", () => {
  it("извикване по стария подпис (без трети аргумент) → dm_purpose_not_allowed, без бота", async () => {
    const dmUser = await importDmUser();
    const r = await dmUser(OWNER, EMBED);
    expect(r).toEqual({ ok: false, reason: "dm_purpose_not_allowed" });
    expect(axiosPost).not.toHaveBeenCalled();
  });

  it.each([
    ["празен обект", {}],
    ["непозната цел", { purpose: "MARKETING", serverId: SID }],
    ["малки букви", { purpose: "payment_failed", serverId: SID }],
    ["празен низ", { purpose: "", serverId: SID }],
    ["null", { purpose: null, serverId: SID }],
    ["число", { purpose: 1, serverId: SID }],
    // наследени ключове на обекти: `purpose in map` би ги пуснало
    ["toString", { purpose: "toString", serverId: SID }],
    ["__proto__", { purpose: "__proto__", serverId: SID }],
    ["constructor", { purpose: "constructor", serverId: SID }],
    ["hasOwnProperty", { purpose: "hasOwnProperty", serverId: SID }],
  ])("%s → dm_purpose_not_allowed, notifyBot не се вика", async (_n, opts) => {
    const dmUser = await importDmUser();
    const r = await dmUser(OWNER, EMBED, opts);
    expect(r).toEqual({ ok: false, reason: "dm_purpose_not_allowed" });
    expect(axiosPost).not.toHaveBeenCalled();
  });
});

describe("К11.2 — получателят трябва да съвпада с целта", () => {
  it.each(["PAYMENT_FAILED", "PREMIUM_OFF_DUNNING", "SCA_REQUIRED"])(
    "%s: собственикът на сървъра получава; друг човек → dm_recipient_mismatch",
    async (purpose) => {
      const dmUser = await importDmUser();
      const ok = await dmUser(OWNER, EMBED, { purpose, serverId: SID });
      expect(ok).toMatchObject({ ok: true });
      expect(axiosPost).toHaveBeenCalledTimes(1);

      axiosPost.mockClear();
      const bad = await dmUser(STRANGER, EMBED, { purpose, serverId: SID });
      expect(bad).toEqual({ ok: false, reason: "dm_recipient_mismatch" });
      expect(axiosPost).not.toHaveBeenCalled();
    },
  );

  it("до бота отива адресираното ЛС: /internal/dm-user с userId, embed и целта", async () => {
    const dmUser = await importDmUser();
    await dmUser(OWNER, EMBED, { purpose: "PAYMENT_FAILED", serverId: SID });
    const [url, payload, cfg] = axiosPost.mock.calls[0];
    expect(url).toBe("http://bot.test:3001/internal/dm-user");
    expect(payload).toMatchObject({ userId: OWNER, embed: EMBED, purpose: "PAYMENT_FAILED" });
    // Д18.15 (3.19.0): сървърът казва на бота през кого да опита, ако главният няма общ сървър с човека.
    expect(payload.serverId).toBe(SID);
    expect(cfg.headers["x-bot-secret"]).toBe("test-api-secret");
  });

  it("собственик на ДРУГ сървър не е получател (серверът идва от serverId, не от тялото)", async () => {
    const dmUser = await importDmUser();
    // STRANGER е собственик на OTHER_SID, но целта е зададена за SID.
    const r = await dmUser(STRANGER, EMBED, { purpose: "PAYMENT_FAILED", serverId: SID });
    expect(r).toEqual({ ok: false, reason: "dm_recipient_mismatch" });
    expect(axiosPost).not.toHaveBeenCalled();
  });

  it("цел за собственик без serverId или с непознат сървър → затворено (dm_recipient_mismatch)", async () => {
    const dmUser = await importDmUser();
    for (const opts of [{ purpose: "PAYMENT_FAILED" }, { purpose: "PAYMENT_FAILED", serverId: "777777777777777777" }]) {
      const r = await dmUser(OWNER, EMBED, opts);
      expect(r).toEqual({ ok: false, reason: "dm_recipient_mismatch" });
    }
    expect(axiosPost).not.toHaveBeenCalled();
  });

  it("SLA_BREACH: назначеният получава; без назначен — собственикът на сървъра на тикета", async () => {
    const dmUser = await importDmUser();
    const a = await dmUser(ASSIGNEE, EMBED, { purpose: "SLA_BREACH", serverId: SID, ticketId: TID });
    expect(a).toMatchObject({ ok: true });

    tickets[TID].assigneeId = null;
    axiosPost.mockClear();
    const o = await dmUser(OWNER, EMBED, { purpose: "SLA_BREACH", serverId: SID, ticketId: TID });
    expect(o).toMatchObject({ ok: true });
    expect(axiosPost).toHaveBeenCalledTimes(1);
  });

  it("SLA_BREACH: външен човек, непознат тикет, липсващ ticketId и тикет от чужд сървър → mismatch", async () => {
    const dmUser = await importDmUser();
    const cases = [
      { userId: STRANGER, opts: { purpose: "SLA_BREACH", serverId: SID, ticketId: TID } },
      { userId: ASSIGNEE, opts: { purpose: "SLA_BREACH", serverId: SID, ticketId: "няма-такъв" } },
      { userId: ASSIGNEE, opts: { purpose: "SLA_BREACH", serverId: SID } },
      // тикетът е на SID, а сървърът в извикването е друг → не се вярва на serverId от повикващия
      { userId: ASSIGNEE, opts: { purpose: "SLA_BREACH", serverId: OTHER_SID, ticketId: TID } },
    ];
    for (const c of cases) {
      const r = await dmUser(c.userId, EMBED, c.opts);
      expect(r).toEqual({ ok: false, reason: "dm_recipient_mismatch" });
    }
    expect(axiosPost).not.toHaveBeenCalled();
  });

  it("SLA_BREACH: при назначен тикет собственикът НЕ е получател (повикващият праща на назначения)", async () => {
    const dmUser = await importDmUser();
    const r = await dmUser(OWNER, EMBED, { purpose: "SLA_BREACH", serverId: SID, ticketId: TID });
    expect(r).toEqual({ ok: false, reason: "dm_recipient_mismatch" });
    expect(axiosPost).not.toHaveBeenCalled();
  });

  it("SECURITY_ALERT: само MAIN_OWNER_ID получава", async () => {
    const dmUser = await importDmUser();
    const ok = await dmUser(MAIN_OWNER, EMBED, { purpose: "SECURITY_ALERT" });
    expect(ok).toMatchObject({ ok: true });

    axiosPost.mockClear();
    const bad = await dmUser(OWNER, EMBED, { purpose: "SECURITY_ALERT", serverId: SID });
    expect(bad).toEqual({ ok: false, reason: "dm_recipient_mismatch" });
    expect(axiosPost).not.toHaveBeenCalled();
  });

  it("SECURITY_ALERT без зададен MAIN_OWNER_ID → затворено, дори userId да е празно/undefined", async () => {
    delete process.env.MAIN_OWNER_ID;
    const dmUser = await importDmUser();
    for (const id of [MAIN_OWNER, undefined, ""]) {
      const r = await dmUser(id, EMBED, { purpose: "SECURITY_ALERT" });
      expect(r.ok).toBe(false);
    }
    expect(axiosPost).not.toHaveBeenCalled();
  });
});

describe("К11.2 — userId минава през /^\\d{17,20}$/", () => {
  const BAD = [
    ["къса (16 цифри)", "1".repeat(16)],
    ["дълга (21 цифри)", "1".repeat(21)],
    ["не-цифри", "12345678901234567x"],
    ["интервал отпред", ` ${OWNER}`],
    ["нов ред отзад", `${OWNER}\n`],
    ["@everyone", "@everyone"],
    ["празен низ", ""],
  ];

  it.each(BAD)("%s → отказ, без бота (дори когато целта е валидна)", async (_n, id) => {
    // Собственикът на сървъра „е“ точно този невалиден низ — валидацията не зависи от получателя.
    servers[SID].ownerId = id;
    const dmUser = await importDmUser();
    const r = await dmUser(id, EMBED, { purpose: "PAYMENT_FAILED", serverId: SID });
    expect(r.ok).toBe(false);
    expect(axiosPost).not.toHaveBeenCalled();
  });

  it("границите 17 и 20 цифри са валидни", async () => {
    const dmUser = await importDmUser();
    for (const id of ["1".repeat(17), "9".repeat(20)]) {
      servers[SID].ownerId = id;
      axiosPost.mockClear();
      const r = await dmUser(id, EMBED, { purpose: "PAYMENT_FAILED", serverId: SID });
      expect(r, id).toMatchObject({ ok: true });
      expect(axiosPost).toHaveBeenCalledTimes(1);
    }
  });
});

// ─── Извикващите подават цел (поведение, не текст) ───────────────────────────
describe("К11.2 — реалните извикващи подават правилната цел и ЛС-ът стига до бота", () => {
  it("securityAlerts.alertOwner → SECURITY_ALERT към MAIN_OWNER_ID", async () => {
    const { alertOwner, _resetAlertThrottle } = await import("../lib/securityAlerts.js");
    _resetAlertThrottle();
    await alertOwner("test-kind", "Заглавие", "Описание");
    expect(axiosPost).toHaveBeenCalledTimes(1);
    expect(axiosPost.mock.calls[0][1]).toMatchObject({ userId: MAIN_OWNER, purpose: "SECURITY_ALERT" });
  });

  it("dunning (отнет Premium) → PREMIUM_OFF_DUNNING към собственика на сървъра", async () => {
    servers.s1 = { id: "s1", ownerId: OWNER };
    prismaMock.$transaction.mockImplementation(async (fn) => (typeof fn === "function" ? fn(prismaMock) : Promise.all(fn)));
    prismaMock.server.findMany.mockImplementation(async ({ where }) => {
      if (where?.grantUntil || where?.accessUntil) return [];
      if (where?.stripeStatus === "past_due") return [{ id: "s1", name: "Сървър", ownerId: OWNER, pastDueSince: new Date("2026-01-01") }];
      return [];
    });
    const { runDunningJob } = await import("../jobs/dunning.js");
    const res = await runDunningJob();
    expect(res.downgraded).toBe(1);
    // Броят се само ЛС-ата: след сваляне задачата вика и отделното WHITELABEL_RECONCILE
    // към бота (jobs/dunning.js, отпреди 3.18.0), което не е ЛС до човек.
    const dms = axiosPost.mock.calls.filter(([url]) => String(url).endsWith("/internal/dm-user"));
    expect(dms).toHaveLength(1);
    expect(dms[0][1]).toMatchObject({ userId: OWNER, purpose: "PREMIUM_OFF_DUNNING" });
    // KG — всичко останало е точно едно сверяване на белите ботове: втори,
    // погрешно насочен ЛС през друг път или изчезнало сверяване се хващат тук.
    const others = axiosPost.mock.calls.filter(([url]) => !String(url).endsWith("/internal/dm-user"));
    expect(others.map(([url]) => url)).toEqual(["http://bot.test:3001/internal/whitelabel-reconcile"]);
  });
});

// ─── К11.4 — статичен гейт ───────────────────────────────────────────────────
// Скенерът е низово-осъзнат: коментарите се махат, а съдържанието на низовете се
// скрива за търсенето (за да не мачва „dmUser(“ в текст). Аргументите на повикването
// се четат от същия текст със запазени низове.
function skipString(src, i) {
  const q = src[i];
  let j = i + 1;
  while (j < src.length) {
    const c = src[j];
    if (c === "\\") { j += 2; continue; }
    if (q === "`" && c === "$" && src[j + 1] === "{") { j = skipBraces(src, j + 1); continue; }
    if (c === q) return j + 1;
    j++;
  }
  return j;
}
function skipBraces(src, i) {
  let depth = 0;
  let j = i;
  while (j < src.length) {
    const c = src[j];
    if (c === '"' || c === "'" || c === "`") { j = skipString(src, j); continue; }
    if (c === "{") depth++;
    else if (c === "}") { depth--; if (depth === 0) return j + 1; }
    j++;
  }
  return j;
}
function stripComments(src) {
  let out = "";
  let i = 0;
  while (i < src.length) {
    const c = src[i];
    const n = src[i + 1];
    if (c === '"' || c === "'" || c === "`") { const j = skipString(src, i); out += src.slice(i, j); i = j; continue; }
    if (c === "/" && n === "/") { while (i < src.length && src[i] !== "\n") i++; continue; }
    if (c === "/" && n === "*") { const e = src.indexOf("*/", i + 2); i = e < 0 ? src.length : e + 2; continue; }
    out += c; i++;
  }
  return out;
}
function maskStrings(code) {
  let out = "";
  let i = 0;
  while (i < code.length) {
    const c = code[i];
    if (c === '"' || c === "'" || c === "`") {
      const j = skipString(code, i);
      out += c + " ".repeat(Math.max(0, j - i - 2)) + (j - i >= 2 ? c : "");
      i = j; continue;
    }
    out += c; i++;
  }
  return out;
}
function balancedArgs(code, openIdx) {
  let depth = 0;
  let j = openIdx;
  while (j < code.length) {
    const c = code[j];
    if (c === '"' || c === "'" || c === "`") { j = skipString(code, j); continue; }
    if (c === "(") depth++;
    else if (c === ")") { depth--; if (depth === 0) return code.slice(openIdx + 1, j); }
    j++;
  }
  return code.slice(openIdx + 1);
}
/** Повикванията на dmUser( (без самото определение) с текста на аргументите им. */
export function dmUserCalls(source) {
  const code = stripComments(source);
  const masked = maskStrings(code);
  const calls = [];
  const re = /\bdmUser\s*\(/g;
  let m;
  while ((m = re.exec(masked))) {
    if (/function\s+$/.test(masked.slice(Math.max(0, m.index - 12), m.index))) continue; // определение
    const open = m.index + m[0].length - 1;
    calls.push(balancedArgs(code, open));
  }
  return calls;
}
const DM_USER_EVENT_RE = /["'`]DM_USER["'`]/g;
const purposeOf = (args) => {
  const m = /\bpurpose\s*:\s*(?:DM_PURPOSES\.([A-Z_]+)|["'`]([A-Z_]+)["'`])/.exec(args);
  return m ? (m[1] || m[2]) : null;
};

function backendSources(dir = SRC, out = []) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) { if (name !== "__tests__") backendSources(p, out); }
    else if (name.endsWith(".js")) out.push(p);
  }
  return out;
}
const rel = (p) => relative(SRC, p).split(sep).join("/");

// Всеки файл, който праща ЛС, е тук — с причина. Нов файл или нов брой пада, докато
// човек не го добави ТУК (и не го нанесе в docs/DISCORD_COMPLIANCE.md).
const ALLOWED = {
  "jobs/dunning.js": { purposes: ["PREMIUM_OFF_DUNNING"], reason: "известие, че Premium е отнет след провалени плащания (към собственика)" },
  "services/scheduler.js": { purposes: ["SLA_BREACH"], reason: "SLA нарушение (към назначения или собственика)" },
  "lib/securityAlerts.js": { purposes: ["SECURITY_ALERT"], reason: "сигнал за сигурност към MAIN_OWNER_ID" },
  "routes/discordEntitlements.js": { purposes: ["PREMIUM_ENDED"], reason: "край на Discord абонамента: какво ще се изтрие и докога може да се свали (към собственика)" },
  "routes/stripe.js": { purposes: ["PAYMENT_FAILED", "SCA_REQUIRED"], reason: "неуспешно плащане и 3-D Secure (към собственика)" },
};

describe("К11.4 — статичен гейт: кой файл в backend праща ЛС и с каква цел", () => {
  const files = backendSources().map((f) => ({ file: rel(f), source: readFileSync(f, "utf8") }));
  const perFile = Object.fromEntries(
    files.map(({ file, source }) => [file, dmUserCalls(source)]).filter(([, calls]) => calls.length),
  );

  it("точно тези файлове викат dmUser( — с точния брой повиквания", () => {
    const counts = Object.fromEntries(Object.entries(perFile).map(([f, c]) => [f, c.length]));
    const expected = {
      "jobs/dunning.js": 1,
      "services/scheduler.js": 1,
      "lib/securityAlerts.js": 1,
      "routes/discordEntitlements.js": 1,
      "routes/stripe.js": 2,
    };
    expect(counts).toEqual(expected);
    expect(Object.keys(ALLOWED).sort()).toEqual(Object.keys(expected).sort());
  });

  it("всяко повикване носи `purpose` от списъка на файла (3-тият аргумент) и точните контексти", () => {
    for (const [file, calls] of Object.entries(perFile)) {
      const spec = ALLOWED[file];
      expect(spec, `${file} няма запис в ALLOWED`).toBeTruthy();
      expect(spec.reason.length, `${file}: причина`).toBeGreaterThan(10);
      const got = calls.map(purposeOf).sort();
      expect(got, `${file}: цели на dmUser(`).toEqual([...spec.purposes].sort());
    }
  });

  it("повикванията с получател-собственик носят serverId; SLA_BREACH носи и ticketId", () => {
    for (const [file, calls] of Object.entries(perFile)) {
      for (const args of calls) {
        const p = purposeOf(args);
        if (p === "SECURITY_ALERT") continue; // получателят е MAIN_OWNER_ID — без контекст
        expect(args, `${file} ${p}: serverId`).toMatch(/\bserverId\b/);
        if (p === "SLA_BREACH") expect(args, `${file} ${p}: ticketId`).toMatch(/\bticketId\b/);
      }
    }
  });

  it("целите в списъка са реалните цели от lib/dmPurposes.js", async () => {
    const map = await importDmPurposes();
    for (const { purposes } of Object.values(ALLOWED)) for (const p of purposes) expect(Object.keys(map)).toContain(p);
  });

  it("notifyBot(\"DM_USER\") — само вътре в botNotifier.js (след проверката на целта), веднъж", () => {
    const hits = files
      .map(({ file, source }) => [file, (stripComments(source).match(DM_USER_EVENT_RE) || []).length])
      .filter(([, n]) => n > 0);
    expect(hits).toEqual([["services/botNotifier.js", 1]]);
  });

  it("никой друг не вика вътрешния път /internal/dm-user направо", () => {
    const hits = files
      .filter(({ file }) => file !== "services/botNotifier.js")
      .filter(({ source }) => /dm-user/.test(stripComments(source)))
      .map(({ file }) => file);
    expect(hits).toEqual([]);
  });
});

describe("К11.4 — скенерът на гейта (самопроверка, без да вярва на сляпо)", () => {
  it("брои повикванията, не определението, коментарите и низовете", () => {
    const src = [
      "export async function dmUser(userId, embed) { return 1; }",
      "// dmUser(old, call)",
      "/* dmUser(x) */",
      'const s = "dmUser(in string)";',
      "await dmUser(a, { title: `x ${f(1)} (y)` }, { purpose: \"SLA_BREACH\", serverId: s, ticketId: t });",
      "Promise.resolve(dmUser(b, e, { purpose: DM_PURPOSES.PAYMENT_FAILED, serverId: s }));",
    ].join("\n");
    const calls = dmUserCalls(src);
    expect(calls).toHaveLength(2);
    expect(calls.map(purposeOf)).toEqual(["SLA_BREACH", "PAYMENT_FAILED"]);
  });

  it("повикване без цел се вижда като `null`", () => {
    expect(dmUserCalls("await dmUser(id, { title: 'x' });").map(purposeOf)).toEqual([null]);
  });
});
