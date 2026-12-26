// backend/src/__tests__/hardeningGates.test.js
// Втвърдяването от 10.10.2026, което няма свой тест другаде: лимитите по IPv6
// /56, Sentry без query и IP, access логът без архивния токен, лимитът за
// втория фактор и health check-ът на Redis без парола в argv.
//
// Всеки тест тук пада на кода отпреди поправката (проверено) — иначе е
// украса, не гейт.
import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, dirname, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { ipKey } from "../lib/ipKey.js";
import { redactSecretParams } from "../lib/redactUrl.js";
import { scrubEvent } from "../instrument.js";

const SRC = join(dirname(fileURLToPath(import.meta.url)), "..");
const ROOT = join(SRC, "..", "..");
// Без редовете-коментари — директива, спомената само в коментар, лъже гейта.
const code = (p) => readFileSync(p, "utf8").split("\n").filter((l) => !l.trim().startsWith("//")).join("\n");

function jsFiles(dir) {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    if (n === "__tests__" || n === "node_modules") return [];
    return statSync(p).isDirectory() ? jsFiles(p) : p.endsWith(".js") ? [p] : [];
  });
}

describe("лимитите групират IPv6 по /56", () => {
  it("адреси от една /56 са ЕДИН ключ, съседната /56 — друг", () => {
    // Един абонат получава цяла /56 и сменя адреса в нея на воля.
    const a = ipKey("2001:db8:abcd:12ff::1");
    expect(ipKey("2001:db8:abcd:1200:ffff:ffff:ffff:ffff")).toBe(a);
    expect(ipKey("2001:0db8:abcd:1234:5678::9")).toBe(a);
    expect(ipKey("2001:db8:abcd:1300::1")).not.toBe(a);
  });

  it("IPv4 и IPv4-mapped IPv6 остават по адрес", () => {
    expect(ipKey("203.0.113.7")).toBe("203.0.113.7");
    expect(ipKey("::ffff:203.0.113.7")).toBe("203.0.113.7");
    expect(ipKey("203.0.113.8")).not.toBe(ipKey("203.0.113.7"));
  });

  it("ВСЕКИ лимитер в backend-а ключува през ipKey (иначе IPv6 е по /128)", () => {
    const sites = [];
    for (const f of jsFiles(SRC)) {
      const src = code(f);
      let i = src.indexOf("rateLimit({");
      while (i !== -1) {
        const block = src.slice(i, src.indexOf("\n});", i));
        sites.push({ at: relative(SRC, f), block });
        i = src.indexOf("rateLimit({", i + 1);
      }
    }
    expect(sites.length, "няма лимитери — гейтът е сляп").toBeGreaterThanOrEqual(8);
    for (const s of sites) {
      expect(s.block, `${s.at}: лимитер без keyGenerator през ipKey`).toMatch(/keyGenerator:\s*(ipKeyGenerator\b|[^\n]*\bipKey\()/);
    }
  });
});

describe("Sentry не изнася архивния токен и IP адреса", () => {
  it("query, IP и потребителски полета се махат от събитие и транзакция", () => {
    const ev = {
      request: { url: "https://x.eu/archive/ticket/1?t=SECRET_TOKEN", query_string: "t=SECRET_TOKEN", env: { REMOTE_ADDR: "203.0.113.7" } },
      transaction: "GET /archive/ticket/1?t=SECRET_TOKEN",
      contexts: { trace: { data: { "http.url": "https://x.eu/archive/ticket/1?t=SECRET_TOKEN", "url.query": "?t=SECRET_TOKEN", client_ip: "203.0.113.7" } } },
      spans: [{ data: { "url.full": "https://x.eu/archive/ticket/1?t=SECRET_TOKEN", "net.peer.ip": "203.0.113.7" }, description: "GET https://x.eu/archive/ticket/1?t=SECRET_TOKEN" }],
      breadcrumbs: [{ data: { url: "/api/tickets/archives/1?t=SECRET_TOKEN" } }],
      user: { id: "u1", ip_address: "203.0.113.7", username: "someone" },
    };
    const out = JSON.stringify(scrubEvent(ev));
    expect(out).not.toContain("SECRET_TOKEN");
    expect(out).not.toContain("203.0.113.7");
    expect(out).not.toContain("someone");
    expect(ev.user).toEqual({ id: "u1" });
  });

  // @sentry/node 10 пише query частта на изходящите заявки в ОТДЕЛНО поле на следата
  // (`data["http.query"]`) — режеше се само `data.url` (ревю на Кодаджията 16.12.2026).
  it("следите (breadcrumbs) губят и отделното поле с query частта", () => {
    const ev = { breadcrumbs: [{ category: "http", data: { url: "https://x/api?q=SECRET_TEXT", "http.query": "?q=SECRET_TEXT", "http.fragment": "#SECRET_TEXT", method: "GET" } }] };
    const out = JSON.stringify(scrubEvent(ev));
    expect(out).not.toContain("SECRET_TEXT");
    expect(ev.breadcrumbs[0].data.method).toBe("GET");
  });

  it("и двата пътя към Sentry минават през филтъра (транзакциите НЕ минават през beforeSend)", () => {
    const src = code(join(SRC, "instrument.js"));
    expect(src).toMatch(/beforeSendTransaction\(event\)\s*\{\s*return scrubEvent\(event\);/);
    expect(src).toMatch(/beforeSend\(event\)\s*\{\s*scrubEvent\(event\);/);
  });
});

describe("access логът — без архивния токен и без кода от Discord", () => {
  // Едно решение за двата клона (10.10 + #303): redactSecretParams маскира
  // `t` (архивите), `code` и `state` (входът през Discord) във всеки адрес.
  it("тайните в query частта се маскират, другите параметри остават", () => {
    for (const u of ["/archive/ticket/42?t=SECRET_TOKEN", "/api/tickets/archives/42?t=SECRET_TOKEN", "/api/auth/callback?code=SECRET_TOKEN&state=SECRET_TOKEN"]) {
      expect(redactSecretParams(u)).not.toContain("SECRET_TOKEN");
    }
    expect(redactSecretParams("/api/servers/1/tickets?page=2")).toBe("/api/servers/1/tickets?page=2");
  });

  // 17.12.2026: по-строго — в лога влиза само пътят (logPath), query частта изобщо не
  // (requestLogFormat.test.js проверява реалния ред).
  it("morgan пише само пътя в двата формата (:url е подменен с logPath)", () => {
    const src = code(join(SRC, "index.js"));
    expect(src).toMatch(/morgan\.token\("url",[^\n]*logPath\(/);
  });
});

describe("вторият фактор има свой лимит по IP", () => {
  it("опитите (не-GET) под /api/auth/mfa минават през mfaLimiter: 30 за 15 минути", () => {
    const src = code(join(SRC, "index.js"));
    const block = src.slice(src.indexOf("const mfaLimiter = rateLimit({"), src.indexOf("\n});", src.indexOf("const mfaLimiter")));
    expect(block).toMatch(/windowMs:\s*15 \* 60 \* 1000/);
    expect(block).toMatch(/max:\s*30\b/);
    expect(src).toMatch(/app\.use\("\/api\/auth\/mfa",\s*\(req, res, next\) => \(req\.method === "GET" \? next\(\) : mfaLimiter\(req, res, next\)\)\);/);
  });
});

describe("Redis: паролата не е в argv на health check-а", () => {
  it("redis-cli се автентикира през REDISCLI_AUTH, не през -a", () => {
    const compose = readFileSync(join(ROOT, "docker-compose.yml"), "utf8");
    const redis = compose.slice(compose.indexOf("\n  redis:"), compose.indexOf("\n  backend:"));
    const test = redis.split("\n").find((l) => /^\s*test:/.test(l)) || "";
    expect(test, "health check-ът на Redis не е намерен").toContain("redis-cli");
    expect(test).toContain("REDISCLI_AUTH=");
    expect(test).not.toMatch(/redis-cli[^|]*\s-a\s/);
    // И пак проверява истински отговор, не само кода за изход (NOAUTH дава 0).
    expect(test).toMatch(/grep -q PONG/);
  });
});

// ─── Втвърдяване 23.10.2026 ─────────────────────────────────────────────────
describe("контейнерите: без излишни портове, read-only, свежи образи", () => {
  const compose = readFileSync(join(ROOT, "docker-compose.yml"), "utf8");
  const live = compose.split("\n").filter((l) => !l.trim().startsWith("#")).join("\n");
  const block = (svc) => {
    const start = live.indexOf(`\n  ${svc}:`);
    const next = live.slice(start + 1).search(/\n {2}[a-z]+:\n/);
    return live.slice(start, next === -1 ? undefined : start + 1 + next);
  };

  it("Postgres и Redis НЕ се публикуват на хоста (стига се през docker exec)", () => {
    for (const svc of ["postgres", "redis"]) {
      expect(block(svc), `${svc} няма блок — гейтът е сляп`).toContain("image:");
      expect(block(svc), `${svc} публикува порт`).not.toMatch(/^\s+ports:/m);
    }
    // Единственият публикуван порт остава 127.0.0.1:8080 на frontend.
    expect([...live.matchAll(/^\s+- "([^"]+):\d+"/gm)].map((m) => m[1])).toEqual(["127.0.0.1:8080"]);
  });

  it("backend, bot и frontend са read-only с /tmp в паметта", () => {
    for (const svc of ["backend", "bot", "frontend"]) {
      const b = block(svc);
      expect(b, svc).toMatch(/^\s+read_only: true$/m);
      expect(b, `${svc} без tmpfs /tmp — ще падне при първото писане`).toMatch(/tmpfs:\s*\n\s+- \/tmp:rw,noexec,nosuid,size=\d+m/);
    }
  });

  it("деплоят тегли свежи базови образи (иначе корекциите по сигурността не идват)", () => {
    const deploy = readFileSync(join(ROOT, "deploy.sh"), "utf8").split("\n").filter((l) => !l.trim().startsWith("#")).join("\n");
    expect(deploy).toMatch(/docker compose pull --quiet postgres redis/);
    expect(deploy).toMatch(/docker compose build --pull/);
    expect(deploy, "старият `up -d --build` билдваше върху кеша").not.toMatch(/docker compose up -d --build/);
  });
});
