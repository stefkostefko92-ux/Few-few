import test from "node:test";
import assert from "node:assert/strict";
import robots from "@/app/robots";
import { buildLlmsTxt } from "@/lib/llms";
import { FOOTER_MORE, FOOTER_NAV, PRIMARY_NAV, SITE } from "@/lib/site";
import { getIllustrations, illustrationUrls } from "@/lib/howto-illustrations";

test("robots.txt: публичното е отворено, служебното — не; без остарели имена", () => {
  const r = robots();
  const rules = Array.isArray(r.rules) ? r.rules : [r.rules];
  for (const g of rules) {
    assert.equal(g.allow, "/");
    // /tarsene е затворен нарочно: всяко търсене отива в отчета „какво не намират хората“.
    assert.deepEqual(g.disallow, ["/admin", "/api", "/tarsene"]);
  }
  const agents = rules.flatMap((g) => g.userAgent ?? []);
  // Тези решават дали сайтът може да бъде цитиран (не обучението на модели).
  for (const a of ["*", "Googlebot", "Bingbot", "OAI-SearchBot", "ChatGPT-User", "Claude-SearchBot", "Claude-User", "PerplexityBot", "DuckAssistBot"]) {
    assert.ok(agents.includes(a), `липсва ${a}`);
  }
  for (const old of ["anthropic-ai", "Claude-Web"]) assert.ok(!agents.includes(old), `${old} вече не съществува`);
  assert.equal(new Set(agents).size, agents.length, "повторен бот");
  assert.equal(r.sitemap, `${SITE.url}/sitemap.xml`);
  assert.equal(r.host, undefined, "Host: не е част от стандарта, никой не го чете");
});

test("всеки раздел е вързан от футъра на всяка страница (менюто се рисува чак при отваряне)", () => {
  const linked = new Set([...FOOTER_NAV, ...FOOTER_MORE].map((i) => i.href));
  for (const i of PRIMARY_NAV) assert.ok(linked.has(i.href), `${i.href} няма връзка в HTML-а на вътрешните страници`);
  const all = [...FOOTER_NAV, ...FOOTER_MORE].map((i) => i.href);
  assert.equal(new Set(all).size, all.length, "повторена връзка във футъра");
});

test("илюстрациите на ръководствата влизат в sitemap-а с пълен адрес, без повторения", () => {
  const urls = illustrationUrls("ai-obyasni-pismo");
  assert.equal(urls.length, getIllustrations("ai-obyasni-pismo").length);
  for (const u of urls) assert.match(u, new RegExp(`^${SITE.url}/kak-da/[a-z0-9-]+\\.webp$`));
  assert.deepEqual(illustrationUrls("nyama-takova"), []);
});

test("llms.txt: форматът на предложението — заглавие, цитат, раздели и [връзка](адрес): описание", () => {
  const txt = buildLlmsTxt({
    topics: [{ name: "Здраве", href: "/kak-da/kategoriya/zdrave", count: 40 }],
    guides: [{ question: "Как да видя здравното си досие?", slug: "zdravno-dosie" }],
    phones: [
      { name: "Община Бобов дол", phone: "0702 62323", slug: "obshtina" },
      { name: "Без телефон", phone: "", slug: "x" },
      { name: "Грешен", phone: "000 000 000", slug: "y" },
    ],
    hasObituaries: false,
  });
  const lines = txt.split("\n");
  assert.match(lines[0], /^# /);
  assert.ok(lines.some((l) => l.startsWith("> ")));
  assert.match(txt, /не е официалният сайт на Община Бобов дол/i);
  assert.match(txt, new RegExp(`- \\[Как да видя здравното си досие\\?\\]\\(${SITE.url}/kak-da/zdravno-dosie\\)`));
  assert.match(txt, /- \[Община Бобов дол\]\([^)]+\/uslugi\/obshtina\): 0702 6 23 23/);
  assert.doesNotMatch(txt, /Без телефон|Грешен|undefined|null/);
  assert.doesNotMatch(txt, /\/pomeni/);
  // Всяка точка в списъка е връзка или кратък факт — без голи адреси.
  for (const l of lines.filter((x) => /^- .*https?:/.test(x))) assert.match(l, /^- \[[^\]]+\]\(https?:\/\/[^)]+\)/, l);
  assert.deepEqual(buildLlmsTxt({ topics: [], guides: [], phones: [], hasObituaries: true }).includes("/pomeni"), true);
});
