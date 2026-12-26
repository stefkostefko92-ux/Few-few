#!/usr/bin/env node
// api/watch.mjs — алармата: минава ли формата отвън (Nginx → API) и отваря ли се сайтът. Пуска се от
// systemd таймера portfolio-watch.timer на всеки 5 минути; имейл тръгва само при СМЯНА на състоянието
// (паднало след 2 поредни провала · оправено) и напомняне на 24 ч, докато е паднало.
//
//   node watch.mjs          # една проверка (таймерът)
//   node watch.mjs --test   # праща пробен имейл — доказва, че алармата и формата наистина могат да пращат
//
// Граница: тече на същия сървър. Падне ли целият VPS или мрежата му, няма кой да прати писмото.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { log } from "./server.mjs";
import { mailOwner } from "./mail.mjs";

const SITE = process.env.WATCH_SITE || "https://portfolio.carbonstealth.eu";
const STATE_DIR = process.env.STATE_DIRECTORY || "/var/lib/portfolio-watch";
export const FAILS_TO_ALERT = 2;
export const REMIND_MS = 24 * 60 * 60 * 1000;
export const TARGETS = [
  { path: "/api/health", what: "формата за запитване (/api/health)" },
  { path: "/bg/", what: "началната страница (/bg/)" },
];

/** Проверява една цел; връща null при успех или причината като текст. */
export async function probe(base, path, fetchImpl = globalThis.fetch) {
  try {
    const r = await fetchImpl(base + path, { signal: AbortSignal.timeout(10_000), redirect: "manual", headers: { "user-agent": "portfolio-watch" } });
    return r.status === 200 ? null : `HTTP ${r.status}`;
  } catch (e) {
    return String((e && e.cause && e.cause.code) || (e && e.name) || "грешка").slice(0, 80);
  }
}

/** Чиста функция: старо състояние + провали сега → ново състояние и дали (и какво) да се прати. */
export function decide(prev, failures, now) {
  const p = { fails: 0, down: false, since: 0, mailed: 0, ...prev };
  if (!failures.length) return { state: { fails: 0, down: false, since: 0, mailed: 0 }, mail: p.down ? "up" : null, since: p.since };
  const fails = p.fails + 1, since = p.since || now;
  if (!p.down && fails < FAILS_TO_ALERT) return { state: { ...p, fails, since }, mail: null, since };
  const mail = !p.down ? "down" : now - p.mailed >= REMIND_MS ? "remind" : null;
  return { state: { fails, down: true, since, mailed: mail ? now : p.mailed }, mail, since };
}

const when = (ms) => new Date(ms).toLocaleString("bg-BG", { timeZone: "Europe/Sofia", dateStyle: "short", timeStyle: "short" });

export function message(kind, failures, since) {
  if (kind === "up") return { subject: "Оправено: сайтът и формата отговарят", text: `Всичко отговаря отново.\nПроблемът започна: ${when(since)}\n${SITE}` };
  const list = failures.map((f) => `- ${f.what}: ${f.reason}`).join("\n");
  return {
    subject: kind === "remind" ? "Още не работи" : "Не работи",
    text: `Не отговаря:\n${list}\n\nОт: ${when(since)}\n\nКакво да пуснете на сървъра:\n  systemctl status portfolio-api --no-pager\n  journalctl -u portfolio-api -n 50 --no-pager\n  curl -si http://127.0.0.1:4187/api/health\n  sudo systemctl restart portfolio-api\n\nДокато формата не работи, посетителите виждат телефоните, WhatsApp и имейла.`,
  };
}

async function main() {
  if (process.argv.includes("--test")) {
    await mailOwner("Пробна аларма", `Това е проба. Алармата за ${SITE} може да праща писма.`);
    console.log("пробният имейл е пратен");
    return;
  }
  const file = join(STATE_DIR, "state.json");
  let prev = {};
  try { prev = JSON.parse(readFileSync(file, "utf8")); } catch { /* първо пускане или повреден файл → начално състояние */ }
  const failures = [];
  for (const t of TARGETS) { const reason = await probe(SITE, t.path); if (reason) failures.push({ ...t, reason }); }
  const { state, mail, since } = decide(prev, failures, Date.now());
  log(failures.length ? "warn" : "info", "watch.checked", { failed: failures.map((f) => `${f.path} ${f.reason}`), mail });
  if (mail) { const m = message(mail, failures, since); await mailOwner(m.subject, m.text); }
  // Състоянието се пише СЛЕД писмото: не тръгне ли то, следващото минаване опитва пак.
  mkdirSync(STATE_DIR, { recursive: true });
  writeFileSync(file, JSON.stringify(state));
}

if (process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href) {
  main().catch((e) => { log("error", "watch.failed", { reason: String((e && e.message) || e).slice(0, 160) }); process.exit(1); });
}
