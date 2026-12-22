import { prisma } from "./_seedlib";
import { isDraftRecord } from "./drafts-core";

// Скрива публикувани чернови и примерни записи в справочника (виж drafts-core.ts).
// Нищо не се трие — само отметката „Публикувано“. Попълни ли човек телефона от
// админ панела и публикува записа, следващият деплой не го пипа.
//   npm run db:unpublish:drafts        (деплоят го пуска през db:content)
async function main() {
  const select = { id: true, slug: true, name: true, description: true, phone: true } as const;
  const [services, businesses] = await Promise.all([
    prisma.service.findMany({ where: { published: true }, select }),
    prisma.business.findMany({ where: { published: true }, select }),
  ]);
  const s = services.filter(isDraftRecord);
  const b = businesses.filter(isDraftRecord);
  await prisma.service.updateMany({ where: { id: { in: s.map((x) => x.id) } }, data: { published: false } });
  await prisma.business.updateMany({ where: { id: { in: b.map((x) => x.id) } }, data: { published: false } });
  for (const x of [...s, ...b]) console.log(`  – скрит: ${x.name} (${x.slug})`);
  console.log(`✔ Чернови в справочника: скрити ${s.length + b.length}`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
