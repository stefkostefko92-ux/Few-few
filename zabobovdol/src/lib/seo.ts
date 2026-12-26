import type { Metadata } from "next";
import { SITE } from "@/lib/site";
import { isoDateTime } from "@/lib/format-date";
import { isDialablePhone, splitPhones } from "@/lib/phone";
import { localityOf, openingHoursLd } from "@/lib/seo-directory";

/**
 * Картинката при споделяне (Viber, Facebook) по подразбиране: името на
 * проекта и „не е сайтът на Община Бобов дол“ до собствения знак „БД“.
 * Общинският герб НЕ се ползва като лице на сайта (правният преглед от
 * 27.11.2026 — внушава, че сайтът е официален). Картинката се прави от
 * scripts/brand/gen-brand.js. `?v=` сменя адреса при нова картинка, иначе
 * мрежите показват старата от кеша си.
 */
export const OG_IMAGE = `${SITE.url}/og.png?v=3`;
export const OG_IMAGE_ALT = `${SITE.name} — независим граждански портал, не е сайтът на Община Бобов дол`;
import { plainText } from "@/lib/markdown";

export function canonical(path = "/"): string {
  return `${SITE.url}${path === "/" ? "" : path}`;
}

// Марката винаги е сред ключовите думи (правило на репото: ≥5, едната „Carbon Stealth“).
export const BRAND_KEYWORD = "Carbon Stealth";

export function withBrandKeyword(keywords: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const k of [...keywords, BRAND_KEYWORD]) {
    const t = k.trim();
    if (!t || seen.has(t.toLowerCase())) continue;
    seen.add(t.toLowerCase());
    out.push(t);
  }
  return out;
}

// Кратко описание (meta description) от свободен/Markdown текст: цели изречения
// до `max` знака; ако първото изречение е твърде дълго — отрязва по дума с „…“.
// Google показва около 150–160 знака, затова по подразбиране е 155.
export function summarize(src: string, max = 155): string {
  const t = plainText(src, Infinity);
  if (t.length <= max) return t;
  let end = -1;
  for (const m of t.slice(0, max + 1).matchAll(/[.!?](?=\s|$)/g)) {
    const i = m.index ?? -1;
    if (i < max) end = i;
  }
  if (end >= max * 0.5) return t.slice(0, end + 1);
  const cut = t.slice(0, max - 1);
  const space = cut.lastIndexOf(" ");
  return (space > 0 ? cut.slice(0, space) : cut).replace(/[\s,;:—–-]+$/, "") + "…";
}

// Описание на ръководство: краткият отговор; ако е под ~110 знака, се допълва със
// стъпките („… 3 стъпки: Отворете …“) — иначе в резултатите стои един ред, а
// търсещият не вижда, че вътре има обяснение стъпка по стъпка.
export function guideDescription(lead: string, steps: string[], max = 155): string {
  const text = plainText(lead, max);
  if (text.length >= 110 || steps.length === 0) return text;
  const intro = /[.!?…]$/.test(text) ? text : `${text}.`;
  const word = steps.length === 1 ? "1 стъпка" : `${steps.length} стъпки`;
  return plainText(`${intro} ${word}: ${steps.map((s) => (/[.!?…]$/.test(s) ? s : `${s}.`)).join(" ")}`, max);
}

// Името на сайта се долепя към заглавието („… · За Бобов дол“) само ако цялото се
// побира в резултатите (~60 знака). Иначе Google реже въпроса, а името така или
// иначе се показва отделно над резултата.
const TITLE_FIT = 60;
export function fitTitle(title: string): Metadata["title"] {
  return `${title} · ${SITE.name}`.length > TITLE_FIT ? { absolute: title } : title;
}

type PostForSeo = {
  title: string;
  content: string;
  excerpt: string;
  seoDescription?: string | null;
  source?: string;
  sourceUrl?: string;
};

// Има ли новината собствен текст за показване (тяло или резюме)? Внесените от
// сайта на общината публикации понякога са само заглавие + връзка — такава
// страница е празна за читателя и не трябва да се индексира / да е в sitemap-а.
export function postHasBody(p: Pick<PostForSeo, "content" | "excerpt">): boolean {
  return plainText(p.content, Infinity).length > 0 || p.excerpt.trim().length > 0;
}

// Meta description на новина — никога празно. Ред: ръчно SEO описание →
// резюме → първите изречения от текста → фактическо описание по заглавие и
// източник (без измислено съдържание).
export function postDescription(p: PostForSeo, max = 155): string {
  const manual = p.seoDescription?.trim();
  if (manual) return manual;
  const excerpt = p.excerpt.trim();
  if (excerpt) return excerpt;
  const fromBody = summarize(p.content, max);
  if (fromBody) return fromBody;

  const title = p.title.trim();
  const source = p.source?.trim();
  const fallback = source
    ? p.sourceUrl?.trim()
      ? `${title} — информация от ${source} с връзка към пълния текст в оригиналния източник.`
      : `${title} — информация от ${source}.`
    : `${title} — публикация в раздел „Новини“ на „${SITE.name}“.`;
  return summarize(fallback, max);
}

// Базови метаданни, наследявани и допълвани от всяка страница.
export function buildMetadata(opts: {
  title?: string;
  description?: string;
  path?: string;
  type?: "website" | "article";
  noindex?: boolean;
  /** Само с noindex: връзките от страницата пак да се следват (напр. филтри). */
  follow?: boolean;
  images?: string[];
  /** Ключови думи на страницата; „Carbon Stealth“ се добавя, ако липсва. */
  keywords?: string[];
}): Metadata {
  const title = opts.title;
  const description = opts.description ?? SITE.description;
  const url = canonical(opts.path ?? "/");
  const rawImages = opts.images?.length ? opts.images : [OG_IMAGE];
  // Структурирани изображения с размери и alt — по-добри карти в социални
  // мрежи и AI асистенти.
  const images = rawImages.map((u) => ({
    url: u,
    width: 1200,
    height: 630,
    alt: u === OG_IMAGE ? OG_IMAGE_ALT : (title ?? SITE.name),
  }));

  return {
    title: title ? fitTitle(title) : title,
    description,
    ...(opts.keywords?.length ? { keywords: withBrandKeyword(opts.keywords) } : {}),
    alternates: { canonical: url },
    robots: opts.noindex
      ? { index: false, follow: opts.follow ?? false }
      : { index: true, follow: true, "max-image-preview": "large" },
    openGraph: {
      type: opts.type ?? "website",
      url,
      siteName: SITE.name,
      title: title ? `${title} · ${SITE.name}` : SITE.name,
      description,
      locale: SITE.locale,
      images,
    },
    twitter: {
      card: "summary_large_image",
      title: title ? `${title} · ${SITE.name}` : SITE.name,
      description,
      images: rawImages,
    },
  };
}

// --- JSON-LD строители (за AEO / богати резултати) ---

// Устойчиви идентификатори на възлите — свързват графа (Organization ↔ WebSite ↔
// страници), за да изградят търсачките/AI ясна „карта на знанието".
export const ORG_ID = `${SITE.url}/#organization`;
export const WEBSITE_ID = `${SITE.url}/#website`;
export const CITY_ID = `${SITE.url}/#city`;
export const MUNICIPALITY_ID = `${SITE.url}/#municipality`;

// Идентичност на ГРАДА (не на портала) — проверено ръчно на 23.10.2026 в
// Wikidata (Special:EntityData/Q405175: „city in Bobov dol municipality,
// Kyustendil oblast, Bulgaria“, P17 = Q219 България, P131 = Q2401761 общината)
// и в bg.wikipedia (REST summary „Бобов дол“ → wikibase_item Q405175).
// sameAs означава „същият обект“, затова стои САМО на възела City. Сайтът на
// общината НЕ е sameAs на нашата Organization — ние не сме общината.
export const CITY_SAME_AS = [
  "https://www.wikidata.org/wiki/Q405175",
  "https://bg.wikipedia.org/wiki/%D0%91%D0%BE%D0%B1%D0%BE%D0%B2_%D0%B4%D0%BE%D0%BB",
  "https://en.wikipedia.org/wiki/Bobov_Dol",
] as const;
// Община Бобов дол като територия (Wikidata Q2401761, „municipality in
// Kyustendil oblast, Bulgaria“) — пак само обектът в Wikidata, не сайт.
export const MUNICIPALITY_SAME_AS = ["https://www.wikidata.org/wiki/Q2401761"] as const;

function municipalityNode() {
  return {
    "@type": "AdministrativeArea",
    "@id": MUNICIPALITY_ID,
    name: `Община ${SITE.geo.city}`,
    sameAs: [...MUNICIPALITY_SAME_AS],
    containedInPlace: { "@type": "AdministrativeArea", name: SITE.geo.region },
  };
}

function cityNode() {
  return {
    "@type": "City",
    "@id": CITY_ID,
    name: SITE.geo.city,
    sameAs: [...CITY_SAME_AS],
    containedInPlace: { "@id": MUNICIPALITY_ID },
    address: {
      "@type": "PostalAddress",
      addressLocality: SITE.geo.city,
      addressRegion: SITE.geo.region,
      postalCode: SITE.geo.postalCode,
      addressCountry: SITE.geo.countryCode,
    },
  };
}

/** Самостоятелен възел „град Бобов дол“ (напр. за /grada). */
export function cityLd() {
  return { "@context": "https://schema.org", ...cityNode() };
}

export function organizationLd(opts?: { sameAs?: string[] }) {
  const sameAs = (opts?.sameAs ?? []).filter(Boolean);
  return {
    "@context": "https://schema.org",
    "@type": "Organization",
    "@id": ORG_ID,
    name: SITE.name,
    alternateName: SITE.shortName,
    url: SITE.url,
    description: SITE.description,
    // Изрично: проектът НЕ е общината (и не е „същото“ като фирмата, която го
    // прави — тя е parentOrganization, не sameAs). Търсачките и AI отговорите
    // да не слеят трите.
    disambiguatingDescription: "Независим граждански портал — не е официалният сайт на Община Бобов дол",
    slogan: SITE.slogan,
    // Собствен знак на проекта (словесна марка), НЕ общинският герб — гербът
    // като лого на частен проект би внушавал, че сайтът е на общината.
    logo: {
      "@type": "ImageObject",
      url: `${SITE.url}/brand/za-bobov-dol-logo.png`,
      width: 512,
      height: 512,
    },
    image: OG_IMAGE,
    // Регистрираното дружество: един @id във всички наши продукти, пълни реквизити, sameAs само
    // към профилите, посочени от собственика.
    parentOrganization: {
      "@type": "Organization",
      "@id": SITE.company.id,
      name: SITE.company.tradeName,
      legalName: SITE.company.legalName,
      url: SITE.company.website,
      vatID: SITE.company.vat,
      taxID: SITE.company.eik,
      email: SITE.company.email,
      telephone: SITE.contact.phone,
      address: {
        "@type": "PostalAddress",
        streetAddress: SITE.company.street,
        addressLocality: SITE.geo.city,
        postalCode: SITE.geo.postalCode,
        addressCountry: SITE.geo.countryCode,
      },
      sameAs: [...SITE.company.profiles],
    },
    publishingPrinciples: `${SITE.url}/za-nas`,
    knowsLanguage: "bg",
    // Теми, по които порталът е авторитет — силен сигнал за AI/answer-engine
    // цитиране (entity-disambiguation). Съответства на основните рубрики.
    knowsAbout: [
      `електронни услуги в ${SITE.geo.city}`,
      `важни телефони и услуги в ${SITE.geo.city}`,
      "пенсии и социални помощи",
      "местни данъци и такси",
      "защита от телефонни и онлайн измами",
      `дежурна аптека и лекар в ${SITE.geo.city}`,
      `обществен транспорт в ${SITE.geo.city}`,
      "преходът към еврото в България",
    ],
    // Пълните възли на общината и града се описват тук веднъж (layout ги
    // слага на всяка страница); другаде се сочат само по @id.
    areaServed: [municipalityNode(), cityNode()],
    address: {
      "@type": "PostalAddress",
      addressLocality: SITE.geo.city,
      addressRegion: SITE.geo.region,
      postalCode: SITE.geo.postalCode,
      addressCountry: SITE.geo.countryCode,
    },
    ...(sameAs.length ? { sameAs } : {}),
    ...(SITE.contact.email || SITE.contact.phone
      ? {
          contactPoint: {
            "@type": "ContactPoint",
            ...(SITE.contact.email ? { email: SITE.contact.email } : {}),
            ...(SITE.contact.phone ? { telephone: SITE.contact.phone } : {}),
            contactType: "customer support",
            areaServed: SITE.geo.countryCode,
            availableLanguage: ["Bulgarian"],
          },
        }
      : {}),
  };
}

export function websiteLd() {
  return {
    "@context": "https://schema.org",
    "@type": "WebSite",
    "@id": WEBSITE_ID,
    name: SITE.name,
    alternateName: SITE.shortName,
    url: SITE.url,
    description: SITE.description,
    inLanguage: "bg",
    publisher: { "@id": ORG_ID },
    about: { "@id": CITY_ID },
    potentialAction: {
      "@type": "SearchAction",
      target: {
        "@type": "EntryPoint",
        urlTemplate: `${SITE.url}/tarsene?q={search_term_string}`,
      },
      "query-input": "required name=search_term_string",
    },
  };
}

// Описва конкретна страница и я свързва с WebSite възела; добавя „speakable"
// за гласови асистенти (AEO) — кои части да се четат на глас.
export function webPageLd(opts: {
  name: string;
  description?: string;
  path: string;
  type?: "WebPage" | "AboutPage" | "ContactPage" | "CollectionPage" | "FAQPage";
  lastReviewed?: string;
  /** ISO дата на последната редакция — същата, която страницата показва. */
  dateModified?: string;
}) {
  return {
    "@context": "https://schema.org",
    "@type": opts.type ?? "WebPage",
    "@id": `${canonical(opts.path)}#webpage`,
    url: canonical(opts.path),
    name: opts.name,
    ...(opts.description ? { description: opts.description } : {}),
    inLanguage: "bg",
    isPartOf: { "@id": WEBSITE_ID },
    publisher: { "@id": ORG_ID },
    ...(opts.lastReviewed ? { lastReviewed: opts.lastReviewed } : {}),
    ...(opts.dateModified ? { dateModified: opts.dateModified } : {}),
    speakable: {
      "@type": "SpeakableSpecification",
      cssSelector: ["h1", ".prose-content"],
    },
  };
}

export function breadcrumbLd(items: { name: string; path: string }[]) {
  // Устойчив @id (на текущата страница) — свързва трохите с останалия граф.
  const last = items[items.length - 1];
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    "@id": `${canonical(last?.path ?? "/")}#breadcrumb`,
    itemListElement: items.map((it, i) => ({
      "@type": "ListItem",
      position: i + 1,
      name: it.name,
      item: canonical(it.path),
    })),
  };
}

export function faqPageLd(
  faqs: { question: string; answerText: string }[],
  url?: string,
) {
  return {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    ...(url
      ? { "@id": `${canonical(url)}#faq`, url: canonical(url), mainEntityOfPage: canonical(url) }
      : {}),
    inLanguage: "bg",
    isPartOf: { "@id": WEBSITE_ID },
    publisher: { "@id": ORG_ID },
    mainEntity: faqs.map((f) => ({
      "@type": "Question",
      name: f.question,
      acceptedAnswer: { "@type": "Answer", text: f.answerText },
    })),
  };
}

export function localBusinessLd(b: {
  name: string;
  description?: string;
  address?: string;
  phone?: string;
  url?: string;
  website?: string;
  lat?: number | null;
  lng?: number | null;
  hours?: string;
  // Правилен schema.org тип (напр. GovernmentOffice за администрация,
  // MedicalClinic за здраве, School за образование) — по подразбиране LocalBusiness.
  schemaType?: string;
  /** Пътят на нашата страница за мястото — за @id и mainEntityOfPage. */
  path?: string;
  sameAs?: string[];
}) {
  const loc = localityOf(b);
  const hours = openingHoursLd(b.hours);
  const sameAs = (b.sameAs ?? []).filter(Boolean);
  return {
    "@context": "https://schema.org",
    "@type": b.schemaType || "LocalBusiness",
    ...(b.path ? { "@id": `${canonical(b.path)}#place`, mainEntityOfPage: canonical(b.path) } : {}),
    name: b.name,
    ...(b.description ? { description: plainText(b.description, 300) } : {}),
    ...(b.website ? { url: b.website } : b.url ? { url: b.url } : {}),
    // Номер с грешна дължина („0702 2016“) не отива в търсачките; от няколко
    // номера в едно поле — първият верен (telephone е един номер).
    ...((t) => (t ? { telephone: t } : {}))(b.phone ? splitPhones(b.phone).find(isDialablePhone) : undefined),
    // Населеното място идва от адреса: НОИ Кюстендил не е в Бобов дол, а
    // националните линии (112, БДЖ) нямат местен адрес.
    ...(loc
      ? {
          address: {
            "@type": "PostalAddress",
            ...(b.address ? { streetAddress: b.address } : {}),
            addressLocality: loc.city,
            ...(loc.home || ["Кюстендил", "Дупница"].includes(loc.city) ? { addressRegion: SITE.geo.region } : {}),
            ...(loc.home ? { postalCode: SITE.geo.postalCode } : {}),
            addressCountry: SITE.geo.countryCode,
          },
        }
      : {}),
    ...(b.lat && b.lng
      ? {
          geo: {
            "@type": "GeoCoordinates",
            latitude: b.lat,
            longitude: b.lng,
          },
        }
      : {}),
    ...(hours ? { openingHoursSpecification: hours } : {}),
    ...(sameAs.length ? { sameAs } : {}),
  };
}

// Новинарска статия — за Google Top stories/Discover и AI цитиране.
export function newsArticleLd(a: {
  title: string;
  description?: string;
  url: string;
  publishedAt?: Date | null;
  updatedAt?: Date | null;
  image?: string;
}) {
  const published = (a.publishedAt ?? a.updatedAt ?? new Date()).toISOString();
  const modified = (a.updatedAt ?? a.publishedAt ?? new Date()).toISOString();
  return {
    "@context": "https://schema.org",
    "@type": "NewsArticle",
    headline: a.title.slice(0, 110),
    ...(a.description ? { description: a.description } : {}),
    mainEntityOfPage: a.url,
    inLanguage: "bg",
    isAccessibleForFree: true,
    datePublished: published,
    dateModified: modified,
    image: [a.image || OG_IMAGE],
    author: { "@id": ORG_ID },
    publisher: { "@id": ORG_ID },
  };
}

// Списък с елементи (директория) — помага на търсачки и AI да разберат
// категорийните страници като подреден списък.
export function itemListLd(
  items: { name: string; path: string }[],
  name?: string,
) {
  return {
    "@context": "https://schema.org",
    "@type": "ItemList",
    ...(name ? { name } : {}),
    numberOfItems: items.length,
    itemListElement: items.map((it, i) => ({
      "@type": "ListItem",
      position: i + 1,
      name: it.name,
      url: canonical(it.path),
    })),
  };
}

// Инструкция със стъпки — за AI извличане на стъпки (HowTo звезди Google вече
// не показва). Дата и автор се дават САМО при реална проверка от човек
// (`reviewedAt`), никога от updatedAt — иначе лъжем, че е проверено днес.
export function howToLd(h: {
  name: string;
  description?: string;
  steps: string[];
  url: string;
  /** ISO дата на последната реална проверка (Faq.reviewedAt). */
  reviewedAt?: string;
  /** Пълните адреси на илюстрациите „Как изглежда на телефона“. */
  images?: string[];
}) {
  return {
    "@context": "https://schema.org",
    "@type": "HowTo",
    name: h.name,
    url: h.url,
    inLanguage: "bg",
    ...(h.description ? { description: h.description } : {}),
    ...(h.reviewedAt ? { dateModified: h.reviewedAt, author: { "@id": ORG_ID } } : {}),
    ...(h.images?.length ? { image: h.images } : {}),
    step: h.steps.map((s, i) => ({
      "@type": "HowToStep",
      position: i + 1,
      text: s,
    })),
  };
}

// Най-новата от реалните дати за `lastmod` в sitemap — никога „сега“.
// Празни/невалидни стойности се прескачат; без нито една дата → `fallback`.
export function latestDate(dates: (Date | null | undefined)[], fallback: Date): Date {
  let best: number | null = null;
  for (const d of dates) {
    const t = d instanceof Date ? d.getTime() : NaN;
    if (Number.isFinite(t) && (best === null || t > best)) best = t;
  }
  return best === null ? fallback : new Date(best);
}

export function eventLd(e: {
  name: string;
  description?: string;
  startAt: Date;
  endAt?: Date | null;
  location?: string;
  address?: string;
  url?: string;
}) {
  return {
    "@context": "https://schema.org",
    "@type": "Event",
    name: e.name,
    ...(e.description ? { description: e.description } : {}),
    // startAt/endAt са стенно софийско време от админ полето — „09:33Z“ би
    // казало на търсачките 11:33/12:33. Пишем момента с отместването на София.
    startDate: isoDateTime(e.startAt, { wall: true }),
    ...(e.endAt ? { endDate: isoDateTime(e.endAt, { wall: true }) } : {}),
    eventAttendanceMode: "https://schema.org/OfflineEventAttendanceMode",
    eventStatus: "https://schema.org/EventScheduled",
    location: {
      "@type": "Place",
      name: e.location || SITE.geo.city,
      address: {
        "@type": "PostalAddress",
        streetAddress: e.address || undefined,
        addressLocality: SITE.geo.city,
        addressRegion: SITE.geo.region,
        postalCode: SITE.geo.postalCode,
        addressCountry: SITE.geo.countryCode,
      },
    },
    ...(e.url ? { url: e.url } : {}),
  };
}
