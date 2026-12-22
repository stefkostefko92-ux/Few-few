#!/usr/bin/env node
// backend/scripts/seal-at-rest.mjs
// Ръчно догонване на стария открит текст в тикетите и кандидатурите (К2.7, 3.18.0).
// Същата логика като нощната задача '30 4 * * *' — lib/atRestBackfill.js. Пусни го, докато не каже
// sealed=0. Идемпотентен: вече запечатаните редове не се пипат; в изхода има само броячи.
//
// Употреба (в backend контейнера):
//   node scripts/seal-at-rest.mjs              # пакети по 500
//   node scripts/seal-at-rest.mjs --batch 200
import { fileURLToPath } from "node:url";
import { prisma } from "../src/lib/prisma.js";
import { runAtRestBackfill } from "../src/lib/atRestBackfill.js";

function batchFromArgs(argv) {
  const i = argv.indexOf("--batch");
  const n = i >= 0 ? Number(argv[i + 1]) : 500;
  return Number.isInteger(n) && n > 0 ? n : 500;
}

export async function main(argv = process.argv.slice(2)) {
  const r = await runAtRestBackfill({ prisma, batch: batchFromArgs(argv) });
  console.log(`sealed=${r.sealed} skipped=${r.skipped} errors=${r.errors}`);
  if (r.errors > 0) process.exitCode = 1;
  return r;
}

// Само при пряко изпълнение — вносът (напр. от тест) не пипа базата.
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main()
    .catch((err) => { console.error(`✗ seal-at-rest се провали (${err?.name || "Error"})`); process.exitCode = 1; })
    .finally(() => prisma.$disconnect());
}
