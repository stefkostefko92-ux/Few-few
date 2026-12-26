// backend/src/__tests__/encryptionKeyCheck.test.js
// VP4(3), 3.18.0 кръг 2 — решение на собственика: fail-closed. При старт backend-ът взема извадка от
// запечатани редове (`enc1:` — ticket_messages.content, tickets.closeReason; до 20 най-нови; резервно
// колоните без префикс) и опитва да ги отвори с текущия ENCRYPTION_KEY (RT318-1: ok при поне един).
// Не се отваря нито един → health 503 { encryption: "key_mismatch" } + известие
// до собственика (без ключа) + ред в лога. Причината: нови записи със сменен ключ смесват два ключа
// в базата и старите стават нечетими. Без `enc1:` редове (нова инсталация) → нищо.
// Писан ПРЕДИ кода.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { randomBytes } from "node:crypto";

vi.mock("../lib/prisma.js", () => ({ prisma: {} }));
vi.mock("../services/botNotifier.js", () => ({ dmUser: vi.fn(), notifyBot: vi.fn() }));

const KEY_A = randomBytes(32).toString("hex");
const KEY_B = randomBytes(32).toString("hex");
const savedKey = process.env.ENCRYPTION_KEY;

async function load() {
  vi.resetModules();
  return import("../lib/encryptionKeyCheck.js");
}
async function sealWith(key, text) {
  process.env.ENCRYPTION_KEY = key;
  vi.resetModules();
  const { sealText } = await import("../lib/textAtRest.js");
  return sealText(text);
}
// RT318-1: проверката чете до 20 най-нови реда на колона (findMany, orderBy createdAt desc).
// ticket.findMany обслужва и closeReason, и archiveHtml — отговорът зависи от select.
function fakeDb({ messages = [], closeReasons = [], bots = [], mfa = [], transcripts = [], fail = false } = {}) {
  const q = (fn) => vi.fn(async (args) => { if (fail) throw new Error("db down"); return fn(args); });
  return {
    ticketMessage: { findMany: q(() => messages.map((content) => ({ content }))) },
    ticket: {
      findMany: q(({ select }) => (select.closeReason
        ? closeReasons.map((closeReason) => ({ closeReason }))
        : transcripts.map((archiveHtml) => ({ archiveHtml })))),
    },
    server: { findMany: q(() => bots.map((customBotToken) => ({ customBotToken }))) },
    user: { findMany: q(() => mfa.map((mfaSecret) => ({ mfaSecret }))) },
  };
}
// Шифротекст във формата на lib/crypto.js, но с боклук вместо тяло — „повреден“ ред.
const CORRUPT = "enc1:" + "a".repeat(24) + ":" + "b".repeat(32) + ":" + "cd";

let errSpy;
beforeEach(() => { errSpy = vi.spyOn(console, "error").mockImplementation(() => {}); });
afterEach(() => {
  vi.restoreAllMocks();
  if (savedKey === undefined) delete process.env.ENCRYPTION_KEY; else process.env.ENCRYPTION_KEY = savedKey;
});

describe("VP4(3) — проверка на ENCRYPTION_KEY при старт", () => {
  it("редът се отваря с текущия ключ → ok, без известие", async () => {
    const sealed = await sealWith(KEY_A, "здрасти");
    process.env.ENCRYPTION_KEY = KEY_A;
    const m = await load();
    const alert = vi.fn();
    expect(await m.checkEncryptionKey({ db: fakeDb({ messages: [sealed] }), alert })).toBe("ok");
    expect(m.encryptionKeyMismatch()).toBe(false);
    expect(alert).not.toHaveBeenCalled();
  });

  it("сменен ключ → key_mismatch, известие без ключа, ред в лога", async () => {
    const sealed = await sealWith(KEY_A, "здрасти");
    process.env.ENCRYPTION_KEY = KEY_B;
    const m = await load();
    const alert = vi.fn();
    expect(await m.checkEncryptionKey({ db: fakeDb({ messages: [sealed] }), alert })).toBe("key_mismatch");
    expect(m.encryptionKeyMismatch()).toBe(true);
    expect(alert).toHaveBeenCalledTimes(1);
    const sent = JSON.stringify(alert.mock.calls);
    for (const k of [KEY_A, KEY_B, sealed]) expect(sent).not.toContain(k);
    const logged = errSpy.mock.calls.flat().join(" ");
    expect(logged).toMatch(/ENCRYPTION_KEY/);
    for (const k of [KEY_A, KEY_B, sealed]) expect(logged).not.toContain(k);
  });

  it("без ключ при запечатани редове → key_mismatch (fail-closed)", async () => {
    const sealed = await sealWith(KEY_A, "здрасти");
    delete process.env.ENCRYPTION_KEY;
    const m = await load();
    expect(await m.checkEncryptionKey({ db: fakeDb({ messages: [sealed] }), alert: vi.fn() })).toBe("key_mismatch");
  });

  it("няма съобщение, но има запечатана причина за затваряне → проверява нея", async () => {
    const sealed = await sealWith(KEY_A, "решено");
    process.env.ENCRYPTION_KEY = KEY_B;
    const m = await load();
    const db = fakeDb({ closeReasons: [sealed] });
    expect(await m.checkEncryptionKey({ db, alert: vi.fn() })).toBe("key_mismatch");
    expect(db.ticketMessage.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { content: { startsWith: "enc1:" } }, select: { content: true }, orderBy: { createdAt: "desc" }, take: 20,
    }));
  });

  it("нова инсталация (няма enc1: редове) → no_sealed_rows, без известие, health здрав", async () => {
    process.env.ENCRYPTION_KEY = KEY_B;
    const m = await load();
    const alert = vi.fn();
    expect(await m.checkEncryptionKey({ db: fakeDb(), alert })).toBe("no_sealed_rows");
    expect(m.encryptionKeyMismatch()).toBe(false);
    expect(alert).not.toHaveBeenCalled();
  });

  it("базата е недостъпна → unknown, не се запомня (следващото извикване опитва пак)", async () => {
    const sealed = await sealWith(KEY_A, "здрасти");
    process.env.ENCRYPTION_KEY = KEY_B;
    const m = await load();
    expect(await m.ensureEncryptionKeyChecked({ db: fakeDb({ fail: true }), alert: vi.fn() })).toBe("unknown");
    expect(m.encryptionKeyMismatch()).toBe(false);
    expect(await m.ensureEncryptionKeyChecked({ db: fakeDb({ messages: [sealed] }), alert: vi.fn() })).toBe("key_mismatch");
  });

  it("ensureEncryptionKeyChecked прави една заявка за процес след успешна проверка", async () => {
    const sealed = await sealWith(KEY_A, "здрасти");
    process.env.ENCRYPTION_KEY = KEY_A;
    const m = await load();
    const db = fakeDb({ messages: [sealed] });
    await m.ensureEncryptionKeyChecked({ db, alert: vi.fn() });
    await m.ensureEncryptionKeyChecked({ db, alert: vi.fn() });
    expect(db.ticketMessage.findMany).toHaveBeenCalledTimes(1);
  });
});

// RT318-1 — един ред не е присъда: стар открит текст с „enc1:“ даваше no_sealed_rows завинаги, а един
// повреден ред при верен ключ — 503 на health (DoS). Писани ПРЕДИ поправката.
describe("RT318-1 — извадка от редове, не един ред", () => {
  it("(а) един повреден (най-нов) + един добър ред → ok, без известие", async () => {
    const good = await sealWith(KEY_A, "здрасти");
    process.env.ENCRYPTION_KEY = KEY_A;
    const m = await load();
    const alert = vi.fn();
    expect(await m.checkEncryptionKey({ db: fakeDb({ messages: [CORRUPT, good] }), alert })).toBe("ok");
    expect(m.encryptionKeyMismatch()).toBe(false);
    expect(alert).not.toHaveBeenCalled();
  });

  it("(б) нито един запечатан ред не се отваря → key_mismatch", async () => {
    const a = await sealWith(KEY_A, "едно");
    const b = await sealWith(KEY_A, "друго");
    process.env.ENCRYPTION_KEY = KEY_B;
    const m = await load();
    expect(await m.checkEncryptionKey({ db: fakeDb({ messages: [CORRUPT, a], closeReasons: [b] }), alert: vi.fn() })).toBe("key_mismatch");
    expect(m.encryptionKeyMismatch()).toBe(true);
  });

  it("(в) открит текст, започващ с „enc1:“, не е шифротекст → не е mismatch; по-стар запечатан ред решава", async () => {
    const good = await sealWith(KEY_A, "здрасти");
    process.env.ENCRYPTION_KEY = KEY_A;
    const m = await load();
    expect(await m.checkEncryptionKey({ db: fakeDb({ messages: ["enc1: бележка на човек"] }), alert: vi.fn() })).toBe("no_sealed_rows");
    expect(m.encryptionKeyMismatch()).toBe(false);
    expect(await m.checkEncryptionKey({ db: fakeDb({ messages: ["enc1: бележка", good] }), alert: vi.fn() })).toBe("ok");
  });

  it("(г) no_sealed_rows не се кешира: след прозореца проверката тича пак и вижда новия ред", async () => {
    const sealed = await sealWith(KEY_A, "здрасти");
    process.env.ENCRYPTION_KEY = KEY_B;
    const m = await load();
    const empty = fakeDb();
    expect(await m.ensureEncryptionKeyChecked({ db: empty, alert: vi.fn(), now: () => 0 })).toBe("no_sealed_rows");
    // В прозореца (публичен health без лимитер) — без нови заявки към базата.
    const full = fakeDb({ messages: [sealed] });
    expect(await m.ensureEncryptionKeyChecked({ db: full, alert: vi.fn(), now: () => 1_000 })).toBe("no_sealed_rows");
    expect(full.ticketMessage.findMany).not.toHaveBeenCalled();
    expect(await m.ensureEncryptionKeyChecked({ db: full, alert: vi.fn(), now: () => 61_000 })).toBe("key_mismatch");
    expect(m.encryptionKeyMismatch()).toBe(true);
  });

  it("резервно: без enc1: редове проверява колона без префикс (customBotToken)", async () => {
    const token = (await sealWith(KEY_A, "bot-token-value")).slice("enc1:".length);
    process.env.ENCRYPTION_KEY = KEY_A;
    let m = await load();
    expect(await m.checkEncryptionKey({ db: fakeDb({ bots: [token] }), alert: vi.fn() })).toBe("ok");
    process.env.ENCRYPTION_KEY = KEY_B;
    m = await load();
    expect(await m.checkEncryptionKey({ db: fakeDb({ bots: [token] }), alert: vi.fn() })).toBe("key_mismatch");
  });

  it("резервно: стар открит токен (не във формата) не е mismatch", async () => {
    process.env.ENCRYPTION_KEY = KEY_B;
    const m = await load();
    expect(await m.checkEncryptionKey({ db: fakeDb({ bots: ["plain.legacy.token"], mfa: ["JBSWY3DPEHPK3PXP"] }), alert: vi.fn() })).toBe("no_sealed_rows");
  });
});

// index.js не се зарежда в unit тест (вдига целия сървър) — затова връзката с /api/health се пази по кода.
describe("VP4(3) — /api/health носи проверката", () => {
  it("health чака ensureEncryptionKeyChecked и при несъвпадение връща 503 { encryption: \"key_mismatch\" }; стартът я пуска", async () => {
    const { readFileSync } = await import("node:fs");
    const src = readFileSync(new URL("../index.js", import.meta.url), "utf8");
    const health = src.slice(src.indexOf('app.get("/api/health"'), src.indexOf("// ─── Routes"));
    expect(health).toMatch(/await ensureEncryptionKeyChecked\(\)/);
    expect(health).toMatch(/encryptionKeyMismatch\(\)/);
    expect(health).toMatch(/status\(503\)\.json\(\{[^}]*encryption: "key_mismatch"/);
    const listen = src.slice(src.indexOf("app.listen("));
    expect(listen).toMatch(/ensureEncryptionKeyChecked\(\)/);
  });
});
