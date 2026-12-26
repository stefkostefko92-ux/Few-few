// backend/src/__tests__/appAnswers3185.test.js
// 3.18.5 — отговорите на кандидатура не изчезват. Отговорите се пазят по ID на въпроса; до 3.18.5
// всяко „Запази“ на формата пресъздаваше въпросите с нови ID-та и транскриптът, HTML архивът и PDF-ът
// показваха „No answer“. Пълният поток с жив Postgres: integration/formEditKeepsAnswers.integration.test.js.
//
// Критерии (тук — чистите части):
//  А1. answerRows: текущите въпроси с отговора им + отговорите без текущ въпрос (orphans), по реда на
//      подаване; маркерът [erased] и празните стойности не са отговори; неотворими (null) — без срив.
//  А2. buildTranscript: без orphans — същият формат като досега; с orphans — номериран раздел под
//      ORPHAN_HEADING след въпросите.
//  А3. HTML архивът (generateHtmlTranscript) показва orphans под ORPHAN_HEADING, екранирани.
//  А4. PDF експортът и HTML архивът минават през answerRows (не четат answers[q.id] сами).
//  А5. PUT на формата обновява въпросите на място (няма `deleteMany: {}` на въпросите), в транзакция,
//      с ID, ограничено по formId.
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { answerRows, answerText, buildTranscript, ORPHAN_HEADING } from "../lib/appTranscript.js";
import { generateHtmlTranscript } from "../utils/archive.js";

const here = dirname(fileURLToPath(import.meta.url));
const src = (p) => readFileSync(join(here, "..", p), "utf8");
const QS = [{ id: "a", label: "Име" }, { id: "b", label: "Възраст" }];

describe("А1 — answerRows", () => {
  it("текущи въпроси + orphans по реда на подаване", () => {
    const { rows, orphans } = answerRows(QS, { old1: "Иван", a: "Петър", old2: "24" });
    expect(rows).toEqual([{ id: "a", label: "Име", answer: "Петър" }, { id: "b", label: "Възраст", answer: "" }]);
    expect(orphans).toEqual(["Иван", "24"]);
  });

  it("[erased], празно, null и обекти не са отговори", () => {
    expect(answerRows(QS, { "[erased]": true }).orphans).toEqual([]);
    expect(answerRows(QS, { x: "", y: "  ", z: null, w: { o: 1 } }).orphans).toEqual([]);
  });

  it("неотворими отговори (null) и липсващи въпроси — без срив", () => {
    expect(answerRows(QS, null).rows.map((r) => r.answer)).toEqual(["", ""]);
    expect(answerRows(null, { k: "v" })).toEqual({ rows: [], orphans: ["v"] });
  });

  it("answerText: списък → запетаи, число → текст, друго → празно", () => {
    expect(answerText(["A", "B"])).toBe("A, B");
    expect(answerText(24)).toBe("24");
    expect(answerText(true)).toBe("");
    expect(answerText(undefined)).toBe("");
  });
});

describe("А2 — buildTranscript", () => {
  it("без orphans — форматът е същият като преди 3.18.5", () => {
    expect(buildTranscript(QS, { a: "Иван" })).toBe("**Име**\nИван\n\n**Възраст**\n*No answer*");
  });

  it("с orphans — номериран раздел след въпросите", () => {
    const tr = buildTranscript(QS, { a: "Иван", gone1: "24", gone2: "Обичам RP" });
    expect(tr).toBe(`**Име**\nИван\n\n**Възраст**\n*No answer*\n\n**${ORPHAN_HEADING}**\n1. 24\n2. Обичам RP`);
  });

  it("само orphans (въпросите липсват) — само разделът", () => {
    expect(buildTranscript([], { gone: "x" })).toBe(`**${ORPHAN_HEADING}**\n1. x`);
  });
});

describe("А3 — HTML архивът", () => {
  const ticket = (answers) => ({
    id: "t1", createdAt: new Date("2026-12-17T10:00:00Z"), closedAt: null, creator: { username: "u" },
    messages: [], application: { answers, form: { questions: QS } },
  });

  it("orphans под ORPHAN_HEADING, екранирани", () => {
    const html = generateHtmlTranscript(ticket({ a: "Иван", gone: "<b>24</b>" }));
    expect(html).toContain(ORPHAN_HEADING);
    expect(html).toContain("&lt;b&gt;24&lt;/b&gt;");
    expect(html).not.toContain("<b>24</b>");
    expect(html).toContain("Иван");
  });

  it("без orphans — разделът го няма", () => {
    const html = generateHtmlTranscript(ticket({ a: "Иван", b: "24" }));
    expect(html).not.toContain(ORPHAN_HEADING);
  });
});

describe("А4 — PDF и архив през answerRows", () => {
  it.each(["routes/export.js", "utils/archive.js"])("%s", (p) => {
    const s = src(p);
    expect(s).toMatch(/import \{ answerRows, ORPHAN_HEADING \} from "\.\.\/lib\/appTranscript\.js";/);
    expect(s).toMatch(/answerRows\(/);
    expect(s).not.toMatch(/answers\[q\.id\]/);
  });
});

describe("А5 — PUT на формата обновява въпросите на място", () => {
  const s = src("routes/forms.js");
  const put = s.slice(s.indexOf('router.put("/:serverId/:formId"'), s.indexOf("// ─── POST /api/forms/:serverId/:formId/spawn"));

  it("няма пресъздаване на всички въпроси", () => {
    expect(put).not.toMatch(/questions:\s*\{\s*deleteMany:\s*\{\}/);
  });

  it("в транзакция; обновяване и триене — ограничени по formId", () => {
    expect(put).toMatch(/prisma\.\$transaction\(async \(tx\)/);
    expect(put).toMatch(/tx\.formQuestion\.updateMany\(\{ where: \{ id, formId: req\.params\.formId \}/);
    expect(put).toMatch(/tx\.formQuestion\.deleteMany\(\{ where: \{ formId: req\.params\.formId, id: \{ in: removed \} \} \}\)/);
  });

  it("схемата на въпроса приема id", () => {
    expect(s).toMatch(/const questionSchema = z\.object\(\{[\s\S]*?id: z\.string\(\)\.min\(1\)\.max\(64\)\.optional\(\),/);
  });
});
