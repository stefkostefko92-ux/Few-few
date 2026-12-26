#!/usr/bin/env node
// Гейт за възрастта на вградените листи (вика се от tools/package.sh).
//
//   node tools/lists_age.mjs [THIRD_PARTY_NOTICES.txt] [--now YYYY-MM-DD]
//
// Източникът на истината е „Retrieved <дата>“ на всеки блок в THIRD_PARTY_NOTICES.txt (пише го
// build_filters.mjs при истинско сваляне). Пакет с лист по-стар от 14 дни не се събира (седмичният
// adblock-lists.yml ги опреснява; до 29.11.2026 листите гниеха тихо). URLhaus зависи от ключ
// (ABUSECH_AUTH_KEY само от средата) и е изключен по подразбиране: над 14 дни е ПРЕДУПРЕЖДЕНИЕ,
// чак над 90 дни — отказ. Изход: 0 = наред (възможно с предупреждение), 1 = стара листа.
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

export const MAX_DAYS = 14;
export const URLHAUS_FAIL_DAYS = 90;
const DAY = 86400000;

// → { stale: [{title, date, days}], warn: [...], total }
export function checkAges(text, nowMs = Date.now()) {
  const stale = [], warn = [];
  let total = 0;
  for (const block of text.split(/\n\s*\n/)) {
    const m = /^\s*Retrieved (\d{4}-\d{2}-\d{2})\b/m.exec(block);
    if (!m) continue;
    total++;
    const title = block.trim().split("\n")[0].trim();
    const t = Date.parse(m[1] + "T00:00:00Z");
    const days = Number.isNaN(t) ? Infinity : Math.floor((nowMs - t) / DAY);
    const item = { title, date: m[1], days };
    if (/^URLhaus\b/i.test(title)) {
      if (days > URLHAUS_FAIL_DAYS) stale.push(item);
      else if (days > MAX_DAYS) warn.push(item);
    } else if (days > MAX_DAYS) stale.push(item);
  }
  return { stale, warn, total };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const args = process.argv.slice(2);
  const ni = args.indexOf("--now");
  const now = ni >= 0 ? Date.parse(args.splice(ni, 2)[1] + "T12:00:00Z") : Date.now();
  const file = args[0] || join(dirname(fileURLToPath(import.meta.url)), "..", "THIRD_PARTY_NOTICES.txt");
  const { stale, warn, total } = checkAges(readFileSync(file, "utf8"), now);
  if (!total) { console.error("lists_age: няма „Retrieved“ дати в " + file); process.exit(1); }
  for (const w of warn) console.warn(`WARN  ${w.title}: ${w.date} (${w.days} дни; нужен е ABUSECH_AUTH_KEY за ребилд — изключен по подразбиране)`);
  for (const s of stale) console.error(`STALE ${s.title}: ${s.date} (${s.days} дни > ${s.title.startsWith("URLhaus") ? URLHAUS_FAIL_DAYS : MAX_DAYS})`);
  if (stale.length) {
    console.error(`lists_age: ${stale.length} от ${total} листи са остарели — node tools/build_filters.mjs && node tools/build_scriptlets.mjs`);
    process.exit(1);
  }
  console.log(`lists_age: ${total} листи, най-старата без URLhaus ≤ ${MAX_DAYS} дни${warn.length ? ` (${warn.length} предупреждение)` : ""}`);
}
