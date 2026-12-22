#!/usr/bin/env node
// backend/scripts/backfill-paid-flag.mjs
// Еднократен backfill: синхронизира суровата `Server.isPremium` колона спрямо
// ПЛАТЕНОТО състояние (собствен план ≠ free ИЛИ активен безплатен грант).
//
// Защо е нужен: read пътищата резолвират ефективния tier през getServerTier,
// но суровата колона може да остане застояла (тих провал на синхрона) — а всеки
// четец на суровата колона (и MRR отчетите) би я видял грешно. Активният грант
// (`grantPlan`/`grantUntil`, 3.18.0) е платено състояние — същото правило като
// syncServerPaidFlag в lib/premium.js.
//
// Идемпотентен и безопасен: пише САМО където изчислената стойност се различава
// от текущата; не пипа планове, абонаменти или trial. Пусни веднъж след деплой.
//
// Употреба (в backend контейнера):
//   node scripts/backfill-paid-flag.mjs           # покажи какво БИ променил
//   node scripts/backfill-paid-flag.mjs --apply   # приложи промените
import { prisma } from "../src/lib/prisma.js";
import { grantActive } from "../src/lib/premium.js";

const APPLY = process.argv.includes("--apply");

async function main() {
  const servers = await prisma.server.findMany({
    select: {
      id: true, name: true, isPremium: true, plan: true, planSource: true,
      stripeSubscriptionId: true, grantPlan: true, grantUntil: true,
    },
  });

  const now = new Date();
  const drift = [];
  for (const s of servers) {
    const ownPaid = !!s.plan && s.plan !== "free";
    const granted = grantActive(s, now);
    // Заварен grandfather — виж syncServerPaidFlag в lib/premium.js. Без тази
    // проверка скриптът СВАЛЯ платен достъп на реални абонати отпреди `plan`.
    const legacyGrandfather = s.isPremium && !ownPaid && !granted
      && (!!s.stripeSubscriptionId || !!s.planSource);
    const shouldBe = ownPaid || granted || legacyGrandfather;
    if (s.isPremium !== shouldBe) {
      drift.push({
        ...s, shouldBe,
        reason: granted ? "free grant" : (ownPaid ? "own plan" : "no paid source"),
      });
    }
  }

  console.log(`Прегледани сървъри: ${servers.length}`);
  console.log(`Разминавания: ${drift.length}`);
  for (const d of drift) {
    console.log(`  ${d.isPremium} → ${d.shouldBe}  ${d.id} (${d.name ?? "?"})  [${d.reason}]`);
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
    await prisma.server.update({ where: { id: d.id }, data: { isPremium: d.shouldBe } });
    fixed++;
  }
  console.log(`\n✅ Обновени редове: ${fixed}`);
}

main()
  .catch((err) => { console.error("✗ backfill се провали:", err); process.exitCode = 1; })
  .finally(() => prisma.$disconnect());
