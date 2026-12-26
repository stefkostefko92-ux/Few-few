// api/server.mjs — контактният API на портфолиото. Нула зависимости (node:http, глобален fetch на Node ≥20).
// Слуша САМО на 127.0.0.1:4187 зад Nginx (`location /api/`), пуска се като systemd услуга `portfolio-api`
// (deploy/portfolio-api.service) под www-data. Тайните идват единствено от /etc/portfolio-api.env (mode 600).
//
//   POST /api/contact   JSON {name, email, company?, demo?, message, lang, consent, website(honeypot)}
//                       или application/x-www-form-urlencoded (форма без JS → малка HTML страница)
//   GET  /api/health    {"ok":true}
//
// Имейлът се праща през Brevo (transactional API, HTTPS 443) — изходящите 25/465/587 често са блокирани на VPS. Нищо не се
// записва в база; логовете са структуриран JSON без лични данни (нито имейл, нито IP, нито съобщение).
import { createServer } from "node:http";

const PORT = Number(process.env.PORT || 4187);
const HOST = process.env.HOST || "127.0.0.1";
const MAX_BODY = 16 * 1024;
const LANGS = new Set(["bg", "en", "it"]);
const BREVO_API_URL = process.env.BREVO_API_URL || "https://api.brevo.com/v3/smtp/email";

const LIMITS = { name: [2, 80], email: [5, 120], company: [0, 120], demo: [0, 80], message: [10, 2000] };
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const SLUG_RE = /^[a-z0-9-]*$/;

// Текстовете на HTML отговора за формата без JavaScript (JSON клиентите не ги виждат).
const NOJS = {
  bg: { ok: "Получихме запитването ви. Отговаряме до 24 часа.", bad: "Формата не е попълнена правилно. Върнете се и проверете полетата:", fail: "Изпращането не успя. Пишете ни на info@carbonstealth.eu.", back: "← Назад" },
  en: { ok: "We received your enquiry. We reply within 24 hours.", bad: "The form is not filled in correctly. Go back and check the fields:", fail: "Sending failed. Email us at info@carbonstealth.eu.", back: "← Back" },
  it: { ok: "Abbiamo ricevuto la tua richiesta. Rispondiamo entro 24 ore.", bad: "Il modulo non è compilato correttamente. Torna indietro e controlla i campi:", fail: "Invio non riuscito. Scrivici a info@carbonstealth.eu.", back: "← Indietro" },
};

export function log(level, msg, fields = {}) {
  process.stdout.write(JSON.stringify({ t: new Date().toISOString(), level, msg, ...fields }) + "\n");
}

function str(v) { return typeof v === "string" ? v.trim() : ""; }

/** Валидира суровия вход. Връща {ok:true, data} или {ok:false, errors:[поле…]}. Никога не хвърля. */
export function validate(raw) {
  const r = raw && typeof raw === "object" ? raw : {};
  const errors = [];
  const data = {};
  for (const [k, [min, max]] of Object.entries(LIMITS)) {
    const v = str(r[k]).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "");
    if (v.length < min || v.length > max) errors.push(k);
    data[k] = v;
  }
  if (!errors.includes("email") && !EMAIL_RE.test(data.email)) errors.push("email");
  if (!SLUG_RE.test(data.demo)) errors.push("demo");
  data.lang = LANGS.has(str(r.lang)) ? str(r.lang) : "bg";
  const consent = r.consent === true || r.consent === "true" || r.consent === "on" || r.consent === "1";
  if (!consent) errors.push("consent");
  data.consent = consent;
  data.bot = str(r.website) !== ""; // honeypot: реален човек не вижда полето → трябва да е празно
  return errors.length ? { ok: false, errors } : { ok: true, data };
}

/** Fixed-window лимит по клиент: `limit` заявки за `windowMs`. Паметта се чисти при всяка проверка. */
export function rateLimiter({ limit = 5, windowMs = 15 * 60 * 1000, now = Date.now } = {}) {
  const hits = new Map();
  return function allow(key) {
    const t = now();
    for (const [k, v] of hits) if (t - v.start > windowMs) hits.delete(k);
    const cur = hits.get(key);
    if (!cur) { hits.set(key, { start: t, n: 1 }); return true; }
    cur.n += 1;
    return cur.n <= limit;
  };
}

/** Тялото на имейла към нас (получателят сме ние → личните данни на подателя са в текста, това е целта). */
export function buildEmail(d, env = process.env) {
  const to = env.CONTACT_TO || "info@carbonstealth.eu";
  const from = env.CONTACT_FROM || "portfolio@carbonstealth.eu";
  // CR/LF/TAB минават валидацията (нужни са за съобщението) — в темата и replyTo полетата са едноредови.
  const one = (v) => String(v ?? "").replace(/[\r\n\t]+/g, " ").replace(/ {2,}/g, " ").trim();
  const name = one(d.name), company = one(d.company);
  const subject = `[portfolio] ${name}${company ? " · " + company : ""}${d.demo ? " · " + d.demo : ""} (${d.lang})`;
  const textContent = [
    `Име: ${d.name}`, `Имейл: ${d.email}`, `Фирма: ${d.company || "—"}`, `Демо: ${d.demo || "—"}`, `Език: ${d.lang}`, "",
    d.message, "", "— portfolio.carbonstealth.eu · формата за запитване",
  ].join("\n");
  return { sender: { name: "Carbon Stealth Portfolio", email: from }, to: [{ email: to }], replyTo: { email: d.email, name }, subject, textContent };
}

/** Праща през Brevo transactional API (POST /v3/smtp/email, хедър api-key; 201 при успех). */
export async function sendViaBrevo(mail, { apiKey = process.env.BREVO_API_KEY, fetchImpl = globalThis.fetch, url = BREVO_API_URL } = {}) {
  if (!apiKey) throw new Error("BREVO_API_KEY missing");
  const res = await fetchImpl(url, {
    method: "POST",
    headers: { "api-key": apiKey, "content-type": "application/json", accept: "application/json" },
    body: JSON.stringify(mail),
    signal: AbortSignal.timeout(10_000),
  });
  if (res.status !== 201 && res.status !== 200) throw new Error(`Brevo HTTP ${res.status}`);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on("data", (c) => {
      size += c.length;
      if (size > MAX_BODY) { reject(Object.assign(new Error("payload too large"), { status: 413 })); req.destroy(); return; }
      chunks.push(c);
    });
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}

function parseBody(ct, text) {
  if (ct.includes("application/json")) {
    const body = JSON.parse(text || "{}");
    // null / масив / число са валиден JSON, но не са форма — без това `null` стигаше до body.lang → 500.
    if (!body || typeof body !== "object" || Array.isArray(body)) throw Object.assign(new Error("not an object"), { status: 400 });
    return { json: true, body };
  }
  if (ct.includes("application/x-www-form-urlencoded")) return { json: false, body: Object.fromEntries(new URLSearchParams(text)) };
  throw Object.assign(new Error("unsupported media type"), { status: 415 });
}

function escHtml(s) { return String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])); }

function htmlPage(lang, kind, errors = []) {
  const t = NOJS[lang] || NOJS.bg;
  const list = errors.length ? `<ul>${errors.map((e) => `<li>${escHtml(e)}</li>`).join("")}</ul>` : "";
  return `<!doctype html><html lang="${lang}"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><meta name="robots" content="noindex"><title>Carbon Stealth</title><style>body{font:16px/1.5 system-ui;background:#050505;color:#eee;padding:48px 24px;max-width:640px;margin:auto}a{color:#00e5ff}</style><p>${escHtml(t[kind])}</p>${list}<p><a href="/${lang}/#contact">${escHtml(t.back)}</a></p></html>`;
}

function clientKey(req) {
  const h = req.headers["x-real-ip"] || req.headers["x-forwarded-for"];
  return (typeof h === "string" && h.split(",")[0].trim()) || req.socket.remoteAddress || "?";
}

/** Заявка → отговор. `send` и `allow` са инжектируеми (тестовете ги мокват). */
export function createApp({ send = (d) => sendViaBrevo(buildEmail(d)), allow = rateLimiter() } = {}) {
  return async function handle(req, res) {
    const started = Date.now();
    const url = new URL(req.url || "/", "http://localhost");
    const reply = (status, obj) => { res.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" }); res.end(JSON.stringify(obj)); };
    const html = (status, lang, kind, errors) => { res.writeHead(status, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" }); res.end(htmlPage(lang, kind, errors)); };
    try {
      if (url.pathname === "/api/health") { if (req.method !== "GET") return reply(405, { ok: false, error: "method" }); return reply(200, { ok: true }); }
      if (url.pathname !== "/api/contact") return reply(404, { ok: false, error: "not_found" });
      if (req.method !== "POST") { res.setHeader("allow", "POST"); return reply(405, { ok: false, error: "method" }); }
      const ct = String(req.headers["content-type"] || "");
      let parsed;
      try { parsed = parseBody(ct, await readBody(req)); } catch (e) { const s = e.status || 400; return reply(s, { ok: false, error: s === 413 ? "too_large" : s === 415 ? "media_type" : "bad_json" }); }
      const { json, body } = parsed;
      const v = validate(body);
      const lang = LANGS.has(str(body.lang)) ? str(body.lang) : "bg";
      if (!v.ok) { log("info", "contact.invalid", { errors: v.errors, lang }); return json ? reply(400, { ok: false, errors: v.errors }) : html(400, lang, "bad", v.errors); }
      if (v.data.bot) { log("info", "contact.honeypot", { lang }); return json ? reply(200, { ok: true }) : html(200, lang, "ok"); } // тихо: ботът не научава нищо
      if (!allow(clientKey(req))) { log("warn", "contact.ratelimited", { lang }); return json ? reply(429, { ok: false, error: "rate_limit" }) : html(429, lang, "fail"); }
      try {
        await send(v.data);
      } catch (e) {
        log("error", "contact.send_failed", { lang, demo: v.data.demo, reason: String(e && e.message || e).slice(0, 120) });
        return json ? reply(502, { ok: false, error: "send" }) : html(502, lang, "fail");
      }
      log("info", "contact.sent", { lang, demo: v.data.demo, chars: v.data.message.length, ms: Date.now() - started });
      return json ? reply(200, { ok: true }) : html(200, lang, "ok");
    } catch (e) {
      log("error", "contact.unhandled", { reason: String(e && e.message || e).slice(0, 120) });
      if (!res.headersSent) reply(500, { ok: false, error: "internal" });
    }
  };
}

if (process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href) {
  // 78 (EX_CONFIG): услугата не опитва пак (RestartPreventExitStatus). Липсващ ключ не се оправя с рестарт — на
  // 26.12.2026 тя се въртя 2401 пъти, без да се вижда като паднала.
  if (!(process.env.BREVO_API_KEY || "").trim()) { log("error", "config.missing", { env: "BREVO_API_KEY" }); process.exit(78); }
  const server = createServer(createApp());
  server.requestTimeout = 15_000;
  server.headersTimeout = 10_000;
  server.listen(PORT, HOST, () => log("info", "listening", { host: HOST, port: PORT }));
  const stop = () => { log("info", "stopping"); server.close(() => process.exit(0)); setTimeout(() => process.exit(0), 3000).unref(); };
  process.on("SIGTERM", stop);
  process.on("SIGINT", stop);
}
