import { prisma } from "@/lib/prisma";
import { getGuideIndex } from "@/lib/howto-index";
import { categoryPath } from "@/lib/howto";
import { buildLlmsTxt, type LlmsData } from "@/lib/llms";

// Чете от базата, затова не се генерира при билд (CI билдва с фиктивна база).
// При грешка — същият файл без телефоните и ръководствата.
export const dynamic = "force-dynamic";

async function load(): Promise<LlmsData> {
  try {
    const [index, services, top, obituaries] = await Promise.all([
      getGuideIndex(),
      prisma.service.findMany({
        where: { published: true },
        orderBy: [{ isEmergency: "desc" }, { category: "asc" }, { order: "asc" }],
        select: { name: true, phone: true, slug: true },
      }),
      prisma.faq.findMany({
        where: { published: true },
        orderBy: [{ views: "desc" }, { order: "asc" }],
        select: { question: true, slug: true },
        take: 60,
      }),
      prisma.obituary.count({ where: { published: true } }),
    ]);
    return {
      topics: index.categories.map((c) => ({ name: c.name, href: categoryPath(c.slug), count: c.count })),
      // Само тези, които са в индекса — дублите пренасочват.
      guides: top.filter((g) => index.bySlug.has(g.slug)).slice(0, 40),
      phones: services,
      hasObituaries: obituaries > 0,
    };
  } catch {
    return { topics: [], guides: [], phones: [], hasObituaries: false };
  }
}

export async function GET() {
  return new Response(buildLlmsTxt(await load()), {
    headers: { "content-type": "text/plain; charset=utf-8" },
  });
}
