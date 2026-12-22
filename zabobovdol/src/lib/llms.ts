// Съдържанието на /llms.txt — чиста логика (маршрутът подава данните от базата).
// Форматът е по предложението llmstxt.org: # име, > резюме, ## раздели с
// „- [заглавие](адрес): описание“. Google Search не го ползва (насоките му от
// 2026 г.); полезен е за други AI инструменти, които го четат по желание.
import { displayPhone } from "@/lib/seo-directory";
import { SITE, PRIMARY_NAV, LEGAL_NAV, type NavItem } from "@/lib/site";
import { guidesLabel } from "@/lib/howto";

export type LlmsData = {
  topics: { name: string; href: string; count: number }[];
  guides: { question: string; slug: string }[];
  phones: { name: string; phone: string; slug: string }[];
  hasObituaries: boolean;
};

const clean = (s: string) => s.replace(/\u00a0/g, " ").replace(/\u2011/g, "-").replace(/[[\]]/g, "").trim();
const link = (label: string, href: string, note = "") => `- [${clean(label)}](${SITE.url}${href})${note ? `: ${clean(note)}` : ""}`;
const nav = (i: NavItem) => link(i.label, i.href, i.description);
const section = (title: string, lines: string[]) => (lines.length ? `## ${title}\n${lines.join("\n")}\n` : "");

export function buildLlmsTxt(d: LlmsData): string {
  const phones = d.phones.flatMap((p) => {
    const n = displayPhone(p.phone);
    return n ? [link(p.name, `/uslugi/${p.slug}`, n)] : [];
  });
  const total = d.topics.reduce((n, t) => n + t.count, 0);
  return [
    `# ${SITE.name}\n`,
    `> ${SITE.description}\n`,
    `Независим граждански портал за град ${SITE.geo.city} (${SITE.geo.region}, ${SITE.geo.country}) и селата в общината. ` +
      `Порталът не е официалният сайт на Община ${SITE.geo.city}. Езикът е български. При спешност в България се звъни на 112.\n`,
    section("Раздели", PRIMARY_NAV.filter((i) => d.hasObituaries || i.href !== "/pomeni").map(nav)),
    section(`Телефони в ${SITE.geo.city} и региона`, phones),
    section(`Ръководства „Как да…“ по теми${total ? ` (${guidesLabel(total)})` : ""}`, d.topics.map((t) => link(t.name, t.href, guidesLabel(t.count)))),
    section("Най-четени ръководства", d.guides.map((g) => link(g.question, `/kak-da/${g.slug}`))),
    section("За печат и за телефона", [
      link("Важни телефони за печат", "/pechat"),
      link("Седмицата в Бобов дол (лист А4)", "/pechat/sedmitsa"),
      link("Автобусно разписание за печат", "/pechat/avtobus"),
      link("Памятка за изкуствения интелект", "/pechat/ai"),
      link("Сайтът като приложение на телефона", "/instaliraj"),
      link("Известия за ток, вода, измами и новини", "/izvestiya"),
      link("За близките — как да настроите телефона на родител", "/za-blizkite"),
    ]),
    section("За проекта", [
      link("За проекта", "/za-nas"),
      link("Контакти", "/kontakti", `${SITE.contact.email}, ${displayPhone(SITE.contact.phone)}`),
      ...LEGAL_NAV.map((i) => link(i.label, i.href)),
      link("Карта на сайта (XML)", "/sitemap.xml"),
    ]),
  ]
    .filter(Boolean)
    .join("\n");
}
