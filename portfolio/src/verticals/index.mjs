// verticals/index.mjs — страниците „Изработка на сайт за <бизнес>“: една на демо, ×3 езика. Уникалният текст
// е в bg/en/it.mjs (ключ = id на демото); общите части идват от i18n.vertical; числата — от pricing.mjs.
// Пътят е /<lang>/<base>/<slug на демото>/ — слъгът е същият като на демото, само базата е различна.
import bg from "./bg.mjs";
import en from "./en.mjs";
import it from "./it.mjs";
import { DEMOS } from "../demos/index.mjs";
import { PATHS } from "../lib/html.mjs";

export const VERTICALS = { bg, en, it };
export const verticalPath = (lang, demo) => `${PATHS.vertical[lang]}${demo.slug[lang]}/`;
export const verticalPaths = (demo) => Object.fromEntries(["bg", "en", "it"].map((l) => [l, verticalPath(l, demo)]));

// Всяко демо има вертикала на всеки език — гейтнато и тук (билдът пада шумно, не тихо пропуска страница).
for (const d of DEMOS) for (const l of ["bg", "en", "it"]) {
  const v = VERTICALS[l][d.id];
  if (!v || !v.h1 || !v.title || !v.desc || v.intro?.length !== 2 || v.faq?.length !== 3) throw new Error(`verticals/${l}.mjs: липсва или е непълен запис за „${d.id}“`);
}

/** Браншът като съществително в изречение („сайт за …“); категорията на демото е надпис и не винаги става. */
const NOUN = {
  burger: { en: "fast food restaurant" },
  hotel: { bg: "хотел или къща за гости", en: "hotel or guest house", it: "hotel o casa vacanze" },
  stroitelstvo: { en: "construction company" },
};
export const noun = (lang, demo) => NOUN[demo.id]?.[lang] ?? demo.t[lang].category.charAt(0).toLowerCase() + demo.t[lang].category.slice(1);
/** Слага бранша в шаблон с {business}; в английския „a“ става „an“ пред гласна. */
export const fillBusiness = (s, lang, demo) => { const b = noun(lang, demo); return String(s).replace(/\ba \{business\}/g, `${lang === "en" && /^[aeiou]/.test(b) ? "an" : "a"} ${b}`).replace(/\{business\}/g, b); };
