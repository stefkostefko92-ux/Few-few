// backend/src/__tests__/auditNoFreeText.test.js
// KA / KB4 / RT1 / LG3 (3.18.0): свободният текст, който човек пише (причина за затваряне на тикет,
// бележка на ревюъра по кандидатура, причина при /escalate), НЕ влиза открит в audit_logs.
// Самият текст е запечатан в източника (Ticket.closeReason, Application.reviewNote) — одитът носи
// само флаг: hasReason / hasNote.
//
// ВНИМАНИЕ: не всяко `reason` е свободен текст. Stripe/админ пътищата пишат изброими стойности
// (напр. requested_by_customer, NO_PROGRESS) — те остават. Гейтът гледа ДЕЙСТВИЯТА, не ключа сляпо.
//
// Писано ПЪРВО: помощникът scrubAuditMetadata още не съществува, а ticketClose/applications/bot
// пишат текста открит → тестовете падат.
import { describe, it, expect, vi, beforeEach } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, dirname, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { createPrismaMock } from "./testUtils/prismaMock.js";

const prismaMock = createPrismaMock();
vi.mock("../lib/prisma.js", () => ({ prisma: prismaMock }));

// Ключът се чете при всяко шифроване — тестов, не тайна.
process.env.ENCRYPTION_KEY = "ab".repeat(32);

const audit = await import("../lib/auditLog.js");
const { writeAudit, scrubAuditMetadata, openAuditMetadata, AUDIT_FREE_TEXT_ACTIONS } = audit;
const { sealText, isSealed, openText } = await import("../lib/textAtRest.js");

const SECRET = "решено по телефона — иван 0888123456";

beforeEach(() => {
  vi.clearAllMocks();
  prismaMock.user.findUnique.mockResolvedValue(null);
  prismaMock.auditLog.create.mockResolvedValue({});
});

describe("scrubAuditMetadata — общият помощник", () => {
  it("за целевите действия note/reason/closeReason/reviewNote/feedbackComment стават флагове, без текста", () => {
    for (const action of AUDIT_FREE_TEXT_ACTIONS) {
      const out = scrubAuditMetadata(action, { note: SECRET, reason: SECRET, closeReason: SECRET, reviewNote: SECRET, feedbackComment: SECRET, source: "x" });
      expect(JSON.stringify(out), action).not.toContain("решено");
      expect(out.source).toBe("x");
      expect(out.hasNote).toBe(true);
      expect(out.hasReason).toBe(true);
      for (const k of ["note", "reason", "closeReason", "reviewNote", "feedbackComment"]) expect(out, `${action}.${k}`).not.toHaveProperty(k);
    }
  });

  it("празен/липсващ текст → флагът е false; вече поставеният флаг не се презаписва", () => {
    expect(scrubAuditMetadata("TICKET_CLOSED", { reason: null, source: "s" })).toEqual({ hasReason: false, source: "s" });
    expect(scrubAuditMetadata("APPLICATION_DENIED", { note: "" })).toEqual({ hasNote: false });
    expect(scrubAuditMetadata("TICKET_CLOSED", { hasReason: true, source: "s" })).toEqual({ hasReason: true, source: "s" });
  });

  it("изброимите причини на другите действия остават непипнати (Stripe, бекъпи, админ)", () => {
    const m = { reason: "requested_by_customer" };
    expect(scrubAuditMetadata("PREMIUM_REVOKED_REFUND", m)).toBe(m);
    expect(scrubAuditMetadata("BACKUP_RESTORE_FAILED", { reason: "NO_PROGRESS", attempts: 3 })).toEqual({ reason: "NO_PROGRESS", attempts: 3 });
    expect(scrubAuditMetadata("PREMIUM_REVOKED_DISCORD", { entitlementId: "e", reason: "deleted-flag" })).toEqual({ entitlementId: "e", reason: "deleted-flag" });
  });

  it("не хвърля на липсваща/не-обектна метаданна", () => {
    expect(scrubAuditMetadata("TICKET_CLOSED", undefined)).toBeUndefined();
    expect(scrubAuditMetadata("TICKET_CLOSED", null)).toBeNull();
  });
});

// ─── TICKET_ESCALATED: причината от /escalate живее САМО в одита → пази се ЗАПЕЧАТАНА (решение 17.12.2026) ───
describe("TICKET_ESCALATED — запечатана причина", () => {
  it("не е сред действията с флаг-вместо-текст", () => {
    expect(AUDIT_FREE_TEXT_ACTIONS.has("TICKET_ESCALATED")).toBe(false);
  });

  it("scrub запечатва откритата причина и слага hasReason; вече запечатаната не се пре-шифрова", () => {
    const out = scrubAuditMetadata("TICKET_ESCALATED", { fromPanelId: "p1", reason: SECRET });
    expect(isSealed(out.reason)).toBe(true);
    expect(JSON.stringify(out)).not.toContain("решено");
    expect(out).toMatchObject({ fromPanelId: "p1", hasReason: true });
    expect(openText(out.reason)).toBe(SECRET);
    const sealed = sealText(SECRET);
    expect(scrubAuditMetadata("TICKET_ESCALATED", { reason: sealed }).reason).toBe(sealed);
  });

  it("без причина → hasReason:false и без ключ reason", () => {
    expect(scrubAuditMetadata("TICKET_ESCALATED", { toPanelId: "p2", reason: "" })).toEqual({ toPanelId: "p2", hasReason: false });
    expect(scrubAuditMetadata("TICKET_ESCALATED", { toPanelId: "p2" })).toEqual({ toPanelId: "p2" });
  });

  it("writeAudit пише в базата само шифротекст", async () => {
    await writeAudit({ actorTag: "BOT", action: "TICKET_ESCALATED", serverId: "s", metadata: { reason: SECRET } });
    const { metadata } = prismaMock.auditLog.create.mock.calls[0][0].data;
    expect(JSON.stringify(metadata)).not.toContain("решено");
    expect(openText(metadata.reason)).toBe(SECRET);
  });

  it("openAuditMetadata отваря причината; стар открит ред и други действия се връщат непроменени", () => {
    const sealed = scrubAuditMetadata("TICKET_ESCALATED", { reason: SECRET });
    expect(openAuditMetadata("TICKET_ESCALATED", sealed)).toEqual({ reason: SECRET, hasReason: true });
    const old = { fromPanelId: "p1", reason: "стар открит текст" };
    expect(openAuditMetadata("TICKET_ESCALATED", old)).toEqual(old);
    const other = { reason: "NO_PROGRESS" };
    expect(openAuditMetadata("BACKUP_RESTORE_FAILED", other)).toBe(other);
    expect(openAuditMetadata("TICKET_ESCALATED", null)).toBeNull();
    // неотворим шифротекст → без текст, не хвърля
    expect(openAuditMetadata("TICKET_ESCALATED", { reason: `enc1:${"0".repeat(24)}:${"0".repeat(32)}:00` }).reason).toBeNull();
  });

  it("ескалацията от бота пише reason: sealText(…), а таблото отваря метаданните през openAuditMetadata", () => {
    const bot = FILES.find((f) => f.rel === "routes/bot.js").code;
    expect(bot).toMatch(/action:\s*"TICKET_ESCALATED"[\s\S]{0,400}reason:\s*sealText\(/);
    const admin = FILES.find((f) => f.rel === "routes/admin.js").code;
    expect(admin).toMatch(/openAuditMetadata\(/);
  });
});

// ─── ABUSE_REPORT (RT318-4): reason/details запечатани, не в чист текст ───
describe("ABUSE_REPORT — запечатани reason и details", () => {
  it("scrub запечатва reason и details; не пре-шифрова вече запечатано", () => {
    const out = scrubAuditMetadata("ABUSE_REPORT", { targetType: "user", reason: SECRET, details: SECRET });
    expect(JSON.stringify(out)).not.toContain("решено");
    expect(isSealed(out.reason)).toBe(true);
    expect(isSealed(out.details)).toBe(true);
    expect(out.targetType).toBe("user");
    expect(scrubAuditMetadata("ABUSE_REPORT", { reason: out.reason, details: out.details })).toMatchObject({ reason: out.reason, details: out.details });
  });

  it("openAuditMetadata отваря и двете; стар открит ред се чете непроменен", () => {
    const sealed = scrubAuditMetadata("ABUSE_REPORT", { reason: SECRET, details: "подробности" });
    expect(openAuditMetadata("ABUSE_REPORT", sealed)).toMatchObject({ reason: SECRET, details: "подробности" });
    const old = { targetType: "user", reason: "стар открит текст", details: "стар" };
    expect(openAuditMetadata("ABUSE_REPORT", old)).toEqual(old);
  });

  it("gdpr.js запечатва reason/details при записа на ABUSE_REPORT", () => {
    const gdpr = FILES.find((f) => f.rel === "routes/gdpr.js").code;
    expect(gdpr).toMatch(/action:\s*"ABUSE_REPORT"[\s\S]{0,600}reason:\s*sealText\([\s\S]{0,200}details:\s*sealText\(/);
  });
});

describe("writeAudit — предпазителят в дълбочина", () => {
  it("TICKET_CLOSED с текст в reason → в базата отива само hasReason", async () => {
    await writeAudit({ actorId: "u", action: "TICKET_CLOSED", serverId: "s", targetId: "t", metadata: { reason: SECRET, source: "bot" } });
    const { data } = prismaMock.auditLog.create.mock.calls[0][0];
    expect(JSON.stringify(data)).not.toContain("решено");
    expect(data.metadata).toEqual({ hasReason: true, source: "bot" });
  });

  it("APPLICATION_APPROVED с note → hasNote; via се пази", async () => {
    await writeAudit({ actorTag: "BOT", action: "APPLICATION_APPROVED", serverId: "s", targetId: "a", metadata: { note: SECRET, via: "discord_button" } });
    expect(prismaMock.auditLog.create.mock.calls[0][0].data.metadata).toEqual({ hasNote: true, via: "discord_button" });
  });

  it("действие извън списъка не се променя", async () => {
    await writeAudit({ actorTag: "SYSTEM", action: "BACKUP_RESTORE_FAILED", metadata: { reason: "NO_PROGRESS" } });
    expect(prismaMock.auditLog.create.mock.calls[0][0].data.metadata).toEqual({ reason: "NO_PROGRESS" });
  });
});

// ─── Статичен гейт ───────────────────────────────────────────────────────────
const SRC = join(dirname(fileURLToPath(import.meta.url)), "..");
function listFiles(dir) {
  const out = [];
  for (const n of readdirSync(dir)) {
    if (n === "__tests__" || n === "node_modules") continue;
    const p = join(dir, n);
    if (statSync(p).isDirectory()) out.push(...listFiles(p));
    else if (p.endsWith(".js")) out.push(p);
  }
  return out;
}
const FILES = listFiles(SRC).map((p) => ({
  rel: relative(SRC, p).replaceAll("\\", "/"),
  code: readFileSync(p, "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:\\'"`])\/\/.*$/gm, "$1"),
}));

function balanced(src, i) {
  const open = src[i];
  const close = { "(": ")", "{": "}", "[": "]" }[open];
  let depth = 0;
  let q = null;
  for (let k = i; k < src.length; k++) {
    const c = src[k];
    if (q) { if (c === "\\") { k++; continue; } if (c === q) q = null; continue; }
    if (c === '"' || c === "'" || c === "`") { q = c; continue; }
    if (c === open) depth++;
    else if (c === close) { depth--; if (depth === 0) return src.slice(i, k + 1); }
  }
  return src.slice(i);
}
// Ключовете на най-външния обект в блок `{ … }` (без вложените обекти и без низове).
function topKeys(obj) {
  let depth = 0;
  let q = null;
  let flat = "";
  for (let k = 0; k < obj.length; k++) {
    const c = obj[k];
    if (q) { if (c === "\\") { k++; continue; } if (c === q) q = null; continue; }
    if (c === '"' || c === "'" || c === "`") { q = c; continue; }
    if ("{[(".includes(c)) { depth++; if (depth > 1) flat += " "; continue; }
    if ("}])".includes(c)) { depth--; continue; }
    if (depth === 1) flat += c;
  }
  return flat.split(",").map((p) => p.trim().split(/[:\s]/)[0]).filter(Boolean);
}
const TEXT_KEYS = ["note", "reason", "closeReason", "reviewNote", "feedbackComment"];
const ALWAYS_TEXT_KEYS = ["closeReason", "reviewNote", "feedbackComment"]; // запечатани полета — в одита никога, при никое действие
const TARGET_RE = /\b(?:TICKET_CLOSED|TICKET_AUTO_CLOSED|TICKET_ESCALATED|ABUSE_REPORT|APPLICATION_(?:APPROVED|DENIED|\$\{)\w*)/;

// Намира всеки `auditLog.create(…)` / `writeAudit(…)` и връща действието + ключовете на metadata.
function auditCalls(code) {
  const out = [];
  for (const m of code.matchAll(/(?:\bauditLog\.create|\bwriteAudit)\(/g)) {
    const args = balanced(code, m.index + m[0].length - 1);
    const mm = /\bmetadata\s*(?::\s*|(?=[,}]))/.exec(args);
    let keys = [];
    let dynamic = false;
    if (mm) {
      const rest = args.slice(mm.index + mm[0].length);
      if (rest[0] === "{") keys = topKeys(balanced(rest, 0));
      else dynamic = true; // metadata: променлива/израз — не се вижда
    }
    out.push({ idx: m.index, args, keys, dynamic, target: TARGET_RE.test(args) });
  }
  return out;
}
function violations(rel, code) {
  const bad = [];
  for (const c of auditCalls(code)) {
    let forbidden = c.target ? TEXT_KEYS : ALWAYS_TEXT_KEYS;
    // TICKET_ESCALATED: причината живее само в одита и се пази ЗАПЕЧАТАНА — `reason: sealText(…)` е позволено.
    if (/\b(?:TICKET_ESCALATED|ABUSE_REPORT)\b/.test(c.args) && /\breason\s*:\s*sealText\(/.test(c.args)) forbidden = forbidden.filter((k) => k !== "reason");
    const hit = c.keys.filter((k) => forbidden.includes(k));
    if (hit.length) bad.push(`${rel}: ${hit.join(",")} (${c.args.replace(/\s+/g, " ").slice(0, 90)})`);
  }
  return bad;
}

describe("статичен гейт: одитните записи за свободен текст носят само флаг", () => {
  it("(санити) гейтът вижда целевите записи — иначе минава на празно", () => {
    const seen = FILES.flatMap((f) => auditCalls(f.code).filter((c) => c.target).map(() => f.rel));
    expect(seen.length).toBeGreaterThanOrEqual(4);
    for (const rel of ["lib/ticketClose.js", "routes/applications.js", "routes/bot.js"]) expect(seen, rel).toContain(rel);
  });

  it("никой одитен запис за тези действия не носи note/reason/closeReason/reviewNote/feedbackComment", () => {
    const bad = FILES.flatMap((f) => violations(f.rel, f.code));
    expect(bad, "свободен текст в audit_logs — пиши hasNote/hasReason").toEqual([]);
  });

  it("(в паметта) гейтът хваща и стария запис, и пропуск с shorthand", () => {
    const old = 'await writeAudit({ action: "TICKET_CLOSED", metadata: { reason, source } });';
    expect(violations("x.js", old)).toHaveLength(1);
    const old2 = "await prisma.auditLog.create({ data: { action: `APPLICATION_${s}`, metadata: { note } } });";
    expect(violations("x.js", old2)).toHaveLength(1);
    const fine = 'await writeAudit({ action: "TICKET_CLOSED", metadata: { hasReason: Boolean(reason), source } });';
    expect(violations("x.js", fine)).toEqual([]);
    const esc = 'await writeAudit({ action: "TICKET_ESCALATED", metadata: { toPanelId, hasReason: true, reason: sealText(reason) } });';
    expect(violations("x.js", esc)).toEqual([]);
    expect(violations("x.js", 'await writeAudit({ action: "TICKET_ESCALATED", metadata: { reason } });')).toHaveLength(1);
    expect(violations("x.js", 'await writeAudit({ action: "TICKET_CLOSED", metadata: { reason: sealText(reason) } });')).toHaveLength(1);
    const enumerated = 'await writeAudit({ action: "BACKUP_RESTORE_FAILED", metadata: { reason: "NO_PROGRESS" } });';
    expect(violations("x.js", enumerated)).toEqual([]);
  });
});
