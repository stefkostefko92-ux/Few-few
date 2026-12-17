// backend/src/instrument.js
// Sentry.init MUST run before any instrumented library (express, pg, @prisma/client…)
// is imported, otherwise @sentry/node's OpenTelemetry auto-instrumentation cannot
// patch them and distributed tracing (tracesSampleRate) never attaches.
// This module is imported FIRST in index.js — in ESM the first import's module
// graph is fully evaluated before the next import runs, which gives us that
// ordering without changing the start command. Error capture works either way;
// this is what makes tracing/spans work too.
import "dotenv/config";
import * as Sentry from "@sentry/node";

const stripQuery = (u) => (typeof u === "string" ? u.split("?")[0] : u);
// От заглавките на заявката към Sentry (САЩ) отиват само тези три (К7.2). Всичко друго —
// бисквитки, authorization, x-bot-secret, x-api-key, user-agent, x-forwarded-for, referer — пада.
// Позитивен списък, не забранителен: нова заглавка с тайна не изтича по подразбиране.
const ALLOWED_HEADERS = new Set(["content-type", "content-length", "accept"]);
// Ключове в атрибутите на следите, които носят query, браузъра или тялото (К7.2).
const DROP_TRACE_KEYS = new Set(["http.query", "url.query", "http.user_agent", "user_agent.original", "http.request.body.data"]);
const HEADER_ATTR = /^http\.(request|response)\.header\./i;

// 3.18.1, трето ревю (Разбивача R1, PoC с канарче): Prisma рендира аргументите на заявката (стойности от
// query частта и тялото) в съобщението на грешката, след реда „Invalid `prisma.<модел>.<операция>()`
// invocation“. Изрязва се всичко от този ред нататък — и в грешки, обвити под друг тип, и в конзолни редове.
const PRISMA_RENDER = /Invalid `prisma\.[\s\S]*$/;
const PRISMA_REMOVED = "[Prisma query and arguments removed]";
export const stripPrismaRender = (t) => (typeof t === "string" ? t.replace(PRISMA_RENDER, PRISMA_REMOVED) : t);

/**
 * Един филтър за двата пътя към Sentry — грешки (`beforeSend`) и транзакции (`beforeSendTransaction`).
 * Маха query частта, IP, тялото, бисквитките, заглавките извън позитивния списък и същото от
 * атрибутите на следите. Преди 3.18.0 заглавките се режеха само в `beforeSend`, а транзакциите
 * ги носеха (К7).
 */
export function scrubEvent(event) {
  if (!event) return event;
  if (event.request) {
    event.request.url = stripQuery(event.request.url);
    delete event.request.query_string;
    delete event.request.data;
    delete event.request.cookies;
    if (event.request.env) delete event.request.env.REMOTE_ADDR;
    const h = event.request.headers;
    if (h && typeof h === "object") {
      for (const k of Object.keys(h)) if (!ALLOWED_HEADERS.has(k.toLowerCase())) delete h[k];
    }
  }
  if (event.transaction) event.transaction = stripQuery(event.transaction);
  const scrubData = (d) => {
    if (!d || typeof d !== "object") return;
    for (const k of Object.keys(d)) {
      if (DROP_TRACE_KEYS.has(k.toLowerCase()) || HEADER_ATTR.test(k)) delete d[k];
      else if (/client_ip|client\.address|net\.peer\.ip|user_agent\.original/i.test(k)) delete d[k];
      else if (/(^|\.)(url|target|route|query)$|http\.url|url\.full/i.test(k) && typeof d[k] === "string") d[k] = stripQuery(d[k]).replace(/\?.*$/, "");
    }
  };
  scrubData(event.contexts?.trace?.data);
  for (const s of event.spans || []) { scrubData(s.data); if (s.description) s.description = stripQuery(s.description); }
  // @sentry/node 10 пише query частта на изходящите заявки и в отделно поле на следата.
  for (const b of event.breadcrumbs || []) {
    if (!b.data) continue;
    if (b.data.url) b.data.url = stripQuery(b.data.url);
    delete b.data["http.query"];
    delete b.data["http.fragment"];
  }
  // Грешка на Prisma: съобщението е рендираната заявка — остават типът и кадрите (R1).
  for (const ex of event.exception?.values || []) {
    if (typeof ex.type === "string" && ex.type.startsWith("PrismaClient")) ex.value = ex.type;
    else ex.value = stripPrismaRender(ex.value);
  }
  if (typeof event.message === "string") event.message = stripPrismaRender(event.message);
  if (event.logentry?.message) event.logentry.message = stripPrismaRender(event.logentry.message);
  // Конзолните редове (breadcrumbs): аргументите дублират съобщението и носят суровия обект — отпадат.
  for (const b of event.breadcrumbs || []) {
    if (b.category === "console") {
      if (b.data) delete b.data.arguments;
      b.message = stripPrismaRender(b.message);
    }
  }
  if (event.user) event.user = event.user.id ? { id: event.user.id } : undefined;
  return event;
}

/**
 * Опциите на Sentry.init — изнесени, за да се проверяват без SENTRY_DSN (К7.1).
 * ROPA дейност 9 обещава: тайни и съдържание на съобщения НЕ стигат до Sentry (САЩ).
 * `dataCollection` спира събирането при източника (SDK-то не чете бисквитки, заглавки, тела
 * и query); `scrubEvent` е втората линия за всичко, което все пак стигне до събитието.
 * `sendDefaultPii` е остарял в @sentry/node 10 и се пренебрегва, щом е зададен `dataCollection`.
 */
export function sentryOptions() {
  return {
    dsn: process.env.SENTRY_DSN,
    environment: process.env.NODE_ENV || "development",
    tracesSampleRate: 0.1, // 10% of requests traced for performance monitoring
    dataCollection: {
      userInfo: false,
      cookies: false,
      httpHeaders: { request: false, response: false },
      httpBodies: [],
      queryParams: false,
    },
    // Транзакциите (трасирането) НЕ минават през beforeSend: адресът носеше архивния токен
    // (`?t=`), а атрибутите — IP адреса и заглавките. Затова и двата пътя са през scrubEvent.
    beforeSendTransaction(event) {
      return scrubEvent(event);
    },
    beforeSend(event) {
      scrubEvent(event);
      return event;
    },
  };
}

// Optional: set SENTRY_DSN to enable production error tracking + tracing.
if (process.env.SENTRY_DSN) {
  Sentry.init(sentryOptions());
  console.log("✅ Sentry error monitoring active");
}
