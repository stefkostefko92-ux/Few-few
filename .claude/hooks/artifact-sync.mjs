#!/usr/bin/env node
// artifact-sync.mjs — Stop hook: агентите научиха нещо → артефактът на флота се обновява ВИНАГИ.
//
// Решение на собственика (2026-09-23): „искам да ъпдейтваш винаги и артефакта на агентите, когато се
// учат". Кука не може сама да публикува Artifact (това е инструмент на модела, не на шела), затова
// налагаме реда на харнеса: ако клонът на паметта `agents/memory` е напреднал спрямо последния
// ПУБЛИКУВАН връх, сесията не спира тихо — връща се ВЕДНЪЖ с точните стъпки.
//
// Не блокира: няма клон на паметта · върхът вече е публикуван · повторно спиране (stop_hook_active →
// само напомняне; иначе безкраен цикъл, ако публикуването е невъзможно в тази среда). Fail-open.

import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import { publishedTip, ARTIFACT_URL } from "../../tools/docs/build-artifact.mjs";
import { activeBatch } from "../../tools/lib/learning-batch.mjs";
import { isMain } from "../../tools/lib/is-main.mjs";

const ROOT = process.env.CLAUDE_PROJECT_DIR || join(dirname(fileURLToPath(import.meta.url)), "..", "..");

// САМО локалният клон на паметта: той се появява, когато В ТОЗИ clone е публикувана поука (куката или
// harvest). Отдалеченият `origin/agents/memory` идва с всеки нов clone — ако гледахме него, всяка нова
// сесия щеше да иска публикуване, без агентите да са научили нищо.
export function learnedTip(cwd = ROOT) {
  const r = spawnSync("git", ["rev-parse", "-q", "--verify", "refs/heads/agents/memory^{commit}"], { cwd, encoding: "utf8" });
  return r.status === 0 ? r.stdout.trim() : null;
}

// Артефактът се строи САМО от agents-dashboard/ — затова сравняваме дървото на тази папка, не commit-а.
// Иначе всеки commit в клона на паметта, който не пипа таблото (напр. запис за употреба на токени),
// би искал ненужно републикуване.
export function dashboardTree(cwd, ref) {
  if (!ref) return null;
  const r = spawnSync("git", ["rev-parse", "-q", "--verify", `${ref}:agents-dashboard`], { cwd, encoding: "utf8" });
  return r.status === 0 ? r.stdout.trim() : null;
}

/** Чиста логика: нужно ли е обновяване и какво да се каже. */
export function artifactDue(tip, published) {
  if (!tip || tip === published) return null;
  const s = tip.slice(0, 8);
  return `Artifact-sync: агентите научиха нови поуки (agents/memory → ${s}), а артефактът на флота е от ` +
    `${published ? published.slice(0, 8) : "по-стара версия"}. Обнови го (папка от малки файлове, не монолит): ` +
    `(1) list_files на ${ARTIFACT_URL} → JSON-а в <scratchpad>/live.json ` +
    `(2) node tools/docs/artifact-dir.mjs <scratchpad>/artifact --live <scratchpad>/live.json — печата файловете за качване, KB за прочит, remove и партиди ≤150 KB ` +
    `(3) publish_files (patch) на СЪЩИЯ адрес ${ARTIFACT_URL}, партидите в дадения ред; remove — с последната ` +
    `(4) node tools/docs/artifact-dir.mjs --mark-published ${tip} <scratchpad>/artifact. ` +
    `Ако публикуването е невъзможно в тази среда, кажи го изрично на потребителя.`;
}

function main() {
  // Студио пулт (28.11.2026): диспечерът не може и не бива да публикува артефакта — мълчим (задава я само пултът).
  if (process.env.STUDIOPULT === "1") process.exit(0);
  let payload = {};
  try { payload = JSON.parse(readFileSync(0, "utf8")); } catch { /* fail-open */ }
  const tip = learnedTip(ROOT), published = publishedTip(ROOT);
  const same = tip && published && dashboardTree(ROOT, tip) && dashboardTree(ROOT, tip) === dashboardTree(ROOT, published);
  const msg = same ? null : artifactDue(tip, published);
  if (!msg) process.exit(0);
  // Тече партида учене (tools/lib/learning-batch.mjs) — артефакт след нея, не на всяко спиране по средата.
  const batch = activeBatch(ROOT);
  if (batch) { console.log(`⚠ Партида учене „${batch.label}“ тече до ${batch.until} — артефактът се обновява след нея. ${msg}`); process.exit(0); }
  if (payload.stop_hook_active) { console.log(`⚠ ${msg}`); process.exit(0); }
  console.error(msg);
  process.exit(2); // върни сесията веднъж
}

if (isMain(import.meta.url)) { try { main(); } catch { process.exit(0); } }
