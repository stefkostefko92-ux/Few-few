import type { Metadata } from "next";
import { SITE } from "@/lib/site";
import { buildMetadata } from "@/lib/seo";
import { SECTION } from "@/lib/section-names";
import { PageHero } from "@/components/ui";
import {
  Sheet112,
  SheetFooter,
  SheetHead,
  SheetLayout,
  SHEET_TITLE,
  sheetCrumbs,
} from "../_components/PrintKit";

export const metadata: Metadata = {
  ...buildMetadata({
    title: "Памятка за изкуствения интелект — лист за печат",
    description:
      "Един лист A4 с едър шрифт за до телефона: какво никога не се казва на AI помощник, какво да направите при обаждане за пари и готови изречения за всеки ден.",
    path: "/pechat/ai",
  }),
  keywords: [
    "памятка изкуствен интелект",
    "ChatGPT за възрастни",
    "Gemini на български",
    "телефонни измами памятка",
    "лист за печат",
    "Carbon Stealth",
  ],
};

const NEVER = ["ЕГН и лична карта", "Пароли, ПИН и кодове от SMS", "Банкова карта и сметка", "Епикризи и изследвания"];
const CALL = [
  "Питам за семейната тайна дума.",
  "Не я знае? Затварям.",
  "Звъня аз — на номера, който имам.",
];
// Същите като в уроците (prisma/seed-ai-data.ts) — по едно за най-честите случаи.
const SAY = [
  "Обясни ми това писмо с прости думи.",
  "Прилича ли това съобщение на измама и по какво личи?",
  "Напиши учтива молба до общината за…",
  "Кои пет въпроса да задам на лекаря?",
  "Какво да сготвя с картофи, яйца и сирене?",
  "Обясни го по-просто. Дай ми пример.",
];

// Лист A4, портрет — трябва да излиза на ЕДНА страница (виж PrintKit).
export default function AiSheetPage() {
  return (
    <>
      <PageHero
        className="no-print"
        eyebrow={SECTION.print}
        title={SHEET_TITLE["/pechat/ai"]}
        intro="Най-важното за изкуствения интелект на един лист. Отпечатайте го и го сложете до телефона — у дома или при възрастен близък."
        crumbs={sheetCrumbs("/pechat/ai")}
      />
      <SheetLayout current="/pechat/ai" note="Листът е за хартия A4." printLabel="Отпечатайте памятката">
        <SheetHead title="AI помощникът — памятка" subtitle="До телефона, за всеки ден" />

        <div className="mt-5 grid gap-4 sm:grid-cols-2 print:mt-4 print:grid-cols-2">
          <section className="callout-danger border-2 border-crimson-300" aria-labelledby="nikoga">
            <h3 id="nikoga" className="text-xl font-bold text-crimson-700">
              Никога не казвам и не пиша
            </h3>
            <ul className="mt-2 list-disc space-y-1 pl-5 text-lg text-slate-900">
              {NEVER.map((t) => (
                <li key={t}>{t}</li>
              ))}
            </ul>
          </section>
          <section className="callout-warning border-2" aria-labelledby="zvanyat">
            <h3 id="zvanyat" className="text-xl font-bold text-slate-900">
              Близък звъни и иска пари?
            </h3>
            <ol className="mt-2 list-decimal space-y-1 pl-6 text-lg text-slate-900">
              {CALL.map((t) => (
                <li key={t}>{t}</li>
              ))}
            </ol>
          </section>
        </div>

        <section className="mt-6 print:mt-5" aria-labelledby="kazvam">
          <h3 id="kazvam" className="text-xl font-bold text-slate-900">
            Готови изречения
          </h3>
          <ul role="list" className="mt-2 divide-y divide-slate-300 border-y border-slate-300 text-lg text-slate-900">
            {SAY.map((t) => (
              <li key={t} className="py-2">
                „{t}“
              </li>
            ))}
          </ul>
        </section>

        <section className="mt-6 print:mt-5" aria-labelledby="proveryavam">
          <h3 id="proveryavam" className="text-xl font-bold text-slate-900">
            Винаги проверявам
          </h3>
          <p className="mt-1 text-lg text-slate-900">
            AI греши уверено. Телефон, срок и сума гледам на официално място. Лекарство не спирам и не сменям без
            лекар. Гъби не разпознавам по снимка.
          </p>
        </section>

        <Sheet112 compact className="mt-6 print:mt-5" />

        <SheetFooter
          qr={
            // Растерен QR код към /ai?s=print (scripts/brand/gen-qr.js).
            // eslint-disable-next-line @next/next/no-img-element
            <img src="/qr-ai.png" alt={`QR код към ${SITE.domain}/ai`} width={96} height={96} className="h-24 w-24" />
          }
          lead={<>12 кратки урока: {SITE.domain}/ai</>}
        />
      </SheetLayout>
    </>
  );
}
