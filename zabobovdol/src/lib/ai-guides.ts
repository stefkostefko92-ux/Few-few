// Разделът „Изкуствен интелект (AI)“ — чиста логика (без база): темата, редът
// на уроците на страницата /ai и „готовите изречения“. Текстовете на уроците са
// в prisma/seed-ai-data.ts (после — в базата, редактират се от админ панела).
import { categorySlug } from "@/lib/howto";
import { AI_TOPIC } from "@/lib/ai-topic";

export { AI_TOPIC };

export type AiGroup = { id: string; title: string; intro: string; slugs: readonly string[] };

// Безопасността е първа: според Eurostat (17.12.2026) от българите на 65–74 г.,
// които не ползват AI, само 3% се притесняват за сигурността — затова рискът се
// показва преди ползата.
export const AI_GROUPS: readonly AiGroup[] = [
  {
    id: "pazete-se",
    title: "Първо се пазете",
    intro: "Измамниците вече ползват изкуствен интелект. Тези три урока важат и ако никога не го отворите.",
    slugs: ["ai-falshivi-videa-lekari", "ai-semeyna-duma", "ai-kakvo-ne-se-pishe"],
  },
  {
    id: "parvi-stapki",
    title: "Първи стъпки",
    intro: "Десет минути са достатъчни. Говорите на обикновен български — писането не е задължително.",
    slugs: ["ai-parvi-razgovor", "ai-proveri-otgovora"],
  },
  {
    id: "vseki-den",
    title: "С какво помага всеки ден",
    intro: "Във всеки урок има готово изречение — кажете го на глас или го копирайте.",
    slugs: [
      "ai-obyasni-pismo",
      "ai-izmama-li-e",
      "ai-napishi-vmesto-men",
      "ai-vaprosi-za-lekarya",
      "ai-snimay-i-pitay",
      "ai-stara-snimka",
      "ai-retsepta-gradina-patuvane",
    ],
  },
];

export const AI_LESSON_SLUGS: readonly string[] = AI_GROUPS.flatMap((g) => g.slugs);

export function isAiTopic(category: string): boolean {
  return categorySlug(category) === categorySlug(AI_TOPIC);
}

/**
 * Уроците от базата в реда на страницата. Скрит от админа урок просто липсва
 * (без празна карта); урок, добавен по-късно, отива в последната група.
 */
export function orderLessons<T extends { slug: string }>(items: readonly T[]): (Omit<AiGroup, "slugs"> & { items: T[] })[] {
  const bySlug = new Map(items.map((i) => [i.slug, i]));
  const known = new Set(AI_LESSON_SLUGS);
  const extra = items.filter((i) => !known.has(i.slug));
  return AI_GROUPS.map(({ slugs, ...g }, n) => ({
    ...g,
    items: [
      ...slugs.flatMap((s) => bySlug.get(s) ?? []),
      ...(n === AI_GROUPS.length - 1 ? extra : []),
    ],
  })).filter((g) => g.items.length > 0);
}

// Етикетът точно над изреченията („**Кажете в аптеката:**“) казва НА КОГО се
// говори — вади се от текста заедно с тях и стои под заглавието на блока.
const PROMPT_LABEL = /^\*\*([^*]{1,60}):\*\*$/;

export type Prompt = { text: string; /** Примерен отговор („>> …“) или празно. */ answer: string };
export type PromptGroup = { label: string; prompts: Prompt[] };

/**
 * „Готовите изречения“ в урок са цитатите в Markdown (редове с „> “). Вадят се
 * от текста, за да се покажат едро, с бутон „Копирайте“. Така редакторът ги
 * сменя от админ панела без ново поле в базата. Всеки блок цитати е отделна
 * група със своя етикет — урок може да има изречение за аптеката и друго за лекаря.
 * Ред с „>> “ е примерен отговор към изречението над него.
 */
export function splitPrompts(markdown: string): { body: string; groups: PromptGroup[] } {
  const groups: PromptGroup[] = [];
  const kept: string[] = [];
  let open = false; // още сме в същия блок цитати (празни редове не го прекъсват)
  for (const raw of markdown.replace(/\r\n/g, "\n").split("\n")) {
    const m = /^>(>?)\s?(.*)$/.exec(raw.trimEnd());
    if (!m) {
      if (raw.trim()) open = false;
      kept.push(raw.trimEnd());
      continue;
    }
    if (!open) {
      while (kept.length && !kept[kept.length - 1].trim()) kept.pop();
      const tag = kept.length ? PROMPT_LABEL.exec(kept[kept.length - 1].trim()) : null;
      if (tag) kept.pop();
      kept.push("");
      groups.push({ label: tag?.[1] ?? "", prompts: [] });
      open = true;
    }
    const text = m[2].trim();
    const list = groups[groups.length - 1].prompts;
    if (m[1]) {
      const last = list[list.length - 1];
      if (last && text) last.answer = last.answer ? `${last.answer}\n${text}` : text;
      continue;
    }
    const quoted = /^„([^„“]*)“$/.exec(text);
    const clean = (quoted ? quoted[1] : text).trim();
    if (clean) list.push({ text: clean, answer: "" });
  }
  const body = kept.join("\n").replace(/\n{3,}/g, "\n\n").trim();
  return { body, groups: groups.filter((g) => g.prompts.length > 0) };
}
