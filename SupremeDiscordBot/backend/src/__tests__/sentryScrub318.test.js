// backend/src/__tests__/sentryScrub318.test.js
// К7.1–К7.3 (CC-Sentry) на docs/AGENCY_REMOVAL_SPEC.md — Sentry (САЩ) не получава бисквитки, заглавки
// с тайни, тела на заявки, query части и браузърни идентификатори.
//
// ДЕФЕКТЪТ: `scrubEvent` режеше query частта и IP, но оставяше заглавките (cookie, authorization,
// x-bot-secret, x-api-key) в транзакциите — `beforeSendTransaction` минаваше само през `scrubEvent`,
// а изтриването на заглавките беше в `beforeSend`. Тялото и `http.request.body.data`/`http.user_agent`
// в следите също минаваха. Затова: (1) `dataCollection` изключва събирането при източника, (2) ЕДИН
// `scrubEvent` пази и двата пътя, (3) тестът с канарчета гледа сериализирания резултат.
//
// Канарчетата се сглобяват в runtime (secret-scan). `SENTRY_DSN` е махнат при зареждане, та
// модулът да не стартира истински Sentry.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const CANARY = (name) => ["CANARY", name, "k7"].join("-");
const C = {
  cookie: CANARY("cookie"),
  auth: CANARY("authorization"),
  botSecret: CANARY("botsecret"),
  apiKey: CANARY("apikey"),
  body: CANARY("jsonbody"),
  q: CANARY("qparam"),
  ua: CANARY("useragent"),
  setCookie: CANARY("setcookie"),
  reqHeaderSpan: CANARY("spanreqheader"),
  resHeaderSpan: CANARY("spanresheader"),
  spanBody: CANARY("spanbody"),
  spanQuery: CANARY("spanquery"),
};

let instrument;
beforeEach(async () => {
  delete process.env.SENTRY_DSN;
  vi.resetModules();
  instrument = await import("../instrument.js");
});
afterEach(() => {
  vi.doUnmock("@sentry/node");
  vi.restoreAllMocks();
});

/** Събитие-грешка, каквото го праща @sentry/node за заявка с бисквитка и тяло. */
function errorEvent() {
  return {
    message: "boom",
    request: {
      url: `https://app.example.eu/api/servers/1/tickets?q=${C.q}`,
      method: "POST",
      query_string: `q=${C.q}`,
      cookies: { sid: C.cookie },
      data: JSON.stringify({ note: C.body }),
      headers: {
        cookie: `sid=${C.cookie}`,
        authorization: `Bearer ${C.auth}`,
        "x-bot-secret": C.botSecret,
        "x-api-key": C.apiKey,
        "user-agent": C.ua,
        "content-type": "application/json",
        "content-length": "42",
        accept: "application/json",
      },
    },
    contexts: { trace: { data: { "http.method": "POST", "http.query": `?q=${C.q}` } } },
  };
}

/** Транзакция със следи: query, браузър, тяло и заглавки в атрибутите. */
function transactionEvent() {
  const ev = errorEvent();
  ev.type = "transaction";
  ev.transaction = `POST /api/servers/1/tickets`;
  ev.contexts.trace.data = {
    "http.method": "POST",
    "http.status_code": 200,
    "http.query": `?q=${C.q}`,
    "url.query": `q=${C.q}`,
    "http.user_agent": C.ua,
    "user_agent.original": C.ua,
    "http.request.body.data": C.body,
    "http.request.header.cookie": C.cookie,
    "http.request.header.authorization": C.auth,
    "http.response.header.set-cookie": C.setCookie,
  };
  ev.spans = [
    {
      description: "POST https://discord.com/api/v10/x",
      data: {
        "http.method": "POST",
        "http.query": `?q=${C.spanQuery}`,
        "url.query": `q=${C.spanQuery}`,
        "http.user_agent": C.ua,
        "user_agent.original": C.ua,
        "http.request.body.data": C.spanBody,
        "http.request.header.x-api-key": C.reqHeaderSpan,
        "http.response.header.set-cookie": C.resHeaderSpan,
      },
    },
  ];
  return ev;
}

const ALL = Object.values(C);
const leaked = (ev) => {
  const out = JSON.stringify(ev);
  return ALL.filter((v) => out.includes(v));
};

describe("К7.1 — опциите на Sentry", () => {
  it("instrument.js изнася функцията sentryOptions()", () => {
    expect(typeof instrument.sentryOptions).toBe("function");
  });

  it("dataCollection изключва всичко: потребител, бисквитки, заглавки, тела, query", () => {
    const o = instrument.sentryOptions();
    expect(o.dataCollection).toEqual({
      userInfo: false,
      cookies: false,
      httpHeaders: { request: false, response: false },
      httpBodies: [],
      queryParams: false,
    });
  });

  it("опциите носят и двата филтъра", () => {
    const o = instrument.sentryOptions();
    expect(typeof o.beforeSend).toBe("function");
    expect(typeof o.beforeSendTransaction).toBe("function");
  });

  it("Sentry.init получава точно тези опции (със SENTRY_DSN)", async () => {
    const init = vi.fn();
    vi.resetModules();
    vi.doMock("@sentry/node", () => ({ init }));
    vi.spyOn(console, "log").mockImplementation(() => {});
    process.env.SENTRY_DSN = "https://publickey@o0.ingest.sentry.test/1";
    try {
      await import("../instrument.js");
    } finally {
      delete process.env.SENTRY_DSN;
    }
    expect(init).toHaveBeenCalledTimes(1);
    const opts = init.mock.calls[0][0];
    expect(opts.dataCollection).toEqual({
      userInfo: false,
      cookies: false,
      httpHeaders: { request: false, response: false },
      httpBodies: [],
      queryParams: false,
    });
    expect(typeof opts.beforeSend).toBe("function");
    expect(typeof opts.beforeSendTransaction).toBe("function");
  });
});

describe("К7.2 — scrubEvent: заявката", () => {
  it("маха data, cookies и query_string", () => {
    const ev = instrument.scrubEvent(errorEvent());
    expect(ev.request).not.toHaveProperty("data");
    expect(ev.request).not.toHaveProperty("cookies");
    expect(ev.request).not.toHaveProperty("query_string");
  });

  it("оставя само content-type, content-length и accept от заглавките", () => {
    const ev = instrument.scrubEvent(errorEvent());
    expect(ev.request.headers).toEqual({
      "content-type": "application/json",
      "content-length": "42",
      accept: "application/json",
    });
  });

  it("разрешените заглавки се разпознават без значение от регистъра; чуждите (вкл. user-agent, x-forwarded-for) падат", () => {
    const ev = instrument.scrubEvent({
      request: {
        headers: {
          "Content-Type": "text/html",
          Accept: "*/*",
          "User-Agent": "UA",
          "X-Forwarded-For": "203.0.113.9",
          Referer: "https://x.test/?t=SECRET",
          "X-Custom": "1",
        },
      },
    });
    expect(Object.keys(ev.request.headers).sort()).toEqual(["Accept", "Content-Type"]);
  });

  it("събитие без заглавки или без заявка не гърми", () => {
    expect(() => instrument.scrubEvent({ request: { url: "https://x.test/" } })).not.toThrow();
    expect(() => instrument.scrubEvent({ message: "m" })).not.toThrow();
    expect(instrument.scrubEvent(null)).toBeNull();
  });
});

describe("К7.2 — scrubEvent: следите", () => {
  const FORBIDDEN = ["http.query", "url.query", "http.user_agent", "user_agent.original", "http.request.body.data"];

  it("contexts.trace.data губи query, браузър, тяло и всички http.request.header.* / http.response.header.*", () => {
    const ev = instrument.scrubEvent(transactionEvent());
    const d = ev.contexts.trace.data;
    for (const k of FORBIDDEN) expect(d, k).not.toHaveProperty(k);
    expect(Object.keys(d).filter((k) => /^http\.(request|response)\.header\./.test(k))).toEqual([]);
  });

  it("всеки span.data губи същите ключове", () => {
    const ev = instrument.scrubEvent(transactionEvent());
    const d = ev.spans[0].data;
    for (const k of FORBIDDEN) expect(d, k).not.toHaveProperty(k);
    expect(Object.keys(d).filter((k) => /^http\.(request|response)\.header\./.test(k))).toEqual([]);
  });

  it("безвредните атрибути остават (метод, статус)", () => {
    const ev = instrument.scrubEvent(transactionEvent());
    expect(ev.contexts.trace.data).toMatchObject({ "http.method": "POST", "http.status_code": 200 });
    expect(ev.spans[0].data).toMatchObject({ "http.method": "POST" });
  });

  it("транзакция с няколко следи — чисти всяка", () => {
    const ev = transactionEvent();
    ev.spans.push({ data: { "http.request.header.authorization": C.auth, "user_agent.original": C.ua } });
    const out = instrument.scrubEvent(ev);
    expect(out.spans[1].data).toEqual({});
  });
});

describe("К7.3 — канарчета през опциите (beforeSend и beforeSendTransaction)", () => {
  it("грешка: нито едно канарче в сериализирания резултат", () => {
    const o = instrument.sentryOptions();
    const out = o.beforeSend(errorEvent(), {});
    expect(out).toBeTruthy();
    expect(leaked(out)).toEqual([]);
  });

  it("транзакция: нито едно канарче в сериализирания резултат", () => {
    const o = instrument.sentryOptions();
    const out = o.beforeSendTransaction(transactionEvent(), {});
    expect(out).toBeTruthy();
    expect(leaked(out)).toEqual([]);
  });

  it("грешка със същите следи в contexts — също чиста", () => {
    const o = instrument.sentryOptions();
    const ev = transactionEvent();
    delete ev.type;
    const out = o.beforeSend(ev, {});
    expect(leaked(out)).toEqual([]);
  });

  it("транзакцията не запазва заглавките, които beforeSend чистеше (cookie, authorization, x-bot-secret, x-api-key)", () => {
    const o = instrument.sentryOptions();
    const out = o.beforeSendTransaction(transactionEvent(), {});
    const h = Object.keys(out.request?.headers || {}).map((k) => k.toLowerCase());
    for (const bad of ["cookie", "authorization", "x-bot-secret", "x-api-key", "user-agent"]) expect(h).not.toContain(bad);
    expect(out.request).not.toHaveProperty("data");
    expect(out.request).not.toHaveProperty("cookies");
  });

  it("двата пътя дават един и същ резултат — един scrubEvent", () => {
    const o = instrument.sentryOptions();
    const a = o.beforeSend(transactionEvent(), {});
    const b = o.beforeSendTransaction(transactionEvent(), {});
    expect(b).toEqual(a);
  });

  it("детекторът не е сляп: суровото събитие наистина носи всички канарчета", () => {
    expect(leaked(transactionEvent()).sort()).toEqual([...ALL].sort());
    expect(leaked(errorEvent())).toEqual(expect.arrayContaining([C.cookie, C.auth, C.botSecret, C.apiKey, C.body, C.q, C.ua]));
  });
});

// 3.18.1, трето ревю (Разбивача R1, PoC с канарче): Prisma рендира аргументите на заявката (стойности
// от query и тялото) в съобщението на грешката. `setupExpressErrorHandler` праща 5xx към Sentry като
// exception с това съобщение, а конзолните редове (напр. „[audit] записът пропадна“ с err.message)
// стигат като breadcrumbs. scrubEvent не пипаше нито едното. Писан ПРЕДИ кода.
describe("3.18.1 — съобщението на Prisma грешка не стига до Sentry", () => {
  const PC = CANARY("prismaargs");
  const prismaMsg = `\nInvalid \`prisma.ticket.findMany()\` invocation:\n\n{ where: { OR: [ { id: { contains: "${PC}" } } ] } }\n\nInvalid value for argument \`status\`. Provided "${PC}".`;

  it("exception от тип PrismaClient* губи съобщението, кадрите остават", () => {
    const ev = { exception: { values: [{ type: "PrismaClientValidationError", value: prismaMsg, stacktrace: { frames: [{ filename: "/app/src/routes/tickets.js", lineno: 110 }] } }] } };
    const out = instrument.sentryOptions().beforeSend(ev, {});
    expect(JSON.stringify(out)).not.toContain(PC);
    expect(out.exception.values[0].type).toBe("PrismaClientValidationError");
    expect(out.exception.values[0].stacktrace.frames[0].lineno).toBe(110);
  });

  it("всеки клас Prisma грешка (KnownRequest, Unknown, Rust panic) — също", () => {
    for (const type of ["PrismaClientKnownRequestError", "PrismaClientUnknownRequestError", "PrismaClientRustPanicError"]) {
      const out = instrument.scrubEvent({ exception: { values: [{ type, value: prismaMsg }] } });
      expect(JSON.stringify(out)).not.toContain(PC);
    }
  });

  it("съобщение с рендирана Prisma заявка и под друг тип (обвита грешка) — изрязано", () => {
    const out = instrument.scrubEvent({ exception: { values: [{ type: "Error", value: `wrapped:${prismaMsg}` }] } });
    expect(JSON.stringify(out)).not.toContain(PC);
    expect(out.exception.values[0].value).toContain("wrapped:");
  });

  it("обикновена грешка запазва съобщението си (нужно за отстраняване)", () => {
    const out = instrument.scrubEvent({ exception: { values: [{ type: "Error", value: "db down" }] } });
    expect(out.exception.values[0].value).toBe("db down");
  });

  it("конзолен breadcrumb с Prisma съобщение — без аргументите и без рендираната заявка", () => {
    const ev = { breadcrumbs: [{ category: "console", level: "error", message: `[audit] записът пропадна (X): ${prismaMsg}`, data: { arguments: ["[audit] записът пропадна (X):", prismaMsg], logger: "console" } }] };
    const out = instrument.scrubEvent(ev);
    expect(JSON.stringify(out)).not.toContain(PC);
    expect(out.breadcrumbs[0].message).toContain("[audit] записът пропадна");
  });
});
