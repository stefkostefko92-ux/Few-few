#!/usr/bin/env node
// backend/scripts/backfill-paid-flag.mjs
// Еднократен backfill: синхронизира суровата `Server.isPremium` колона спрямо
// ПЛАТЕНОТО състояние (собствен план ≠ free ИЛИ активен безплатен грант).
//
// Защо е нужен: read пътищата резолвират ефективния tier през getServerTier,
// но суровата колона може да остане застояла (тих провал на синхрона) — а всеки
// четец на суровата колона (и MRR отчетите) би я видял грешно.
//
// Правилото е САМО в lib/premium.js (paidFlagFor); записът минава през
// syncServerPaidFlag, който връща и срока на архивите при сваляне. До 3.19.0
// скриптът носеше свое копие без `accessUntil` и сваляше отменен, но платен до
// края на периода сървър.
//
// Идемпотентен и безопасен: пише САМО където изчислената стойност се различава
// от текущата; не пипа планове, абонаменти или trial.
//
// Употреба (в backend контейнера):
//   node scripts/backfill-paid-flag.mjs           # покажи какво БИ променил
//   node scripts/backfill-paid-flag.mjs --apply   # приложи промените
import { prisma } from "../src/lib/prisma.js";
import { PAID_FLAG_SELECT, paidFlagFor, syncServerPaidFlag } from "../src/lib/premium.js";

const APPLY = process.argv.includes("--apply");

async function main() {
  const servers = await prisma.server.findMany({ select: { id: true, name: true, ...PAID_FLAG_SELECT } });
  const drift = servers.map((s) => ({ ...s, shouldBe: paidFlagFor(s) })).filter((s) => s.isPremium !== s.shouldBe);

  console.log(`Прегледани сървъри: ${servers.length}`);
  console.log(`Разминавания: ${drift.length}`);
  for (const d of drift) {
    console.log(`  ${d.isPremium} → ${d.shouldBe}  ${d.id} (${d.name ?? "?"})`);
  }

  if (!drift.length) {
    console.log("✅ Нищо за поправяне — колоната е в синхрон.");
    return;
  }
  if (!APPLY) {
    console.log("\nПробен ход (нищо не е записано). Пусни пак с --apply, за да приложиш.");
    return;
  }

  let fixed = 0;
  for (const d of drift) {
    await syncServerPaidFlag(d.id);
    fixed++;
  }
  console.log(`\n✅ Обновени редове: ${fixed}`);
}

main()
  .catch((err) => { console.error("✗ backfill се провали:", err); process.exitCode = 1; })
  .finally(() => prisma.$disconnect());
