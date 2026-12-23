// frontend/src/__tests__/sentryScrubFrontend.test.js
// Какво от сайта стига до Sentry — същото обещание като бекенда и бота.
//
// ЗАЩО (ревюто на Разбивача, 17.12.2026): политиката казва „request bodies, cookies,
// authentication headers and query strings are removed“, а `main.jsx` викаше `Sentry.init` без
// никакъв филтър, щом при билда има VITE_SENTRY_DSN. Браузърният SDK праща адреса на страницата
// (`request.url`), препращача и следите за навигация и fetch с пълната query част — а страницата на
// транскрипта носи ключа си в `?t=`. Една грешка там пращаше ключа към транскрипта в Sentry.
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { scrubEvent, scrubBreadcrumb, SENTRY_PRIVACY } from "../lib/sentryScrub.js";

const KEY = ["CANARY", "transcriptkey", "fe"].join("-");
const SRC = join(dirname(fileURLToPath(import.meta.url)), "..");

describe("scrubEvent — събитие или транзакция от браузъра", () => {
  const ev = () => ({
    transaction: `/archive/ticket/42?t=${KEY}`,
    request: {
      url: `https://supremebot.carbonstealth.eu/archive/ticket/42?t=${KEY}#top`,
      query_string: `t=${KEY}`,
      cookies: { sid: "x" },
      data: { secret: KEY },
      headers: { Referer: `https://supremebot.carbonstealth.eu/x?t=${KEY}`, Cookie: "sid=x", Authorization: "Bearer x", "User-Agent": "UA" },
    },
    exception: { values: [{ type: "TypeError", value: `Failed to fetch /api/archive/42?t=${KEY}&x=1` }] },
    message: `boom at https://supremebot.carbonstealth.eu/archive?t=${KEY}`,
    breadcrumbs: [
      { category: "navigation", data: { from: `/archive?t=${KEY}`, to: `/dashboard?q=${KEY}` } },
      { category: "fetch", data: { url: `/api/tickets?search=${KEY}`, method: "GET", status_code: 200 } },
    ],
    user: { id: "123", ip_address: "1.2.3.4", email: "a@b.c" },
  });

  it("нито едно поле не носи ключа след филтъра", () => {
    expect(JSON.stringify(scrubEvent(ev()))).not.toContain(KEY);
  });

  it("адресът остава само с пътя; query_string, cookies и тялото ги няма", () => {
    const e = scrubEvent(ev());
    expect(e.request.url).toBe("https://supremebot.carbonstealth.eu/archive/ticket/42");
    expect(e.request.query_string).toBeUndefined();
    expect(e.request.cookies).toBeUndefined();
    expect(e.request.data).toBeUndefined();
    expect(e.transaction).toBe("/archive/ticket/42");
  });

  it("заглавките: без Cookie и Authorization; препращачът — само път", () => {
    const h = scrubEvent(ev()).request.headers;
    expect(h.Cookie).toBeUndefined();
    expect(h.Authorization).toBeUndefined();
    expect(h.Referer).toBe("https://supremebot.carbonstealth.eu/x");
  });

  it("съобщенията на грешките губят query частта на адресите в тях", () => {
    const e = scrubEvent(ev());
    expect(e.exception.values[0].value).toBe("Failed to fetch /api/archive/42");
    expect(e.message).toBe("boom at https://supremebot.carbonstealth.eu/archive");
  });

  it("потребителят остава най-много с id (без IP и имейл)", () => {
    expect(scrubEvent(ev()).user).toEqual({ id: "123" });
  });

  it("празно събитие минава без грешка", () => {
    expect(scrubEvent(null)).toBeNull();
    expect(scrubEvent({})).toEqual({});
  });
});

describe("scrubBreadcrumb — следи за навигация и заявки", () => {
  it("from/to/url остават само с пътя; методът и статусът остават", () => {
    const nav = scrubBreadcrumb({ category: "navigation", data: { from: `/archive?t=${KEY}`, to: `/x?q=${KEY}#h` } });
    expect(nav.data).toEqual({ from: "/archive", to: "/x" });
    const f = scrubBreadcrumb({ category: "fetch", data: { url: `/api/t?search=${KEY}`, method: "GET", status_code: 200 } });
    expect(f.data).toEqual({ url: "/api/t", method: "GET", status_code: 200 });
  });
});

describe("main.jsx ползва филтъра при всяко Sentry.init", () => {
  const main = readFileSync(join(SRC, "main.jsx"), "utf8");

  it("Sentry.init получава SENTRY_PRIVACY (beforeSend, beforeSendTransaction, beforeBreadcrumb, без лични данни)", () => {
    expect(main).toMatch(/Sentry\.init\(\{[\s\S]*?\.\.\.SENTRY_PRIVACY[\s\S]*?\}\)/);
    expect(main).toMatch(/import \{ SENTRY_PRIVACY \} from "\.\/lib\/sentryScrub(\.js)?"/);
  });

  it("SENTRY_PRIVACY задава и трите куки и sendDefaultPii: false", () => {
    expect(SENTRY_PRIVACY.sendDefaultPii).toBe(false);
    expect(SENTRY_PRIVACY.beforeSend).toBe(scrubEvent);
    expect(SENTRY_PRIVACY.beforeSendTransaction).toBe(scrubEvent);
    expect(SENTRY_PRIVACY.beforeBreadcrumb).toBe(scrubBreadcrumb);
  });
});

// 3.18.1, второ ревю (Кодаджията K3, Разбивача R5): места, до които филтърът не стигаше.
describe("scrubEvent/scrubBreadcrumb — пропуските от второто ревю", () => {
  it("кадрите на стека: filename и abs_path без query (window.onerror слага пълния адрес)", () => {
    const e = scrubEvent({ exception: { values: [{ value: "Script error.", stacktrace: { frames: [
      { filename: `https://h/security?code=${KEY}`, abs_path: `https://h/archive/ticket/42?t=${KEY}#x`, function: "f" },
    ] } }] } });
    const f = e.exception.values[0].stacktrace.frames[0];
    expect(f.filename).toBe("https://h/security");
    expect(f.abs_path).toBe("https://h/archive/ticket/42");
    expect(JSON.stringify(e)).not.toContain(KEY);
  });

  it("следа от конзолата: data.arguments без query", () => {
    const b = scrubBreadcrumb({ category: "console", level: "warn", message: "x", data: { arguments: [`No routes matched location "/archive/ticket/42?t=${KEY}"`, 42, { nested: true }], logger: "console" } });
    expect(JSON.stringify(b)).not.toContain(KEY);
    expect(b.data.arguments[1]).toBe(42);
  });

  it("свободните extra не излизат", () => {
    const e = scrubEvent({ extra: { url: `/archive/ticket/42?t=${KEY}`, arguments: [KEY] } });
    expect(JSON.stringify(e)).not.toContain(KEY);
  });

  it("голо „?t=…“ в текста (без път пред него) също отпада", () => {
    const e = scrubEvent({ message: `failed for ?t=${KEY} and &code=${KEY}`, exception: { values: [{ value: `bad ?t=${KEY}` }] } });
    expect(JSON.stringify(e)).not.toContain(KEY);
  });
});
