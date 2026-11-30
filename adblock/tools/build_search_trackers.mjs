#!/usr/bin/env node
// build_search_trackers.mjs — данните за „Тракери в търсенето“ (6.2.0): средният брой тракери на страница за
// най-посещаваните 10 000 сайта, от месечния набор на WhoTracks.me (Ghostery) — CC BY 4.0, с посочване.
//
//   node tools/build_search_trackers.mjs                 # последният публикуван месец
//   node tools/build_search_trackers.mjs --month 2026-10
//   node tools/build_search_trackers.mjs --csv <sites.csv> --month 2026-10   # от вече свален файл (без мрежа)
//
// Изход: rules/site_trackers.json — { v, month, source, licence, sites: { "cnn.com": 14, … } } (закръглено, ≥ 1) и
// блокът за WhoTracks.me в THIRD_PARTY_NOTICES.txt (заменя се на място; build_filters.mjs го пази).
// Разширението само ЧЕТЕ този файл: нищо не се тегли от мрежата и нищо не се праща (страниците с резултати
// питат service worker-а за домейните си, отговорът е от пакета).
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { createHash } from "node:crypto";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const BUCKET = "https://s3.amazonaws.com/data.whotracks.me";
export const OUT = join(ROOT, "rules", "site_trackers.json");
export const HOST_RE = /^(?=.{1,253}$)(?!-)[a-z0-9-]{1,63}(?:\.[a-z0-9-]{1,63})+$/;
// Parents that host other people's sites: a subdomain of one is somebody else's site, so its count is never borrowed
// (the service worker reads `shared`). Kept by hand, from the private section of the Public Suffix List and the hosts
// in the data — a new one: add it here and rebuild.
export const SHARED = ["amazonaws.com", "s3.amazonaws.com", "appspot.com", "azurewebsites.net", "bandcamp.com", "blogger.com",
  "blogspot.com", "carrd.co", "cloudfront.net", "fc2.com", "firebaseapp.com", "github.io", "gitlab.io", "glitch.me", "googleusercontent.com",
  "herokuapp.com", "itch.io", "livejournal.com", "medium.com", "myshopify.com", "neocities.org", "netlify.app", "notion.site", "pages.dev",
  "squarespace.com", "substack.com", "tumblr.com", "vercel.app", "web.app", "webflow.io", "weebly.com", "wixsite.com", "wordpress.com"];

// One CSV line → fields (the WhoTracks.me files quote only fields that need it).
export function splitCsv(line) {
  const out = [];
  let cur = "", q = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (q) {
      if (c === '"' && line[i + 1] === '"') { cur += '"'; i++; } else if (c === '"') q = false; else cur += c;
    } else if (c === '"') q = true;
    else if (c === ",") { out.push(cur); cur = ""; } else cur += c;
  }
  out.push(cur);
  return out;
}

// sites.csv → { site: rounded average trackers per page } (only valid hosts, at least 1).
export function parseSites(text) {
  const lines = text.split(/\r?\n/).filter(Boolean);
  const head = splitCsv(lines[0]);
  const iSite = head.indexOf("site"), iTr = head.indexOf("trackers");
  if (iSite < 0 || iTr < 0) throw new Error("sites.csv: no site/trackers column");
  const sites = {};
  for (const l of lines.slice(1)) {
    const f = splitCsv(l);
    const host = String(f[iSite] || "").trim().toLowerCase().replace(/^www\./, "");
    const n = Number(f[iTr]);
    if (!HOST_RE.test(host) || !Number.isFinite(n)) continue;
    sites[host] = Math.max(1, Math.round(n));
  }
  return sites;
}

async function latestMonth() {
  const now = new Date();
  for (let k = 0; k < 6; k++) {
    const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - k, 1));
    const m = d.toISOString().slice(0, 7);
    const r = await fetch(`${BUCKET}/?list-type=2&prefix=${m}/global/sites.csv`);
    if (r.ok && (await r.text()).includes(`<Key>${m}/global/sites.csv</Key>`)) return m;
  }
  throw new Error("no WhoTracks.me month found in the last 6 months");
}

export function noticeBlock(month, sha) {
  return [
    "WhoTracks.me (Ghostery) — trackers per site, " + month,
    "  Licence: CC BY 4.0 — full text: licenses/CC-BY-4.0.txt",
    "  Authors / homepage: Ghostery GmbH — https://www.ghostery.com/whotracksme",
    "  Source: " + BUCKET + "/" + month + "/global/sites.csv",
    "  What we use: the average number of trackers per page (column \"trackers\") of the 10 000 most visited",
    "  sites, rounded to a whole number, shown next to search results (rules/site_trackers.json).",
    "  SHA-256 of the file as downloaded: " + sha,
    "",
  ];
}

// Replace (or add before "Not bundled") the WhoTracks.me block in THIRD_PARTY_NOTICES.txt.
export function patchNotices(text, block) {
  const re = /WhoTracks\.me \(Ghostery\)[^\n]*\n(?: {2}[^\n]*\n)*\n/;
  if (re.test(text)) return text.replace(re, block.join("\n") + "\n");
  const at = text.indexOf("Not bundled — ");
  return at < 0 ? text + "\n" + block.join("\n") + "\n" : text.slice(0, at) + block.join("\n") + "\n" + text.slice(at);
}

async function main() {
  const arg = (n) => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1] : ""; };
  const month = arg("--month") || await latestMonth();
  if (!/^\d{4}-\d{2}$/.test(month)) throw new Error("--month YYYY-MM");
  let text;
  if (arg("--csv")) text = readFileSync(arg("--csv"), "utf8");
  else {
    const r = await fetch(`${BUCKET}/${month}/global/sites.csv`);
    if (!r.ok) throw new Error(`sites.csv for ${month}: HTTP ${r.status}`);
    text = await r.text();
  }
  const sha = createHash("sha256").update(text).digest("hex");
  const sites = parseSites(text);
  const n = Object.keys(sites).length;
  if (n < 5000) throw new Error(`only ${n} sites — refusing to write a thin file`);
  const sorted = Object.fromEntries(Object.keys(sites).sort().map((k) => [k, sites[k]]));
  const data = { v: 1, month, source: "WhoTracks.me (Ghostery)", licence: "CC BY 4.0", shared: SHARED, sites: sorted };
  writeFileSync(OUT, JSON.stringify(data) + "\n");
  const np = join(ROOT, "THIRD_PARTY_NOTICES.txt");
  if (existsSync(np)) writeFileSync(np, patchNotices(readFileSync(np, "utf8"), noticeBlock(month, sha)));
  console.log(`search trackers: ${n} sites from WhoTracks.me ${month} → rules/site_trackers.json (${(JSON.stringify(data).length / 1024).toFixed(0)} KB)`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main().catch((e) => { console.error("Error:", e.message); process.exit(1); });
}
