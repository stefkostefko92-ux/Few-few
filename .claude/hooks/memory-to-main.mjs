#!/usr/bin/env node
// memory-to-main.mjs — Stop hook: поуките на агентите стигат до main до 2 дни (решение на собственика, 12.12.2026).
//
// Защо: поуките отиват в клона `agents/memory` и стигат до main само с PR. Той не е автоматичен — след #572
// (01.12.2026) нов не беше отворен и 129 записа стояха само в клона на паметта до 12.12. Агентите ги виждаха
// (memory-preload чете и чакащите), но main и всичко, строено от него, изоставаше. Кука не може сама да отвори
// и слее PR (това иска гейт и решение), затова налага реда като artifact-sync: сесията се връща ВЕДНЪЖ с
// точните стъпки, щом в клона на паметта има проверена поука, по-стара от 2 дни, която я няма в main.
//
// Мери по СЪДЪРЖАНИЕ (дървото на origin/main срещу дървото на agents/memory), не по историята — облачните
// копия често са плитки и `git log main..agents/memory` там лъже. Възрастта е датата на самата поука.
// Не блокира: няма origin/main или клон на паметта · всичко е в main · поуките са по-нови от 2 дни ·
// повторно спиране (stop_hook_active → само напомняне) · партида учене · Студио пулт. Fail-open.

import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import { sectionLessons, lessonIndex } from "../../tools/lib/memory-core.mjs";
import { lessonDate } from "../../tools/lib/memory-retrieval.mjs";
import { activeBatch } from "../../tools/lib/learning-batch.mjs";
import { isMain } from "../../tools/lib/is-main.mjs";

const ROOT = process.env.CLAUDE_PROJECT_DIR || join(dirname(fileURLToPath(import.meta.url)), "..", "..");
export const MAX_DAYS = 2;
const MEM_PATH = ".claude/agents/_memory";
const MAIN_REF = "refs/remotes/origin/main";
const MEM_REFS = ["refs/remotes/origin/agents/memory", "refs/heads/agents/memory"];

const git = (cwd, args) => spawnSync("git", args, { cwd, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
const rev = (cwd, ref) => { const r = git(cwd, ["rev-parse", "-q", "--verify", `${ref}^{commit}`]); return r.status === 0 ? r.stdout.trim() : null; };
const show = (cwd, sha, path) => { const r = git(cwd, ["show", `${sha}:${path}`]); return r.status === 0 ? r.stdout : ""; };

/** Чиста логика. pairs = [{file, main, mem, base?}] → {count, oldest, due, files}. `base` е файлът в общия
 *  предшественик: поука, която я има там, но не и в main, е махната нарочно (курирана) — не чака. */
export function lagFrom(pairs, today, days = MAX_DAYS) {
  const seen = new Set();
  let oldest = "";
  const files = new Set();
  for (const p of pairs || []) {
    const have = lessonIndex(p.main || "", p.base || "");
    for (const l of sectionLessons(p.mem || "", "verified")) {
      if (have.has(l) || seen.has(p.file + "\0" + l)) continue;
      seen.add(p.file + "\0" + l);
      files.add(p.file);
      const d = lessonDate(l);
      if (d && (!oldest || d < oldest)) oldest = d;
    }
  }
  const limit = new Date(Date.parse(today + "T00:00:00Z") - days * 86400000).toISOString().slice(0, 10);
  // „По-стара от 2 дни“: точно 2 дни не е изоставане (прегледът на #616).
  return { count: seen.size, oldest, due: Boolean(oldest) && oldest < limit, files: [...files] };
}

/** git → двойки „файл в main ↔ файл в клона на паметта“ за всеки сменен файл с поуки. */
export function collectPairs(cwd = ROOT) {
  const main = rev(cwd, MAIN_REF);
  if (!main) return [];
  const pairs = [];
  const tips = new Set();
  const remote = rev(cwd, MEM_REFS[0]);
  for (const ref of MEM_REFS) {
    const tip = rev(cwd, ref);
    if (!tip || tips.has(tip) || tip === main) continue;
    // Локалният клон, който е предшественик на отдалечения, не носи нищо ново — стар клон в копието не бива
    // да напомня до безкрай (прегледът на #616).
    if (ref !== MEM_REFS[0] && remote && git(cwd, ["merge-base", "--is-ancestor", tip, remote]).status === 0) continue;
    tips.add(tip);
    const d = git(cwd, ["diff", "--name-only", main, tip, "--", MEM_PATH]);
    if (d.status !== 0) continue;
    const mb = git(cwd, ["merge-base", main, tip]);
    const base = mb.status === 0 ? mb.stdout.trim() : null; // плитко копие → без общ предшественик
    for (const f of d.stdout.split("\n").filter((x) => x.endsWith(".md")))
      pairs.push({ file: f, main: show(cwd, main, f), mem: show(cwd, tip, f), base: base ? show(cwd, base, f) : "" });
  }
  return pairs;
}

export function message(lag) {
  return `Memory-to-main: ${lag.count} поук(и) в agents/memory не са в main, най-старата от ${lag.oldest} (над ${MAX_DAYS} дни; ` +
    `${lag.files.length} агента). Слей паметта в main: (1) git fetch origin main agents/memory ` +
    `(2) git merge-base --is-ancestor origin/main origin/agents/memory — иначе node tools/lib/memory-branch.mjs --sync ` +
    `(3) гейт върху копие: git worktree add --detach <scratchpad>/memwt origin/agents/memory, там node tools/agents/gate.mjs и ` +
    `node tools/security/secret-scan.mjs (4) PR agents/memory → main и сливане с sha= (expectedHeadSha) на върха ` +
    `(5) git worktree remove <scratchpad>/memwt. Ако задачата е само доклад или няма достъп до GitHub — кажи го изрично на потребителя.`;
}

function main() {
  if (process.env.STUDIOPULT === "1") process.exit(0);
  let payload = {};
  try { payload = JSON.parse(readFileSync(0, "utf8")); } catch { /* fail-open */ }
  const lag = lagFrom(collectPairs(ROOT), new Date().toISOString().slice(0, 10));
  if (!lag.due) process.exit(0);
  const msg = message(lag);
  const batch = activeBatch(ROOT);
  if (batch) { console.log(`⚠ Партида учене „${batch.label}“ тече до ${batch.until} — паметта се слива след нея. ${msg}`); process.exit(0); }
  if (payload.stop_hook_active) { console.log(`⚠ ${msg}`); process.exit(0); }
  console.error(msg);
  process.exit(2); // върни сесията веднъж
}

if (isMain(import.meta.url)) { try { main(); } catch { process.exit(0); } }
