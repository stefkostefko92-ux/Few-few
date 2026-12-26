// backend/src/__tests__/mailer.test.js
// 3.18.0 — К17.1 „lib/mailer.js“ (docs/AGENCY_REMOVAL_SPEC.md, решение на собственика
// 17.12.2026: служебни известия по имейл през Brevo, доставчик в ЕС).
//
// Договорът:
//   • mailEnabled() = има BREVO_API_KEY и валиден MAIL_FROM;
//   • sendMail({ to, subject, text }) → POST https://api.brevo.com/v3/smtp/email,
//     заглавка `api-key`, таймаут 10 s, връща { ok, reason };
//   • изключен → { ok:false, reason:'mail_disabled' }, без мрежа;
//   • не пише адрес, тема или текст в лога.
//
// Тестовете са написани ПРЕДИ кода. Мрежата е изцяло подменена и на двата пътя, по
// които кодът може да излезе (axios И глобалния fetch), така че тестът не диктува
// кой от двата ползва — а проверява какво реално тръгва по жицата.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

// ─── Подменената мрежа ────────────────────────────────────────────────────────
const net = vi.hoisted(() => {
  const state = {
    calls: [],
    /** Какво връща „Brevo“ на следващото повикване. */
    reply: { status: 201, body: { messageId: "<m1@brevo>" } },
    /** Ако е зададено — повикването хвърля този error (мрежова грешка). */
    failWith: null,
    /** Таймаутите, които кодът е заявил (axios `timeout`). */
    axiosTimeouts: [],
  };
  const lower = (h = {}) => {
    const out = {};
    const entries = typeof h?.entries === "function" ? [...h.entries()] : Object.entries(h || {});
    for (const [k, v] of entries) out[String(k).toLowerCase()] = String(v);
    return out;
  };
  const bodyText = (d) => (d == null ? "" : typeof d === "string" ? d : JSON.stringify(d));

  async function record({ url, method, headers, data, timeout }) {
    state.calls.push({ url: String(url), method: String(method || "GET").toUpperCase(), headers: lower(headers), body: bodyText(data) });
    if (typeof timeout === "number") state.axiosTimeouts.push(timeout);
    if (state.failWith) throw state.failWith;
    return state.reply;
  }

  // axios: функция + .post/.request/.create; HTTP ≥400 се отхвърля като AxiosError.
  const axiosCall = async (cfg) => {
    const r = await record({ ...cfg });
    if (r.status >= 400) throw Object.assign(new Error(`Request failed with status code ${r.status}`), { isAxiosError: true, response: { status: r.status, data: r.body } });
    return { status: r.status, data: r.body, headers: {} };
  };
  const axios = Object.assign(vi.fn(axiosCall), {
    post: vi.fn(async (url, data, cfg = {}) => axiosCall({ ...cfg, url, data, method: "post" })),
    request: vi.fn(axiosCall),
    create: vi.fn(() => axios),
    isAxiosError: (e) => !!e?.isAxiosError,
    defaults: { headers: { common: {} } },
  });

  // fetch
  const fetchImpl = vi.fn(async (url, init = {}) => {
    const r = await record({ url: typeof url === "string" ? url : url?.url, method: init.method || "GET", headers: init.headers, data: init.body });
    return new Response(JSON.stringify(r.body ?? {}), { status: r.status, headers: { "content-type": "application/json" } });
  });
  return { state, axios, fetchImpl };
});
vi.mock("axios", () => ({ default: net.axios, __esModule: true }));

// ─── Помощници ────────────────────────────────────────────────────────────────
// Фалшивите стойности се сглобяват в движение (сканерът за тайни не ги харесва като литерали).
const API_KEY = ["xkeysib", "test", "0000", "unit"].join("-");
const FROM = "noreply@carbonstealth.eu";
const TO = "owner.secret.addr@example.org";
const SUBJECT = "Тема-маркер-7f3a за подизпълнител";
const TEXT = "Текст-маркер-91bc: променяме подизпълнителите.";

const saved = {};
function setEnv(over) {
  for (const k of ["BREVO_API_KEY", "MAIL_FROM"]) {
    if (!(k in saved)) saved[k] = process.env[k];
    if (over[k] === undefined) delete process.env[k]; else process.env[k] = over[k];
  }
}
async function loadMailer() {
  vi.resetModules();
  return import("../lib/mailer.js");
}
const send = (mailer, over = {}) => mailer.sendMail({ to: TO, subject: SUBJECT, text: TEXT, ...over });

beforeEach(() => {
  net.state.calls.length = 0;
  net.state.axiosTimeouts.length = 0;
  net.state.failWith = null;
  net.state.reply = { status: 201, body: { messageId: "<m1@brevo>" } };
  net.axios.mockClear(); net.axios.post.mockClear(); net.axios.request.mockClear();
  net.fetchImpl.mockClear();
  vi.stubGlobal("fetch", net.fetchImpl);
  setEnv({ BREVO_API_KEY: API_KEY, MAIL_FROM: FROM });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  for (const [k, v] of Object.entries(saved)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
});

// ═══════════════════════════════════════════════════════════════════════════
describe("К17.1 — mailEnabled()", () => {
  it("ключ + валиден подател → true", async () => {
    const mailer = await loadMailer();
    expect(mailer.mailEnabled()).toBe(true);
  });

  it("без BREVO_API_KEY → false", async () => {
    setEnv({ BREVO_API_KEY: undefined, MAIL_FROM: FROM });
    const mailer = await loadMailer();
    expect(mailer.mailEnabled()).toBe(false);
  });

  it("празен BREVO_API_KEY → false", async () => {
    setEnv({ BREVO_API_KEY: "  ", MAIL_FROM: FROM });
    const mailer = await loadMailer();
    expect(mailer.mailEnabled()).toBe(false);
  });

  it.each([undefined, "", "   ", "не-е-адрес", "без-маймунка.eu", "две@@маймунки.eu", "с интервал@example.eu"])(
    "невалиден MAIL_FROM (%j) → false",
    async (from) => {
      setEnv({ BREVO_API_KEY: API_KEY, MAIL_FROM: from });
      const mailer = await loadMailer();
      expect(mailer.mailEnabled()).toBe(false);
    },
  );

  it("стойностите се четат при извикване, не при зареждане на модула", async () => {
    setEnv({ BREVO_API_KEY: undefined, MAIL_FROM: undefined });
    const mailer = await loadMailer();
    expect(mailer.mailEnabled()).toBe(false);
    setEnv({ BREVO_API_KEY: API_KEY, MAIL_FROM: FROM });
    expect(mailer.mailEnabled()).toBe(true);
  });
});

// ═══════════════════════════════════════════════════════════════════════════
describe("К17.1 — sendMail: изключена поща", () => {
  it.each([
    ["без ключ", { BREVO_API_KEY: undefined, MAIL_FROM: FROM }],
    ["с невалиден подател", { BREVO_API_KEY: API_KEY, MAIL_FROM: "не-е-адрес" }],
  ])("%s → { ok:false, reason:'mail_disabled' } и нула мрежа", async (_name, env) => {
    setEnv(env);
    const mailer = await loadMailer();
    const r = await send(mailer);
    expect(r).toEqual({ ok: false, reason: "mail_disabled" });
    expect(net.state.calls).toHaveLength(0);
    expect(net.axios).not.toHaveBeenCalled();
    expect(net.axios.post).not.toHaveBeenCalled();
    expect(net.fetchImpl).not.toHaveBeenCalled();
  });
});

// ═══════════════════════════════════════════════════════════════════════════
describe("К17.1 — sendMail: заявката към Brevo", () => {
  it("един POST към https://api.brevo.com/v3/smtp/email със заглавка api-key", async () => {
    const mailer = await loadMailer();
    const r = await send(mailer);
    expect(r.ok).toBe(true);
    expect(net.state.calls).toHaveLength(1);
    const call = net.state.calls[0];
    expect(call.method).toBe("POST");
    expect(call.url).toBe("https://api.brevo.com/v3/smtp/email");
    expect(call.headers["api-key"]).toBe(API_KEY);
  });

  it("тялото носи получателя, подателя, темата и текста", async () => {
    const mailer = await loadMailer();
    await send(mailer);
    const body = net.state.calls[0].body;
    expect(body).toContain(TO);
    expect(body).toContain(FROM);
    expect(body).toContain(SUBJECT);
    expect(body).toContain(TEXT.replace(/\n/g, "\\n"));
  });

  it("ключът НЕ влиза в тялото на заявката", async () => {
    const mailer = await loadMailer();
    await send(mailer);
    expect(net.state.calls[0].body).not.toContain(API_KEY);
  });

  it("таймаутът е 10 секунди (axios `timeout` или AbortSignal.timeout/setTimeout за fetch)", async () => {
    const declared = [];
    const abortSpy = vi.spyOn(AbortSignal, "timeout");
    const timerSpy = vi.spyOn(globalThis, "setTimeout");
    const mailer = await loadMailer();
    await send(mailer);
    declared.push(...net.state.axiosTimeouts);
    declared.push(...abortSpy.mock.calls.map(([ms]) => ms));
    declared.push(...timerSpy.mock.calls.map(([, ms]) => ms));
    expect(declared).toContain(10000);
  });

  it("успех → { ok:true }", async () => {
    const mailer = await loadMailer();
    const r = await send(mailer);
    expect(r.ok).toBe(true);
  });
});

// ═══════════════════════════════════════════════════════════════════════════
describe("К17.1 — sendMail: провалите връщат { ok:false, reason }, не хвърлят", () => {
  it.each([400, 401, 429, 500, 503])("Brevo отговаря %i → ok:false с причина", async (status) => {
    net.state.reply = { status, body: { code: "error", message: "nope" } };
    const mailer = await loadMailer();
    const r = await send(mailer);
    expect(r.ok).toBe(false);
    expect(typeof r.reason).toBe("string");
    expect(r.reason.length).toBeGreaterThan(0);
    expect(r.reason).not.toBe("mail_disabled"); // включена поща, която се проваля, не е „изключена“
  });

  it("мрежова грешка → ok:false с причина (без хвърляне)", async () => {
    net.state.failWith = Object.assign(new Error("connect ECONNRESET"), { code: "ECONNRESET" });
    const mailer = await loadMailer();
    const r = await send(mailer);
    expect(r.ok).toBe(false);
    expect(typeof r.reason).toBe("string");
    expect(r.reason).not.toBe("mail_disabled");
  });

  it("причината не носи ключа, адреса, темата или текста", async () => {
    net.state.reply = { status: 400, body: { code: "invalid_parameter", message: `Bad recipient ${TO} / ${SUBJECT} / ${TEXT} / ${API_KEY}` } };
    const mailer = await loadMailer();
    const r = await send(mailer);
    const shown = JSON.stringify(r);
    for (const secret of [API_KEY, TO, SUBJECT, TEXT]) expect(shown).not.toContain(secret);
  });
});

// ═══════════════════════════════════════════════════════════════════════════
describe("К17.1 — лог без адреси, теми и текстове", () => {
  const CHANNELS = ["log", "info", "warn", "error", "debug"];
  function spyConsole() {
    const spies = CHANNELS.map((c) => vi.spyOn(console, c).mockImplementation(() => {}));
    const out = () => spies.flatMap((s) => s.mock.calls).map((args) => args.map((a) => (typeof a === "string" ? a : JSON.stringify(a, Object.getOwnPropertyNames(Object(a ?? {}))))).join(" ")).join("\n");
    return out;
  }
  const secrets = () => [TO, SUBJECT, TEXT, API_KEY];

  it("при успех", async () => {
    const logged = spyConsole();
    const mailer = await loadMailer();
    await send(mailer);
    for (const s of secrets()) expect(logged()).not.toContain(s);
  });

  it("при HTTP грешка, чийто отговор ехти получателя и темата", async () => {
    net.state.reply = { status: 400, body: { code: "invalid_parameter", message: `Bad recipient ${TO} subject ${SUBJECT} body ${TEXT}` } };
    const logged = spyConsole();
    const mailer = await loadMailer();
    await send(mailer);
    for (const s of secrets()) expect(logged()).not.toContain(s);
  });

  it("при мрежова грешка, чието съобщение съдържа адреса", async () => {
    net.state.failWith = Object.assign(new Error(`getaddrinfo failed while sending to ${TO} (${SUBJECT})`), { code: "ENOTFOUND" });
    const logged = spyConsole();
    const mailer = await loadMailer();
    await send(mailer);
    for (const s of secrets()) expect(logged()).not.toContain(s);
  });

  it("при изключена поща", async () => {
    setEnv({ BREVO_API_KEY: undefined, MAIL_FROM: FROM });
    const logged = spyConsole();
    const mailer = await loadMailer();
    await send(mailer);
    for (const s of secrets()) expect(logged()).not.toContain(s);
  });
});

// ═══════════════════════════════════════════════════════════════════════════
// KE (кръг 2, 3.18.0) — без проследяване. Справката на Brevo (developers.brevo.com/reference/sendtransacemail,
// сверена 17.12.2026): на ниво получател (`to[]`) има `removeTrackingPixel` („Pass `true` to send the
// recipient no open pixel…“; само Enterprise, иначе се приема и пренебрегва) и `contactPixelTrackingConsent`
// („Pass `false` to anonymise the open and click events…“). Поле за изключване на кликовете НЯМА —
// затова писмото е само текст (без `htmlContent`, където стоят пикселът и пренаписаните връзки).
describe("KE — писмото без проследяване", () => {
  it("тялото носи само textContent — без htmlContent", async () => {
    const mailer = await loadMailer();
    await send(mailer);
    const body = JSON.parse(net.state.calls[0].body);
    expect(body.textContent).toBe(TEXT);
    expect(body).not.toHaveProperty("htmlContent");
    expect(body).not.toHaveProperty("templateId");
  });

  it("получателят е с изключен пиксел и без съгласие за проследяване (документираните полета)", async () => {
    const mailer = await loadMailer();
    await send(mailer);
    const body = JSON.parse(net.state.calls[0].body);
    expect(body.to).toEqual([{ email: TO, removeTrackingPixel: true, contactPixelTrackingConsent: false }]);
  });
});
