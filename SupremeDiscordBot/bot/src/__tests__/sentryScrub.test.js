// bot/src/__tests__/sentryScrub.test.js
// Sentry в бота не изнася текст на членове (ревю на Кодаджията 16.12.2026).
//
// Политиката обещава: „request bodies, cookies, authentication headers and query strings
// are removed“. В бекенда това се налагаше; ботът викаше `Sentry.init` без филтър. А
// @sentry/node 10 пише query частта на всяка изходяща заявка в отделно поле на следата
// (`data["http.query"]`) — включително `?q=<текстът на новия тикет>` към базата знания —
// и прикача телата на входящите `/internal/*` заявки (maxRequestBodySize "medium").
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { scrubEvent, scrubBreadcrumb } from "../utils/sentryScrub.js";

const SRC = join(dirname(fileURLToPath(import.meta.url)), "..");
const code = (p) => readFileSync(p, "utf8").split("\n").filter((l) => !l.trim().startsWith("//")).join("\n");

describe("scrubBreadcrumb", () => {
  it("маха query и fragment от следата на изходяща заявка, пази метода и пътя", () => {
    const b = { category: "http", data: { url: "http://backend:4000/api/bot/kb/1/suggest?q=SECRET_TEXT", "http.query": "?q=SECRET_TEXT", "http.fragment": "#SECRET_TEXT", "http.method": "GET", status_code: 200 } };
    const out = scrubBreadcrumb(b);
    expect(JSON.stringify(out)).not.toContain("SECRET_TEXT");
    expect(out.data.url).toBe("http://backend:4000/api/bot/kb/1/suggest");
    expect(out.data["http.method"]).toBe("GET");
  });

  it("следа без data минава непроменена", () => {
    expect(scrubBreadcrumb({ category: "console", message: "x" })).toEqual({ category: "console", message: "x" });
  });
});

describe("scrubEvent", () => {
  it("маха тялото, бисквитките, query низа и заглавките с идентификация", () => {
    const ev = {
      request: {
        url: "http://bot:3001/internal/member-search?q=SECRET_TEXT",
        query_string: "q=SECRET_TEXT",
        data: { content: "SECRET_TEXT" },
        cookies: { sid: "SECRET_TEXT" },
        headers: { "x-bot-secret": "SECRET_TEXT", authorization: "Bot SECRET_TEXT", "content-type": "application/json" },
        env: { REMOTE_ADDR: "203.0.113.7" },
      },
      breadcrumbs: [{ data: { url: "https://x/a?q=SECRET_TEXT", "http.query": "?q=SECRET_TEXT" } }],
      user: { id: "u1", username: "someone", ip_address: "203.0.113.7" },
    };
    const out = JSON.stringify(scrubEvent(ev));
    expect(out).not.toContain("SECRET_TEXT");
    expect(out).not.toContain("203.0.113.7");
    expect(out).not.toContain("someone");
    expect(ev.request.headers["content-type"]).toBe("application/json");
    expect(ev.user).toEqual({ id: "u1" });
  });

  it("маха query от транзакцията и от атрибутите на спановете", () => {
    const ev = { transaction: "GET /internal/x?q=SECRET_TEXT", spans: [{ description: "GET http://b/api?q=SECRET_TEXT", data: { "url.full": "http://b/api?q=SECRET_TEXT", "url.query": "q=SECRET_TEXT" } }] };
    expect(JSON.stringify(scrubEvent(ev))).not.toContain("SECRET_TEXT");
  });
});

describe("instrument.js — филтърът е закачен на всички пътища", () => {
  const src = code(join(SRC, "instrument.js"));
  it("beforeSend, beforeSendTransaction и beforeBreadcrumb минават през филтъра", () => {
    expect(src).toMatch(/import \{ scrubEvent, scrubBreadcrumb \} from "\.\/utils\/sentryScrub\.js"/);
    expect(src).toMatch(/beforeSend:\s*scrubEvent/);
    expect(src).toMatch(/beforeSendTransaction:\s*scrubEvent/);
    expect(src).toMatch(/beforeBreadcrumb:\s*scrubBreadcrumb/);
  });
  it("телата на входящите заявки изобщо не се прикачват", () => {
    expect(src).toMatch(/httpIntegration\(\{\s*maxIncomingRequestBodySize:\s*"none"\s*\}\)/);
    expect(src).toMatch(/sendDefaultPii:\s*false/);
  });
});
