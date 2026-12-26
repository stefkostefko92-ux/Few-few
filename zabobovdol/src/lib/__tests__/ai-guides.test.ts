import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { AI_GROUPS, AI_LESSON_SLUGS, AI_TOPIC, isAiTopic, orderLessons, splitPrompts } from "@/lib/ai-guides";
import { AI_GUIDES } from "../../../prisma/seed-ai-data";
import { categorySlug, parseTags, splitLead, topicPageFor, topicSectionOf } from "@/lib/howto";
import { getIllustrations } from "@/lib/howto-illustrations";
import { buildTermGroups, rankIndex } from "@/lib/search";

// Разделът „Изкуствен интелект (AI)“ (22.12.2026): 12 кратки урока за
// възрастни хора. Тестът пази това, което прави урока полезен и безопасен —
// готово изречение, кратки стъпки, предупрежденията на място — и че страницата
// /ai, сийдът и картинките говорят за едни и същи уроци.

const bySlug = new Map(AI_GUIDES.map((g) => [g.slug, g]));
const text = (slug: string) => {
  const g = bySlug.get(slug);
  assert.ok(g, `липсва урокът ${slug}`);
  return `${g.question}\n${g.answer}\n${g.steps.join("\n")}`;
};

test("12 урока, всеки точно веднъж — и на страницата /ai, и в сийда", () => {
  assert.equal(AI_GUIDES.length, 12);
  assert.equal(new Set(AI_GUIDES.map((g) => g.slug)).size, 12);
  assert.equal(new Set(AI_GUIDES.map((g) => g.question)).size, 12);
  assert.deepEqual([...AI_LESSON_SLUGS].sort(), AI_GUIDES.map((g) => g.slug).sort());
  // Безопасността е първа — изводът от проучването (само 3% от неползващите
  // на 65–74 г. се притесняват за сигурността, Eurostat 2026).
  assert.equal(AI_GROUPS[0].id, "pazete-se");
  for (const g of AI_GUIDES) assert.equal(g.category, AI_TOPIC);
});

test("всеки урок е кратък и по една мярка: накратко, стъпки, етикети, картинка", () => {
  for (const g of AI_GUIDES) {
    const lead = splitLead(g.answer);
    assert.ok(lead, `${g.slug}: липсва „Накратко“ (кратък първи абзац)`);
    assert.ok(g.steps.length >= 4 && g.steps.length <= 7, `${g.slug}: ${g.steps.length} стъпки (искаме 4–7)`);
    for (const s of g.steps) assert.ok(s.length <= 190, `${g.slug}: дълга стъпка (${s.length}): ${s}`);
    assert.ok(parseTags(g.tags).length >= 4, `${g.slug}: малко етикети`);
    assert.ok(g.seoDescription.length >= 70 && g.seoDescription.length <= 170, `${g.slug}: описание ${g.seoDescription.length} знака`);
    const pics = getIllustrations(g.slug);
    assert.ok(pics.length > 0, `${g.slug}: няма илюстрация`);
    for (const p of pics) {
      assert.ok(existsSync(join(process.cwd(), "public", p.src)), `${p.src} липсва`);
      assert.ok(p.alt.length > 20, `${p.src}: описанието за екранен четец е твърде кратко`);
    }
  }
});

test("всеки урок дава готово изречение за казване или преписване", () => {
  for (const g of AI_GUIDES) {
    const { groups, body } = splitPrompts(g.answer);
    const prompts = groups.flatMap((x) => x.prompts.map((p) => p.text));
    for (const x of groups) assert.ok(x.label, `${g.slug}: над изречението не пише на кого се казва`);
    assert.ok(prompts.length >= 1, `${g.slug}: няма готово изречение (ред с „> “)`);
    for (const p of prompts) {
      assert.ok(p.length >= 12 && p.length <= 330, `${g.slug}: изречението е ${p.length} знака`);
      assert.doesNotMatch(p, /[*_[\]]/, `${g.slug}: в изречението има разметка — ще се копира с нея`);
    }
    assert.doesNotMatch(body, /^>/m, "изреченията не остават и в текста");
  }
});

// Обещано след проучването: готово изречение И пример за отговор. В картинката
// отговорът е дребен, а екранният четец не го чува — затова е и в текста.
test("уроците за разговор с помощника показват и примерен отговор", () => {
  const toPeople = new Set(["ai-falshivi-videa-lekari", "ai-semeyna-duma"]); // казват се на хора
  for (const g of AI_GUIDES) {
    const answers = splitPrompts(g.answer).groups.flatMap((x) => x.prompts.map((p) => p.answer)).filter(Boolean);
    if (toPeople.has(g.slug)) {
      assert.equal(answers.length, 0, g.slug);
      continue;
    }
    assert.ok(answers.length >= 1, `${g.slug}: няма примерен отговор (ред с „>> “)`);
    for (const a of answers) assert.ok(a.length >= 40 && a.length <= 420, `${g.slug}: отговорът е ${a.length} знака`);
  }
});

test("предупрежденията стоят в самите уроци, не само на началната страница", () => {
  assert.match(text("ai-falshivi-videa-lekari"), /не спирайте/i);
  assert.match(text("ai-falshivi-videa-lekari"), /аптек/i);
  for (const w of ["ЕГН", "парол", "ПИН", "лична карта"]) {
    assert.ok(text("ai-kakvo-ne-se-pishe").includes(w), `„Какво не се пише“: липсва „${w}“`);
  }
  assert.match(text("ai-proveri-otgovora"), /телефон/i);
  // Прегледът на Правния разбирач (22.12.2026): името се закрива, здравните документи не се качват,
  // изключената история не значи „не се пази“, лекарства не се разчитат по снимка.
  assert.match(text("ai-obyasni-pismo"), /Закрийте с лист хартия името, ЕГН/);
  assert.match(text("ai-obyasni-pismo"), /Не е за:\*\* епикризи/);
  assert.match(text("ai-kakvo-ne-se-pishe"), /епикризи/);
  assert.match(text("ai-kakvo-ne-se-pishe"), /около два месеца/);
  assert.doesNotMatch(text("ai-kakvo-ne-se-pishe"), /без риск/);
  assert.match(text("ai-falshivi-videa-lekari"), /Вече сте спрели лекарство/);
  assert.match(text("ai-snimay-i-pitay"), /нито кутия, нито листовка/);
  assert.match(text("ai-snimay-i-pitay"), /112/);
  assert.match(text("ai-izmama-li-e"), /112/);
  assert.match(text("ai-semeyna-duma"), /112/);
  assert.match(text("ai-vaprosi-za-lekarya"), /112/);
  assert.match(text("ai-vaprosi-za-lekarya"), /не (поставя|е) диагноза|диагноза/i);
  assert.match(text("ai-snimay-i-pitay"), /гъб/i);
  assert.match(text("ai-snimay-i-pitay"), /лекарств/i);
  assert.match(text("ai-stara-snimka"), /измисл/i);
});

test("текстът е за възрастен човек: на „вие“, без жаргон и без грешната команда „Hey Google“", () => {
  const jargon = /(?<![\p{L}])(prompt|LLM|deepfake|chatbot|промпт|дийпфейк|чатбот|токен|халюцинаци)/iu;
  for (const g of AI_GUIDES) {
    const t = text(g.slug);
    assert.doesNotMatch(t, jargon, `${g.slug}: жаргон „${jargon.exec(t)?.[0]}“`);
    assert.doesNotMatch(t, /hey google|окей google/i, `${g.slug}: на български командата не работи`);
    // Смесени азбуки в една дума (латинско „a“ в българска дума) чупят търсенето и четеца.
    for (const w of t.match(/[\p{L}]+/gu) ?? []) {
      assert.ok(!(/[a-z]/i.test(w) && /[а-я]/i.test(w)), `${g.slug}: смесени азбуки в „${w}“`);
    }
    // Кавичките са български.
    assert.doesNotMatch(t, /"/, `${g.slug}: прави кавички`);
  }
});

test("старите ръководства вече не съветват „Hey Google“ на български", () => {
  // Помощта на Google: на български Gemini не поддържа гласовата команда.
  for (const f of ["seed-c-tech.ts", "seed-detailed-14.ts", "seed-phone-basics.ts", "seed-set-daily.ts"]) {
    const src = readFileSync(join(process.cwd(), "prisma", f), "utf8");
    assert.doesNotMatch(src, /кажете[^"]{0,40}„Hey Google/i, f);
  }
  const fixes = readFileSync(join(process.cwd(), "prisma", "fix-outdated-texts.ts"), "utf8");
  for (const slug of ["t2-kakvo-e-glasov-asistent", "day-napomnyane"]) assert.ok(fixes.includes(`slug: "${slug}"`), `${slug}: няма поправка за заварената база`);
});

test("скриптовете в prisma/ не внасят нищо от src/ — в продукционния образ го няма", () => {
  // Dockerfile копира prisma/ и node_modules, но не src/: такъв внос минава
  // локално и пада на сървъра („Cannot find module“) чак при пускане на сийда.
  const dir = join(process.cwd(), "prisma");
  for (const f of readdirSync(dir).filter((n) => n.endsWith(".ts"))) {
    assert.doesNotMatch(readFileSync(join(dir, f), "utf8"), /from\s+["'](?:@\/|\.\.\/src)/, `prisma/${f} внася от src/`);
  }
});

test("splitPrompts: изважда цитатите, маха „кавичките“ отвън и празните редове", () => {
  const r = splitPrompts("Увод.\n\n**Кажете така:**\n\n> „Обясни ми това писмо.“\n> Какво да отговоря?\n\nКрай.");
  const p = (text: string, answer = "") => ({ text, answer });
  assert.deepEqual(r.groups, [{ label: "Кажете така", prompts: [p("Обясни ми това писмо."), p("Какво да отговоря?")] }]);
  assert.equal(r.body, "Увод.\n\nКрай.");
  assert.deepEqual(splitPrompts("Без цитат."), { body: "Без цитат.", groups: [] });
  // Два адресата в един урок — всеки със своя етикет (не всичко „в аптеката“).
  assert.deepEqual(splitPrompts("**Кажете в аптеката:**\n\n> Имате ли го?\n\n**Кажете на лекаря:**\n\n> Да го пия ли?\n\n> А с храна?").groups, [
    { label: "Кажете в аптеката", prompts: [p("Имате ли го?")] },
    { label: "Кажете на лекаря", prompts: [p("Да го пия ли?"), p("А с храна?")] },
  ]);
  // Вътрешните кавички остават.
  assert.deepEqual(splitPrompts("> Какво значи „ТЕЛК“ в това писмо?").groups, [{ label: "", prompts: [p("Какво значи „ТЕЛК“ в това писмо?")] }]);
  // „>> “ е примерен отговор към изречението над него; без изречение — не се губи в текста.
  assert.deepEqual(splitPrompts("> Кои въпроси да задам?\n>> 1. Какво кръвно е добро?\n>> 2. Кога да меря?\n> Благодаря").groups[0].prompts, [
    p("Кои въпроси да задам?", "1. Какво кръвно е добро?\n2. Кога да меря?"),
    p("Благодаря"),
  ]);
  assert.deepEqual(splitPrompts(">> Отговор без въпрос"), { body: "", groups: [] });
});

test("orderLessons: реда на страницата, без липсващите в базата, новите — накрая", () => {
  const all = AI_LESSON_SLUGS.map((slug) => ({ slug }));
  const groups = orderLessons([...all].reverse());
  assert.deepEqual(groups.flatMap((g) => g.items.map((i) => i.slug)), [...AI_LESSON_SLUGS]);
  // Липсващ (скрит от админа) урок не оставя празна карта; празна група изчезва.
  const some = orderLessons([{ slug: AI_GROUPS[1].slugs[0] }]);
  assert.equal(some.length, 1);
  assert.equal(some[0].items.length, 1);
  // Урок, добавен по-късно от админ панела, също се вижда.
  const extra = orderLessons([...all, { slug: "ai-nov-urok" }]);
  assert.equal(extra.at(-1)?.items.at(-1)?.slug, "ai-nov-urok");
  assert.deepEqual(orderLessons([]), []);
});

test("темата има своя страница, свой раздел в „Как да…“ и се намира с думите на хората", () => {
  assert.equal(topicPageFor(AI_TOPIC)?.href, "/ai");
  assert.ok(topicSectionOf(AI_TOPIC));
  assert.ok(isAiTopic(AI_TOPIC));
  assert.equal(isAiTopic("Еврото"), false);
  assert.match(categorySlug(AI_TOPIC), /^[a-z0-9-]+$/);
  assert.ok(buildTermGroups("ии").flat().includes("изкуствен интелект"));
});

// Търсенето срещу самите уроци + обикновени ръководства, които не бива да губят мястото си.
const OTHER = [
  { slug: "app-zaglushi-chat", question: "Как да заглуша известията от шумен чат/група?", answer: "Заглушете групата във Viber.", tags: "чат, група, viber", category: "Приложения" },
  { slug: "zdr-lichen-lekar", question: "Как да си избера личен лекар (джипи)?", answer: "Попълнете формуляр.", tags: "лекар, джипи", category: "Здраве" },
];
const IDX = {
  faqs: [...AI_GUIDES.map(({ slug, question, answer, tags, category }) => ({ slug, question, answer, tags, category })), ...OTHER],
  services: [], businesses: [], events: [],
} as unknown as Parameters<typeof rankIndex>[0];
const urls = (q: string) => rankIndex(IDX, q).map((r) => r.url.replace("/kak-da/", ""));

test("търсене: както го пишат хората, първо е „Как да започна разговор“", () => {
  for (const q of ["chatgpt", "ChatGPT", "чат джипити", "чатджипити", "чат джи пи ти", "чат гпт", "чат gpt", "джемини", "gemini", "bggpt"]) {
    assert.equal(urls(q)[0], "ai-parvi-razgovor", `„${q}“ → ${urls(q).slice(0, 3).join(", ")}`);
  }
  for (const q of ["ai", "изкуствен интелект", "ии"]) assert.match(urls(q)[0], /^ai-/, q);
});

test("търсене: темата AI не отвлича чужди думи", () => {
  assert.equal(urls("чат")[0], "app-zaglushi-chat");
  assert.equal(urls("групов чат")[0], "app-zaglushi-chat");
  // „джипи“ е личният лекар, а „чат джипити“ — не: двете понятия не се смесват.
  const gp = buildTermGroups("джипи").flat();
  assert.ok(gp.includes("лекар") && !gp.includes("изкуствен интелект") && !gp.includes("gemini"));
  assert.ok(!buildTermGroups("чат джипити").flat().includes("лекар"));
  // Думи, които само започват с „ai“ — без резултат, за да влязат в неуспешните търсения.
  for (const q of ["airbnb", "aircash"]) assert.deepEqual(urls(q), [], q);
});
