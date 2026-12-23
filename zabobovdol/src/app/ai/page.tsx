import Link from "next/link";
import type { Metadata } from "next";
import { prisma } from "@/lib/prisma";
import { ArticleActions, EmptyState, PageHero, SectionHeader, StepList } from "@/components/ui";
import { ExternalLink, Lock, Search, Stethoscope, type LucideIcon } from "@/components/icons";
import { JsonLd } from "@/components/JsonLd";
import { AiAssistedNote } from "@/components/AiAssistedNote";
import { PrintSourceLine } from "@/components/PrintSourceLine";
import { buildMetadata, itemListLd, webPageLd } from "@/lib/seo";
import { plainText } from "@/lib/markdown";
import { SECTION } from "@/lib/section-names";
import { AI_TOPIC, orderLessons } from "@/lib/ai-guides";
import { GuideList } from "@/app/kak-da/_components/GuideList";

export const dynamic = "force-dynamic";

const TITLE = "Изкуствен интелект за начинаещи: 12 лесни урока";
const DESCRIPTION =
  "Как да говорите с AI помощник като Gemini или ChatGPT на български, какво никога да не му пишете и как да познаете фалшиво видео. За възрастни хора.";

export const metadata: Metadata = buildMetadata({
  title: TITLE,
  description: DESCRIPTION,
  path: "/ai",
  keywords: [
    "изкуствен интелект за начинаещи",
    "изкуствен интелект за възрастни",
    "как да ползвам изкуствен интелект",
    "ChatGPT на български",
    "Gemini на български",
    "фалшиви видеа с лекари",
    "Carbon Stealth",
  ],
});

const RULES: { icon: LucideIcon; title: string; text: string }[] = [
  {
    icon: Lock,
    title: "Без лични данни",
    text: "Никога ЕГН, пароли, ПИН, номер на карта, лична карта или епикриза.",
  },
  {
    icon: Search,
    title: "Важното се проверява",
    text: "Телефон, срок, сума или закон — само от официално място. AI греши уверено.",
  },
  {
    icon: Stethoscope,
    title: "Здравето е при лекаря",
    text: "Не спирайте лекарство по съвет от екран. При спешност — 112.",
  },
];

// Проверено в официалните страници на производителите на 22.12.2026.
const CHECKED = "22 декември 2026 г.";
const HELPERS: { name: string; say: string; maker: string; text: string; href: string; hrefLabel: string }[] = [
  {
    name: "Gemini",
    say: "„Джемини“",
    maker: "Google",
    text: "Най-лесен за телефон с Android: влизате с профила, който вече имате. Нужен е Android 9 или по-нов.",
    href: "https://support.google.com/gemini/answer/14554984?hl=bg",
    hrefLabel: "Помощ за Gemini на български",
  },
  {
    name: "ChatGPT",
    say: "„Чат Джи Пи Ти“",
    maker: "OpenAI",
    text: "Работи на Android, iPhone и компютър. Менютата му могат да се сменят на български.",
    href: "https://chatgpt.com",
    hrefLabel: "Отворете ChatGPT",
  },
  {
    name: "BgGPT",
    say: "„Бе Ге Джи Пи Ти“",
    maker: "INSAIT, София",
    text: "Българският помощник. Отваря се в браузъра, без инсталиране; без вход дава само няколко въпроса.",
    href: "https://bggpt.ai",
    hrefLabel: "Отворете BgGPT",
  },
];

const FOR_FAMILY = [
  "Инсталирайте Gemini или ChatGPT от Google Play или App Store. Нека човекът сам въведе паролата си.",
  "Сложете иконата на първия екран, до Viber.",
  "Задайте заедно първия въпрос на глас — нещо, което наистина му трябва днес.",
  "Уговорете семейната тайна дума срещу подправени гласове.",
  "Отпечатайте памятката и я оставете до телефона.",
];

const SOURCES: { label: string; href: string }[] = [
  { label: "Eurostat — кой ползва изкуствен интелект", href: "https://ec.europa.eu/eurostat/databrowser/view/isoc_ai_iaiu/default/table" },
  {
    label: "Европейски надзорни органи — измамите и изкуственият интелект (PDF)",
    href: "https://www.eba.europa.eu/sites/default/files/2026-01/fa63af9a-bafd-4821-baee-48c7c8fb6490/Online%20financial%20frauds%20and%20scams%20in%20an%20AI%20world_BG.pdf",
  },
  {
    label: "Factcheck.bg — фалшиво видео за диабет",
    href: "https://factcheck.bg/onlajn-izmama-reklamira-falshiv-lek-za-diabet-s-imenata-na-izvestni-lichnosti/",
  },
  { label: "Google — поверителност в Gemini", href: "https://support.google.com/gemini/answer/13594961?hl=bg" },
  {
    label: "Оксфордски университет — AI и здравните съвети (на английски)",
    href: "https://www.ox.ac.uk/news/2026-02-10-new-study-warns-risks-ai-chatbots-giving-medical-advice",
  },
];

async function getLessons() {
  const rows = await prisma.faq.findMany({
    where: { published: true, category: AI_TOPIC },
    select: { id: true, slug: true, question: true, answer: true, seoDescription: true, reviewedAt: true },
    orderBy: [{ order: "asc" }, { slug: "asc" }],
  });
  return rows.map((r) => ({
    id: r.id,
    slug: r.slug,
    question: r.question,
    snippet: plainText(r.seoDescription?.trim() || r.answer, 170),
    reviewed: r.reviewedAt !== null,
  }));
}

export default async function AiPage() {
  const lessons = await getLessons();
  const groups = orderLessons(lessons);

  return (
    <>
      <JsonLd
        data={[
          webPageLd({ name: TITLE, description: DESCRIPTION, path: "/ai", type: "CollectionPage" }),
          ...(lessons.length
            ? [
                itemListLd(
                  groups.flatMap((g) => g.items).map((l) => ({ name: l.question, path: `/kak-da/${l.slug}` })),
                  "Уроци за изкуствен интелект",
                ),
              ]
            : []),
        ]}
      />
      <PageHero
        eyebrow={SECTION.daily}
        title="Изкуствен интелект на разбираем език"
        intro="AI помощникът е програма, на която говорите на български, а тя отговаря. Обяснява писма, пише молби, предлага рецепта. Тук са кратки уроци — първо как да се пазите, после с какво помага."
        crumbs={[{ name: "Изкуствен интелект (AI)", path: "/ai" }]}
      />

      <div className="container-content space-y-14 py-10">
        <div className="grid items-start gap-8 lg:grid-cols-[minmax(0,1fr),minmax(0,1.1fr)] lg:gap-12">
          <SampleChat />
          <section aria-labelledby="tri-pravila">
            <SectionHeader id="tri-pravila" title="Три правила за начало" />
            <ul role="list" className="space-y-5">
              {RULES.map((r) => {
                const Icon = r.icon;
                return (
                  <li key={r.title} className="flex gap-4">
                    <span className="icon-chip">
                      <Icon aria-hidden />
                    </span>
                    <div className="min-w-0">
                      <h3 className="h-card">{r.title}</h3>
                      <p className="mt-0.5 text-base text-slate-700">{r.text}</p>
                    </div>
                  </li>
                );
              })}
            </ul>
            {lessons.some((l) => l.slug === "ai-parvi-razgovor") && (
              <Link href="/kak-da/ai-parvi-razgovor" className="btn-primary mt-7 w-full sm:w-auto">
                Започнете първия си разговор
              </Link>
            )}
          </section>
        </div>

        {groups.length === 0 ? (
          <EmptyState
            title="Уроците се добавят в момента."
            hint="Дотогава вижте трите правила по-горе и съветите в „Пазете се от измами“."
          />
        ) : (
          groups.map((g) => (
            <section key={g.id} id={g.id} aria-labelledby={`${g.id}-zaglavie`}>
              <h2 id={`${g.id}-zaglavie`} className="section-title">
                {g.title}
              </h2>
              <p className="mt-4 max-w-2xl text-base text-slate-700">{g.intro}</p>
              <GuideList items={g.items} as="h3" className="mt-5" />
            </section>
          ))
        )}

        <section aria-labelledby="koy-pomoshtnik">
          <SectionHeader id="koy-pomoshtnik" title="Кой помощник да изберете" />
          <p className="max-w-2xl text-base text-slate-700">
            Един е достатъчен — останете на него, докато свикнете. И трите разбират български и имат безплатна
            версия с ограничен брой въпроси.
          </p>
          <ul role="list" className="mt-5 grid gap-4 md:grid-cols-3">
            {HELPERS.map((h) => (
              <li key={h.name} className="panel flex flex-col">
                <h3 className="text-xl font-bold text-slate-900">{h.name}</h3>
                <p className="text-base text-slate-600">
                  Казва се {h.say}. Прави го {h.maker}.
                </p>
                <p className="mt-3 flex-1 text-base text-slate-800">{h.text}</p>
                <a
                  href={h.href}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="link mt-3 inline-flex min-h-tap items-center gap-1.5 text-base"
                >
                  {h.hrefLabel}
                  <ExternalLink className="h-4 w-4 shrink-0" aria-hidden />
                  <span className="sr-only"> (отваря се в нов прозорец)</span>
                </a>
              </li>
            ))}
          </ul>
          <p className="mt-3 text-base text-slate-600">
            По официалните им страници към {CHECKED} Сайтът не е свързан с тези компании.
          </p>
        </section>

        <section aria-labelledby="za-detsata" className="callout-note max-w-3xl sm:p-6">
          <h2 id="za-detsata" className="text-2xl font-bold text-slate-900">
            За децата и внуците: десет минути, които помагат
          </h2>
          <p className="mt-2 text-base text-slate-800">
            Най-трудното е първото включване. Ако сте до майка си или дядо си, направете го вместо тях:
          </p>
          <StepList steps={FOR_FAMILY} className="mt-5" />
          <div className="no-print mt-6 grid gap-3 sm:flex sm:flex-wrap">
            <Link href="/pechat/ai" className="btn-secondary w-full sm:w-auto">
              Памятка за печат
            </Link>
            <Link href="/za-blizkite" className="btn-secondary w-full sm:w-auto">
              Още за близките
            </Link>
          </div>
        </section>

        <div className="max-w-3xl">
          <details className="group">
            <summary className="link-quiet inline-flex min-h-tap cursor-pointer items-center text-base font-semibold text-slate-800">
              Откъде са фактите
            </summary>
            <ul className="mt-2 list-disc space-y-2 pl-6 text-base text-slate-700">
              {SOURCES.map((s) => (
                <li key={s.href}>
                  <a href={s.href} target="_blank" rel="noopener noreferrer" className="link">
                    {s.label}
                    <span className="sr-only"> (отваря се в нов прозорец)</span>
                  </a>
                </li>
              ))}
            </ul>
          </details>
          <ArticleActions
            shareTitle="Изкуствен интелект на разбираем език — За Бобов дол"
            shareText="Кратки уроци за възрастни хора: как да се пазим от фалшиви видеа и с какво помага AI. Изпратете ги на мама и татко."
            sharePath="/ai"
          />
          {lessons.some((l) => !l.reviewed) && <AiAssistedNote className="mt-6" />}
          <PrintSourceLine path="/ai" />
        </div>
      </div>
    </>
  );
}

/** Какво изобщо е това — показано с един истински по вид разговор, вместо обяснено. */
function SampleChat() {
  return (
    <figure className="panel sm:p-6" aria-labelledby="primer-razgovor">
      <figcaption id="primer-razgovor" className="text-base font-semibold text-slate-600">
        Така изглежда един разговор
      </figcaption>
      <div className="mt-4 space-y-4 text-lg leading-relaxed">
        <p className="ml-auto w-fit max-w-[88%] rounded-2xl rounded-br-lg bg-brand-700 px-4 py-3 text-white print:border print:border-slate-400 print:bg-white print:text-black">
          <span className="sr-only">Вие питате: </span>
          Имам картофи, яйца и сирене. Какво да сготвя за двама?
        </p>
        <p className="w-fit max-w-[92%] rounded-2xl rounded-bl-lg bg-paper-muted px-4 py-3 text-slate-900 print:border print:border-slate-400">
          <span className="sr-only">AI помощникът отговаря: </span>
          Картофена запеканка. Нарежете три картофа, залейте ги с две разбити яйца и натрошено сирене и печете
          40 минути на 200 градуса. Да ви напиша ли списък с продуктите?
        </p>
        <p className="ml-auto w-fit max-w-[88%] rounded-2xl rounded-br-lg bg-brand-700 px-4 py-3 text-white print:border print:border-slate-400 print:bg-white print:text-black">
          <span className="sr-only">Вие питате: </span>
          Да, но без много мазнина.
        </p>
      </div>
      <p className="mt-4 text-base text-slate-600">Примерен разговор. Пита се на обикновен български, на глас или с писане.</p>
    </figure>
  );
}
