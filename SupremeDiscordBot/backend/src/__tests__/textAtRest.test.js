// backend/src/__tests__/textAtRest.test.js
// К2 (docs/AGENCY_REMOVAL_SPEC.md, релийз 3.18.0): текстът на тикетите и кандидатурите при покой.
//
// Тези тестове се писаха ПЪРВО — `lib/textAtRest.js` още не съществува. Всеки тест внася модула
// сам (`await import` вътре в теста), така че липсващият модул чупи теста поотделно, а не файла.
//
// Какво се пази тук (К2.1, К2.6): форматът `enc1:` + iv:tag:тяло; нула промяна за null/undefined/"";
// стар открит текст (и ако прилича на шифротекст на crypto.js) се връща НЕПРОМЕНЕН — иначе
// потребител, който е написал „ab12…:…:…“, губи съобщението си; грешен/липсващ ключ → null и
// шифротекстът никога не се сервира.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const KEY = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";
const OTHER_KEY = "fedcba9876543210fedcba9876543210fedcba9876543210fedcba9876543210";
const SEALED_RE = /^enc1:[0-9a-f]{24}:[0-9a-f]{32}:[0-9a-f]+$/i;
// Форма на шифротекста на lib/crypto.js БЕЗ префикс — какво би написал потребител.
const HEX_LOOKALIKE = "0123456789abcdef01234567:0123456789abcdef0123456789abcdef:deadbeef00";
const ERASED = "[erased]";

const load = () => import("../lib/textAtRest.js");

beforeEach(() => { process.env.ENCRYPTION_KEY = KEY; });
afterEach(() => { process.env.ENCRYPTION_KEY = KEY; vi.restoreAllMocks(); });

/** Печата с ключ A, после отваря с ключ B (или без ключ). */
async function sealThenOpenWith(plain, otherKey) {
  const { sealText, openText } = await load();
  const sealed = sealText(plain);
  if (otherKey === undefined) delete process.env.ENCRYPTION_KEY; else process.env.ENCRYPTION_KEY = otherKey;
  return { sealed, opened: openText(sealed) };
}

describe("К2.1 sealText", () => {
  it("null, undefined и \"\" минават без промяна", async () => {
    const { sealText } = await load();
    expect(sealText(null)).toBeNull();
    expect(sealText(undefined)).toBeUndefined();
    expect(sealText("")).toBe("");
  });

  it("непразен текст става `enc1:` + iv:tag:тяло и не носи открития текст", async () => {
    const { sealText } = await load();
    const out = sealText("Здравей, имам проблем с плащането");
    expect(out).toMatch(SEALED_RE);
    expect(out).not.toContain("плащането");
  });

  it("ползва String(s): число се запечатва и се отваря като низ", async () => {
    const { sealText, openText } = await load();
    expect(openText(sealText(12345))).toBe("12345");
  });

  it("всяко запечатване е със свеж IV, а двете се отварят еднакво", async () => {
    const { sealText, openText } = await load();
    const a = sealText("същият текст");
    const b = sealText("същият текст");
    expect(a).not.toBe(b);
    expect(openText(a)).toBe("същият текст");
    expect(openText(b)).toBe("същият текст");
  });

  it("кръгов път: кирилица, емотикони, нови редове и 4000 знака", async () => {
    const { sealText, openText } = await load();
    for (const s of ["Привет → здравей 👋\nвтори ред\t(табулация)", "x".repeat(4000), " ", "0"]) {
      expect(openText(sealText(s))).toBe(s);
    }
  });

  it("текст, който прилича на шифротекст или носи `enc1:`, се запечатва и се връща цял (не става null)", async () => {
    const { sealText, openText } = await load();
    for (const s of [HEX_LOOKALIKE, "enc1:здравей", sealText("вътрешен")]) {
      const sealed = sealText(s);
      expect(sealed).toMatch(SEALED_RE);
      expect(openText(sealed)).toBe(s);
    }
  });

  it("без ENCRYPTION_KEY хвърля — никога не връща открития текст като „запечатан“", async () => {
    const { sealText } = await load();
    delete process.env.ENCRYPTION_KEY;
    expect(() => sealText("тайна")).toThrow();
  });
});

describe("К2.1 openText", () => {
  it("null, undefined и \"\" минават без промяна", async () => {
    const { openText } = await load();
    expect(openText(null)).toBeNull();
    expect(openText(undefined)).toBeUndefined();
    expect(openText("")).toBe("");
  });

  it("стар открит текст се връща непроменен", async () => {
    const { openText } = await load();
    for (const s of ["обикновен стар текст", ERASED, "съдържа enc1 в средата", "enc1:не-е-нашият-формат"]) {
      expect(openText(s)).toBe(s);
    }
  });

  it("открит текст, който прилича на hex шифротекст (без префикс), се връща непроменен, не null", async () => {
    const { openText } = await load();
    expect(openText(HEX_LOOKALIKE)).toBe(HEX_LOOKALIKE);
    expect(openText("a".repeat(24) + ":" + "b".repeat(32) + ":")).toBe("a".repeat(24) + ":" + "b".repeat(32) + ":");
  });

  it("главни букви в hex частта също се отварят (регексът е с /i)", async () => {
    const { sealText, openText } = await load();
    const sealed = sealText("главни");
    const upper = "enc1:" + sealed.slice(5).toUpperCase();
    expect(openText(upper)).toBe("главни");
  });

  it("грешен ключ → null; шифротекстът НИКОГА не се връща", async () => {
    const { sealed, opened } = await sealThenOpenWith("лично съобщение", OTHER_KEY);
    expect(sealed).toMatch(SEALED_RE);
    expect(opened).toBeNull();
  });

  it("липсващ ключ → null; шифротекстът НИКОГА не се връща", async () => {
    const { opened } = await sealThenOpenWith("лично съобщение", undefined);
    expect(opened).toBeNull();
  });

  it("пипнат шифротекст (авторизационният етикет не съвпада) → null", async () => {
    const { sealText, openText } = await load();
    const sealed = sealText("непроменено");
    const parts = sealed.split(":"); // ["enc1", iv, tag, тяло]
    expect(parts).toHaveLength(4);
    parts[2] = (parts[2][0] === "0" ? "1" : "0") + parts[2].slice(1);
    expect(openText(parts.join(":"))).toBeNull();
  });

  it("с правилна форма, но празно тяло → null, не шифротекст", async () => {
    const { openText } = await load();
    const shaped = "enc1:" + "0".repeat(24) + ":" + "0".repeat(32) + ":";
    expect(openText(shaped)).toBeNull();
  });

  it("при провал пише точно ЕДИН ред в лога", async () => {
    // Свеж модул: ако имплементацията дедуплицира „веднъж на процес“, първият провал пак се чува.
    vi.resetModules();
    const spies = ["log", "info", "warn", "error", "debug"].map((m) => vi.spyOn(console, m).mockImplementation(() => {}));
    const { sealText, openText } = await load();
    const sealed = sealText("лично съобщение");
    process.env.ENCRYPTION_KEY = OTHER_KEY;
    expect(openText(sealed)).toBeNull();
    const lines = spies.reduce((n, s) => n + s.mock.calls.length, 0);
    expect(lines).toBe(1);
    const logged = spies.flatMap((s) => s.mock.calls).map((c) => c.join(" ")).join("\n");
    expect(logged).not.toContain("лично съобщение");
  });
});

describe("К2.1 isSealed", () => {
  it("true само за наш шифротекст с префикс", async () => {
    const { sealText, isSealed } = await load();
    expect(isSealed(sealText("текст"))).toBe(true);
  });

  it("false за null, undefined, \"\", открит текст, ERASED и hex-подобен текст без префикс", async () => {
    const { isSealed } = await load();
    for (const v of [null, undefined, "", "обикновен текст", ERASED, HEX_LOOKALIKE, 42, {}, []]) {
      expect(isSealed(v)).toBe(false);
    }
  });
});

describe("К2.1 sealAnswers / openAnswers", () => {
  const answers = { q1: "Иван", q2: ["а", "б"], q3: { вложено: true }, q4: "enc1:това-е-отговор" };

  it("sealAnswers дава низ `enc1:…`, без открития текст (стойност за Json колона)", async () => {
    const { sealAnswers } = await load();
    const out = sealAnswers(answers);
    expect(typeof out).toBe("string");
    expect(out).toMatch(SEALED_RE);
    expect(out).not.toContain("Иван");
  });

  it("кръгов път връща дълбоко равен обект", async () => {
    const { sealAnswers, openAnswers } = await load();
    expect(openAnswers(sealAnswers(answers))).toEqual(answers);
  });

  it("стар ред (обект) и маркерът ERASED минават без промяна", async () => {
    const { openAnswers } = await load();
    const legacy = { q1: "стар отговор" };
    const erased = { [ERASED]: true };
    expect(openAnswers(legacy)).toEqual(legacy);
    expect(openAnswers(erased)).toEqual(erased);
  });

  it("грешен или липсващ ключ → null, не низът `enc1:…`", async () => {
    const { sealAnswers, openAnswers } = await load();
    const sealed = sealAnswers(answers);
    process.env.ENCRYPTION_KEY = OTHER_KEY;
    expect(openAnswers(sealed)).toBeNull();
    delete process.env.ENCRYPTION_KEY;
    expect(openAnswers(sealed)).toBeNull();
  });

  it("null остава null", async () => {
    const { openAnswers } = await load();
    expect(openAnswers(null)).toBeNull();
  });
});

describe("К2.1 мапъри", () => {
  async function fixtures() {
    const { sealText, sealAnswers } = await load();
    return {
      sealText, sealAnswers,
      ticket: () => ({
        id: "t1", number: 7, status: "CLOSED",
        feedbackComment: sealText("Благодаря, всичко мина добре"),
        closeReason: sealText("решено"),
        messages: [
          { id: "m1", authorTag: "иван#0", content: sealText("запечатано съобщение"), originalContent: sealText("първо съобщение"), attachments: [sealText("https://cdn.discordapp.com/a/секретен-файл.png"), "https://cdn.discordapp.com/b/стар.png"] },
          { id: "m2", authorTag: "мария#0", content: "стар открит текст", originalContent: null, attachments: [] },
          { id: "m3", authorTag: "бот#0", content: "", originalContent: null, attachments: [sealText("https://cdn.discordapp.com/c/само-файл.png")] },
          { id: "m4", authorTag: "ана#0", content: HEX_LOOKALIKE, originalContent: null, attachments: [] },
        ],
        application: { id: "a1", answers: sealAnswers({ q1: "отговор" }), reviewNote: sealText("силен кандидат") },
      }),
    };
  }

  it("openTicketMessages отваря content, originalContent и всеки елемент на attachments", async () => {
    const { openTicketMessages } = await load();
    const { ticket } = await fixtures();
    const out = openTicketMessages(ticket());
    expect(out.id).toBe("t1");
    expect(out.messages.map((m) => m.content)).toEqual(["запечатано съобщение", "стар открит текст", "", HEX_LOOKALIKE]);
    expect(out.messages[0].originalContent).toBe("първо съобщение");
    expect(out.messages[1].originalContent).toBeNull();
    expect(out.messages[0].attachments).toEqual(["https://cdn.discordapp.com/a/секретен-файл.png", "https://cdn.discordapp.com/b/стар.png"]);
    expect(out.messages[2].attachments).toEqual(["https://cdn.discordapp.com/c/само-файл.png"]);
    expect(out.messages[0].authorTag).toBe("иван#0");
  });

  it("openTicketMessages не мутира входа и връща копия", async () => {
    const { openTicketMessages } = await load();
    const { ticket } = await fixtures();
    const input = ticket();
    const snapshot = JSON.parse(JSON.stringify(input));
    const out = openTicketMessages(input);
    expect(input).toEqual(snapshot);
    expect(out).not.toBe(input);
    expect(out.messages[0]).not.toBe(input.messages[0]);
  });

  it("openTicketMessages: тикет без messages и null не гърмят", async () => {
    const { openTicketMessages } = await load();
    expect(openTicketMessages({ id: "t9" })).toEqual({ id: "t9" });
    expect(openTicketMessages(null)).toBeNull();
  });

  it("openTicketMessages с грешен ключ: текстът е null, `enc1:` не излиза никъде", async () => {
    const { openTicketMessages } = await load();
    const { ticket } = await fixtures();
    const input = ticket();
    process.env.ENCRYPTION_KEY = OTHER_KEY;
    const out = openTicketMessages(input);
    expect(out.messages[0].content).toBeNull();
    expect(out.messages[0].originalContent).toBeNull();
    expect(JSON.stringify(out.messages)).not.toContain("enc1:");
    // Откритите стари редове се четат и без ключ.
    expect(out.messages[1].content).toBe("стар открит текст");
  });

  it("openTicket отваря съобщенията, feedbackComment, closeReason и вложената кандидатура", async () => {
    const { openTicket } = await load();
    const { ticket } = await fixtures();
    const out = openTicket(ticket());
    expect(out.feedbackComment).toBe("Благодаря, всичко мина добре");
    expect(out.closeReason).toBe("решено");
    expect(out.messages[0].content).toBe("запечатано съобщение");
    expect(out.application.answers).toEqual({ q1: "отговор" });
    expect(out.application.reviewNote).toBe("силен кандидат");
    expect(out.number).toBe(7);
  });

  it("openTicket: ticket.application = null и липсващи полета остават такива", async () => {
    const { openTicket } = await load();
    const out = openTicket({ id: "t2", application: null, feedbackComment: null, closeReason: null });
    expect(out).toEqual({ id: "t2", application: null, feedbackComment: null, closeReason: null });
  });

  it("openTicket не пипа служебните бележки: стойност, подобна на шифротекст, не става null", async () => {
    const { openTicket } = await load();
    const out = openTicket({ id: "t3", creator: { id: "u1", adminNote: HEX_LOOKALIKE, blacklistReason: "спам" } });
    expect(out.creator).toEqual({ id: "u1", adminNote: HEX_LOOKALIKE, blacklistReason: "спам" });
  });

  it("openTicket с грешен ключ: нищо не се сервира като шифротекст", async () => {
    const { openTicket } = await load();
    const { ticket } = await fixtures();
    const input = ticket();
    process.env.ENCRYPTION_KEY = OTHER_KEY;
    const out = openTicket(input);
    expect(out.feedbackComment).toBeNull();
    expect(out.closeReason).toBeNull();
    expect(out.application.answers).toBeNull();
    expect(out.application.reviewNote).toBeNull();
    expect(JSON.stringify(out)).not.toContain("enc1:");
  });

  it("openApplication отваря answers и reviewNote; другите полета остават", async () => {
    const { openApplication, sealAnswers, sealText } = await load();
    const row = { id: "a1", status: "APPROVED", answers: sealAnswers({ q1: "да" }), reviewNote: sealText("добре дошъл"), reviewerId: "r1" };
    const out = openApplication(row);
    expect(out).toEqual({ id: "a1", status: "APPROVED", answers: { q1: "да" }, reviewNote: "добре дошъл", reviewerId: "r1" });
    expect(row.answers).toMatch(SEALED_RE); // входът не е мутиран
  });

  it("openApplication: стар обект, ERASED и reviewNote null минават непроменени; null ред остава null", async () => {
    const { openApplication } = await load();
    expect(openApplication({ id: "a2", answers: { q1: "стар" }, reviewNote: null })).toEqual({ id: "a2", answers: { q1: "стар" }, reviewNote: null });
    expect(openApplication({ id: "a3", answers: { [ERASED]: true }, reviewNote: null }).answers).toEqual({ [ERASED]: true });
    expect(openApplication(null)).toBeNull();
  });

  it("openApplication с грешен ключ: answers и reviewNote са null", async () => {
    const { openApplication, sealAnswers, sealText } = await load();
    const row = { id: "a1", answers: sealAnswers({ q1: "да" }), reviewNote: sealText("бележка") };
    process.env.ENCRYPTION_KEY = OTHER_KEY;
    const out = openApplication(row);
    expect(out.answers).toBeNull();
    expect(out.reviewNote).toBeNull();
    expect(JSON.stringify(out)).not.toContain("enc1:");
  });
});
