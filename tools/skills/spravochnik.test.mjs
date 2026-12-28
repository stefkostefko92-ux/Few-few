// spravochnik.test.mjs — трите справочника от affaan-m/ECC: само текст, с произход, указател и предупреждения.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, existsSync, statSync } from "node:fs";
import { join, dirname, relative } from "node:path";
import { fileURLToPath } from "node:url";

const SKILLS = join(dirname(fileURLToPath(import.meta.url)), "..", "..", ".claude", "skills");
const THEMES = ["kod", "inzhenerstvo", "biznes"].map((t) => `spravochnik-${t}`);
const PROVENANCE = "> Адаптирано от affaan-m/ECC@88e768f59660 (`";
const WARNING = "> ⚠ ";
// Същите модели като в адаптацията: нещо, което нашите правила забраняват да се изпълнява.
const RISKY = [
  /\b(?:curl|wget|irm|iwr)\b[^|\n]*\|\s*(?:sudo\s+)?(?:(?:ba|z)?sh|iex|python3?)\b/i,
  /\bnpx\s+(?:-y|--yes)\b|\bnpx\s+[@\w/.-]+@latest\b/i,
  /dangerously[-_]skip|bypassPermissions|--yolo\b|--no-verify|push\s+(?:-f\b|--force(?!-with))/i,
  /\brm\b[^\n]*\bpackage-lock\.json\b/i,
];
const HIDDEN = /[\u200B\u200E\u200F\u202A-\u202E\u2060-\u2064\uFEFF]|[\u{E0000}-\u{E007F}]/u;
const EXCLUDED = ["configure-ecc", "connections-optimizer", "lead-intelligence", "messages-ops", "osint-investigation",
  "agent-payment-x402", "roundhouse-x402", "videodb", "social-publisher", "unified-memory", "cmd-auto-update",
  // от прегледите: изпълнение без питане, push без човек, лични данни в git, непотвърден лиценз
  "visa-doc-translate", "cmd-santa-loop", "agent-chief-of-staff", "remotion-video-creation", "cmd-orch-add-feature", "cmd-orch-review"];
// Осемте умения под Apache-2.0 (автор evos) — авторството пътува с копието.
const APACHE = ["carrier-relationship-management", "customs-trade-compliance", "energy-procurement", "inventory-demand-planning",
  "logistics-exception-management", "production-scheduling", "quality-nonconformance", "returns-reverse-logistics"];
const THIRD_PARTY = {
  "angular-developer": /Google LLC/, "react-performance": /Vercel/, "postgres-patterns": /Supabase/,
  "agent-database-reviewer": /Supabase/, "cmd-prp-plan": /Rasmus Widing/, "frontend-slides": /Zara Zhang/,
  "context-and-decisions": /Matt Pocock/,
};
// Прегледът посочи тези справки: пишат куки, MCP или настройки, пращат навън или теглят чужд код.
const MUST_WARN = ["spravochnik-inzhenerstvo/references/shortform-guide.md", "spravochnik-inzhenerstvo/references/delivery-gate/guide.md",
  "spravochnik-inzhenerstvo/references/continuous-learning-v2/guide.md", "spravochnik-inzhenerstvo/references/config-health/guide.md",
  "spravochnik-inzhenerstvo/references/repo-scan/guide.md", "spravochnik-inzhenerstvo/references/agent-e2e-runner.md",
  "spravochnik-kod/references/jira-integration/guide.md", "spravochnik-kod/references/ui-to-vue/guide.md",
  "spravochnik-kod/references/opensource-pipeline/guide.md", "spravochnik-kod/references/cmd-pm2.md",
  "spravochnik-biznes/references/x-api/guide.md", "spravochnik-biznes/references/recsys-pipeline-architect/guide.md",
  "spravochnik-biznes/references/taste-application/guide.md"];

const walk = (d) => readdirSync(d).flatMap((e) => {
  const p = join(d, e);
  return statSync(p).isDirectory() ? walk(p) : [p];
});
const read = (p) => readFileSync(p, "utf8");
const refs = (t) => join(SKILLS, t, "references");
const entries = (t) => readdirSync(refs(t)).filter((e) => e !== "INDEX.md").map((e) => e.replace(/\.md$/, "")).sort();
const notes = () => THEMES.flatMap((t) => walk(refs(t))).filter((p) => p.endsWith(".md") && !p.endsWith("INDEX.md"));
/** Текстът извън кодовите блокове. */
const prose = (s) => s.replace(/^([ \t]*)(`{3,}|~{3,})[^\n]*\n[\s\S]*?^[ \t]*\2[`~]*[ \t]*$/gm, "").replace(/`[^`\n]*`/g, "");
const listed = (name, text) => new RegExp(`(?<![\\w-])${name}(?![\\w-])`).test(text);

test("всеки справочник има SKILL.md, лиценз, произход и указател", () => {
  for (const t of THEMES) {
    for (const f of ["SKILL.md", "LICENSE", "NOTICE", "references/INDEX.md"]) assert.ok(existsSync(join(SKILLS, t, f)), `${t}/${f}`);
    assert.match(read(join(SKILLS, t, "LICENSE")), /MIT License/);
    assert.match(read(join(SKILLS, t, "SKILL.md")), /Наши предпазители/);
  }
});

test("всяка справка е изброена и в SKILL.md, и в указателя", () => {
  for (const t of THEMES) {
    const body = read(join(SKILLS, t, "SKILL.md"));
    const index = read(join(refs(t), "INDEX.md"));
    assert.ok(entries(t).length > 10, `${t} е празен`);
    assert.deepEqual(entries(t).filter((n) => !listed(n, body) || !listed(n, index)), [], t);
  }
});

test("само текст: нито един изпълним или чужд конфигурационен файл", () => {
  const bad = THEMES.flatMap((t) => walk(join(SKILLS, t)))
    .filter((p) => !p.endsWith(".md") && !/\/(?:LICENSE|NOTICE|LICENSE-APACHE)$/.test(p));
  assert.deepEqual(bad.map((p) => relative(SKILLS, p)), []);
});

test("всяка справка казва откъде е", () => {
  const bad = notes().filter((p) => !read(p).startsWith(PROVENANCE));
  assert.deepEqual(bad.map((p) => relative(SKILLS, p)), []);
});

test("без скрити знаци и без HTML коментари извън код", () => {
  const bad = notes().filter((p) => HIDDEN.test(read(p)) || prose(read(p)).includes("<!--"));
  assert.deepEqual(bad.map((p) => relative(SKILLS, p)), []);
});

test("справка с команда, забранена от нашите правила, носи предупреждение най-отгоре", () => {
  const bad = notes().filter((p) => RISKY.some((re) => re.test(read(p))) && !read(p).split("\n").slice(0, 6).some((l) => l.startsWith(WARNING)));
  assert.deepEqual(bad.map((p) => relative(SKILLS, p)), []);
});

test("изключеното не е внесено", () => {
  const all = THEMES.flatMap(entries);
  assert.deepEqual(EXCLUDED.filter((n) => all.includes(n)), []);
});

test("относителните връзки извън кода водят до съществуващ файл", () => {
  const broken = [];
  for (const p of notes()) {
    for (const m of prose(read(p)).matchAll(/\]\(\s*<?([^)\s>#]+)(?:#[^)\s>]*)?>?(?:\s+"[^"]*")?\s*\)/g)) {
      if (/^[a-z][a-z0-9+.-]*:/i.test(m[1])) continue;
      if (!existsSync(join(dirname(p), m[1]))) broken.push(`${relative(SKILLS, p)} → ${m[1]}`);
    }
  }
  assert.deepEqual(broken, []);
});

const find = (name) => notes().filter((p) => new RegExp(`/references/${name}(?:/guide)?\\.md$`).test(p));

test("Apache-2.0: справката казва лиценза и автора", () => {
  for (const name of APACHE) {
    const [p] = find(name);
    assert.ok(p, name);
    assert.match(read(p).split("\n")[0], /Apache-2\.0 · автор: evos/, name);
  }
});

test("вградените чужди първоизточници са назовани в справката и в NOTICE", () => {
  for (const [name, who] of Object.entries(THIRD_PARTY)) {
    const [p] = find(name);
    assert.ok(p, name);
    assert.match(read(p).split("\n").slice(0, 6).join("\n"), who, name);
    assert.match(read(join(SKILLS, relative(SKILLS, p).split("/")[0], "NOTICE")), who, `${name} в NOTICE`);
  }
});

test("рисковите справки от прегледа носят предупреждение", () => {
  const bad = MUST_WARN.filter((f) => !read(join(SKILLS, f)).split("\n").slice(0, 8).some((l) => l.startsWith(WARNING)));
  assert.deepEqual(bad, []);
});

test("никъде Haiku като избран модел и никакво одобрение с мълчание", () => {
  assert.deepEqual(notes().filter((p) => /--(?:gen-)?model[ =]haiku\b/i.test(read(p))).map((p) => relative(SKILLS, p)), []);
  assert.doesNotMatch(read(find("operator-approval-loop")[0]), /auto-approv|auto-?ttl/i);
  assert.doesNotMatch(read(find("content-engine")[0]), /Affaan \/ ECC/);
});

const head = (p) => read(p).split("\n").slice(0, 8).filter((l) => l.startsWith(WARNING)).join("\n");

test("справка, която предлага Haiku, казва в предупреждение, че не го ползваме", () => {
  const bad = notes().filter((p) => /haiku/i.test(read(p)) && !/Haiku/.test(head(p)));
  assert.deepEqual(bad.map((p) => relative(SKILLS, p)), []);
});

test("остарелите модели и цени са отбелязани", () => {
  assert.match(head(find("data-scraper-agent")[0]), /дати за спиране/);
  assert.match(head(find("cost-aware-llm-pipeline")[0]), /prices\.json/);
});

test("трите SKILL.md искат човек за изходящи и платени действия и пазят от чужди роли", () => {
  for (const t of THEMES) {
    const body = read(join(SKILLS, t, "SKILL.md"));
    for (const rule of [/Push, публикуване, пращане, плащане/, /Куки, MCP/, /You are/, /никога Haiku/i, /без `Skill`/]) assert.match(body, rule, t);
    assert.doesNotMatch(body, /проверено и адаптирано/, t);
  }
});
