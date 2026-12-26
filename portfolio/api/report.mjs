#!/usr/bin/env node
// api/report.mjs — седмичният отчет от логовете на Nginx: кои страници и демота се гледат и откъде идват
// хората. Без бисквитки, без скрипт в сайта, без нови данни: чете само това, което сървърът и бездруго пише.
// В отчета има само бройки — нито IP, нито браузър, нито отделен посетител. Ботовете се отсяват по
// User-Agent; който се представя за браузър, минава, затова числата са ориентир, не точна мярка.
//
//   node report.mjs             # последните 7 дни → имейл до CONTACT_TO (portfolio-report.timer, понеделник)
//   node report.mjs --print     # същото, но на екрана, без имейл
//   LOG_DIR=/път node report.mjs --print
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { gunzipSync } from "node:zlib";
import { log } from "./server.mjs";
import { mailOwner } from "./mail.mjs";

const LOG_DIR = process.env.LOG_DIR || "/var/log/nginx";
const OWN_HOST = "portfolio.carbonstealth.eu";
const DAY = 24 * 60 * 60 * 1000;
const LINE = /^(\S+) \S+ \S+ \[([^\]]+)\] "([A-Z]+) (\S+)[^"]*" (\d{3}) \S+ "([^"]*)" "([^"]*)"/;
const BOT = /bot|crawl|spider|slurp|curl|wget|python|java\/|go-http|node|axios|headless|lighthouse|preview|scan|monitor|watch|facebookexternalhit|whatsapp|telegram|feed|okhttp|^-?$/i;
const MONTHS = { Jan: 0, Feb: 1, Mar: 2, Apr: 3, May: 4, Jun: 5, Jul: 6, Aug: 7, Sep: 8, Oct: 9, Nov: 10, Dec: 11 };

/** „26/Dec/2026:05:17:46 +0000“ → милисекунди (NaN, ако форматът е друг). */
export function logTime(s) {
  const m = /^(\d{2})\/(\w{3})\/(\d{4}):(\d{2}):(\d{2}):(\d{2}) ([+-])(\d{2})(\d{2})$/.exec(s);
  if (!m) return NaN;
  const offset = (m[7] === "-" ? -1 : 1) * (Number(m[8]) * 60 + Number(m[9])) * 60_000;
  return Date.UTC(Number(m[3]), MONTHS[m[2]], Number(m[1]), Number(m[4]), Number(m[5]), Number(m[6])) - offset;
}

export function parseLine(line) {
  const m = LINE.exec(line);
  return m ? { ip: m[1], t: logTime(m[2]), method: m[3], url: m[4], status: Number(m[5]), ref: m[6], ua: m[7] } : null;
}

/** Източникът на посещението: utm_source от адреса или хостът на препращащия сайт; вътрешните кликове → null. */
export function sourceOf(url, ref) {
  const utm = /[?&]utm_source=([^&]+)/.exec(url);
  if (utm) { try { return `utm: ${decodeURIComponent(utm[1]).replace(/[^\p{L}\p{N}._ -]/gu, "").slice(0, 40)}`; } catch { return "utm: ?"; } }
  if (!ref || ref === "-") return "директно (адрес, чат, имейл)";
  try { const h = new URL(ref).hostname.replace(/^www\./, ""); return h === OWN_HOST ? null : h; } catch { return "друго"; }
}

const bump = (map, k) => map.set(k, (map.get(k) || 0) + 1);

/** Редове от лога → бройки за [from, to). Посетител = IP + браузър за деня, само като хеш в паметта. */
export function aggregate(lines, from, to) {
  const pages = new Map(), demos = new Map(), sources = new Map(), missing = new Map(), visitors = new Set();
  const r = { views: 0, enquiries: 0, failedEnquiries: 0 };
  for (const line of lines) {
    const e = parseLine(line);
    if (!e || !(e.t >= from && e.t < to)) continue;
    const path = e.url.split("?")[0];
    if (path === "/api/contact" && e.method === "POST") { if (e.status === 200) r.enquiries += 1; else if (e.status >= 500) r.failedEnquiries += 1; continue; }
    if (e.method !== "GET" || BOT.test(e.ua)) continue;
    if (e.status === 404 && /^\/(bg|en|it)\//.test(path)) { bump(missing, path.slice(0, 80)); continue; }
    if ((e.status !== 200 && e.status !== 304) || !/^\/(bg|en|it)\/([a-z0-9-]+\/)*$/.test(path)) continue;
    r.views += 1;
    bump(/\/demo\//.test(path) ? demos : pages, path);
    const s = sourceOf(e.url, e.ref); if (s) bump(sources, s);
    visitors.add(createHash("sha256").update(`${Math.floor(e.t / DAY)}|${e.ip}|${e.ua}`).digest("base64"));
  }
  return { ...r, visits: visitors.size, pages, demos, sources, missing };
}

const top = (map, n = 10) => [...map].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).slice(0, n);
const table = (map, n) => (map.size ? top(map, n).map(([k, v]) => `${String(v).padStart(6)}  ${k}`).join("\n") : "     —");
const change = (now, before) => (before ? ` (${now >= before ? "+" : "−"}${Math.abs(Math.round((now / before - 1) * 100))}% спрямо предната седмица)` : "");

export function render(cur, prev, from, to) {
  const d = (ms) => new Date(ms).toLocaleDateString("bg-BG", { timeZone: "Europe/Sofia", day: "numeric", month: "long" });
  return [
    `portfolio.carbonstealth.eu · ${d(from)} – ${d(to - 1)}`, "",
    `Посетители по дни:  ${cur.visits}${change(cur.visits, prev.visits)}`,
    `Отворени страници:  ${cur.views}${change(cur.views, prev.views)}`,
    `Запитвания от формата: ${cur.enquiries}`,
    ...(cur.failedEnquiries ? [`!! Неуспешни запитвания: ${cur.failedEnquiries} — хора са писали, а писмото не е стигнало`] : []),
    "", "ДЕМОТА", table(cur.demos, 15), "", "СТРАНИЦИ", table(cur.pages, 12), "", "ОТКЪДЕ ИДВАТ", table(cur.sources, 12),
    ...(cur.missing.size ? ["", "НЕСЪЩЕСТВУВАЩИ АДРЕСИ (404)", table(cur.missing, 8)] : []),
    "", "От логовете на Nginx, без познатите ботове. Без бисквитки и без IP адреси в отчета.",
  ].join("\n");
}

export function readLogs(dir) {
  const files = readdirSync(dir).filter((f) => /^portfolio\.access\.log(\.\d+)?(\.gz)?$/.test(f));
  if (!files.length) throw new Error(`няма portfolio.access.log в ${dir}`);
  return files.flatMap((f) => { const b = readFileSync(join(dir, f)); return (f.endsWith(".gz") ? gunzipSync(b) : b).toString("utf8").split("\n"); });
}

async function main() {
  const to = Date.now(), from = to - 7 * DAY, lines = readLogs(LOG_DIR);
  const text = render(aggregate(lines, from, to), aggregate(lines, from - 7 * DAY, from), from, to);
  if (process.argv.includes("--print")) { console.log(text); return; }
  await mailOwner("Седмичен отчет", text);
  log("info", "report.sent");
}

if (process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href) {
  main().catch((e) => { log("error", "report.failed", { reason: String((e && e.message) || e).slice(0, 160) }); process.exit(1); });
}
