import { prisma } from "./_seedlib";
import { AI_GUIDES } from "./seed-ai-data";
import { freshLessons } from "./seed-ai-core";

// Уроците „Изкуствен интелект (AI)“ → базата (темата на страницата /ai).
//
// СЪЗДАВА само липсващите: пускането в живата база е безопасно и бързо — урок,
// редактиран или скрит от админ панела, не се пипа, нито броячът на прегледите.
//   npm run db:seed:ai                   # създава липсващите
//   npm run db:seed:ai -- --overwrite    # за разработка: презаписва текстовете
//
// При деплой scripts/deploy.sh го пуска с --once (през `npm run db:content`): уроците
// влизат сами, а белегът в SiteSetting помни кои са добавяни — нов урок влиза при
// следващия деплой, а ИЗТРИТ от админа не се връща (seed-ai-core.ts). Ръчното
// пускане без --once създава липсващите винаги.
const OVERWRITE = process.argv.includes("--overwrite");
const ONCE = process.argv.includes("--once");
const MARK = "content_ai_lessons";

async function main() {
  const data = AI_GUIDES.map((g) => ({
    slug: g.slug,
    question: g.question,
    category: g.category,
    answer: g.answer,
    steps: g.steps.join("\n"),
    tags: g.tags,
    relatedLinks: g.relatedLinks.join("\n"),
    seoTitle: g.seoTitle,
    seoDescription: g.seoDescription,
    order: g.order,
    published: true,
  }));
  const saved = await prisma.siteSetting.findUnique({ where: { key: MARK } });
  const { fresh, mark } = freshLessons(data, saved?.value ?? null);
  const res = await prisma.faq.createMany({ data: ONCE ? fresh : data, skipDuplicates: true });
  let overwritten = 0;
  if (OVERWRITE) {
    for (const { slug, published: _published, ...rest } of data) {
      await prisma.faq.update({ where: { slug }, data: rest });
      overwritten++;
    }
  }
  await prisma.siteSetting.upsert({ where: { key: MARK }, create: { key: MARK, value: mark }, update: { value: mark } });
  const total = await prisma.faq.count({ where: { slug: { in: data.map((d) => d.slug) } } });
  console.log(
    `✔ Уроци за AI: създадени ${res.count}, в базата ${total} от ${data.length}` +
      (OVERWRITE ? `, презаписани ${overwritten}` : ""),
  );
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
