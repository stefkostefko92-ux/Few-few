import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { AI_GROUPS, AI_LESSON_SLUGS, AI_TOPIC, isAiTopic, orderLessons, splitPrompts } from "@/lib/ai-guides";
import { AI_GUIDES } from "../../../prisma/seed-ai-data";
import { categorySlug, parseTags, splitLead, topicPageFor, topicSectionOf } from "@/lib/howto";
import { getIllustrations } from "@/lib/howto-illustrations";
import { buildTermGroups } from "@/lib/search";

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
    const { prompts, body, label } = splitPrompts(g.answer);
    assert.ok(label, `${g.slug}: над изречението не пише на кого се казва`);
    assert.ok(prompts.length >= 1, `${g.slug}: няма готово изречение (ред с „> “)`);
    for (const p of prompts) {
      assert.ok(p.length >= 12 && p.length <= 330, `${g.slug}: изречението е ${p.length} знака`);
      assert.doesNotMatch(p, /[*_[\]]/, `${g.slug}: в изречението има разметка — ще се копира с нея`);
    }
    assert.doesNotMatch(body, /^>/m, "изреченията не остават и в текста");
  }
});

test("предупрежденията стоят в самите уроци, не само на началната страница", () => {
  assert.match(text("ai-falshivi-videa-lekari"), /не спирайте/i);
  assert.match(text("ai-falshivi-videa-lekari"), /аптек/i);
  for (const w of ["ЕГН", "парол", "ПИН", "лична карта"]) {
    assert.ok(text("ai-kakvo-ne-se-pishe").includes(w), `„Какво не се пише“: липсва „${w}“`);
  }
  assert.match(text("ai-proveri-otgovora"), /телефон/i);
  assert.match(text("ai-obyasni-pismo"), /ЕГН/);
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
  assert.deepEqual(r.prompts, ["Обясни ми това писмо.", "Какво да отговоря?"]);
  assert.equal(r.body, "Увод.\n\nКрай.");
  assert.equal(r.label, "Кажете така");
  assert.deepEqual(splitPrompts("Без цитат."), { body: "Без цитат.", label: "", prompts: [] });
  // Вътрешните кавички остават.
  assert.deepEqual(splitPrompts("> Какво значи „ТЕЛК“ в това писмо?").prompts, ["Какво значи „ТЕЛК“ в това писмо?"]);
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
  // „чат джипити“, „джемини“, „ии“ водят до същото понятие като „изкуствен интелект“.
  for (const q of ["chatgpt", "чат джипити", "джемини", "изкуствен интелект", "ai"]) {
    const flat = buildTermGroups(q).flat();
    assert.ok(flat.includes("изкуствен интелект"), `„${q}“ не води до темата`);
  }
});
