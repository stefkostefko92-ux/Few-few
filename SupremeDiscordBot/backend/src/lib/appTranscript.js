// backend/src/lib/appTranscript.js
// Markdown транскрипт на application отговори — ползва се и от dashboard
// маршрутите (applications.js), и от bot маршрутите (bot.js), за да е
// каналът Discord ↔ dashboard в пълен паритет.
//
// К2.4: генераторът е „чист“ — получава вече отворени отговори (обект), не шифротекст, и сам не отваря.
// Неотворими отговори (null при грешен ключ) → „*No answer*“, не срив.
//
// 3.18.5 — отговорите се пазят по ID на въпроса. До 3.18.5 всяко „Запази“ на формата пресъздаваше
// въпросите с нови ID-та, затова по-рано подадени кандидатури имат отговори по ID-та, които вече ги
// няма. Те НЕ се скриват: показват се в отделен раздел (ORPHAN_HEADING), по реда на ключовете в записа
// (при запечатаните — редът на подаване; старите незапечатани jsonb редове не пазят реда) — без да се
// гадае към кой въпрос са били (текстът на стария въпрос не може да се възстанови).

/** Заглавието на раздела с отговори без текущ въпрос (същото в транскрипта, архива и PDF-а). */
export const ORPHAN_HEADING = "Answers to questions that were changed or removed";

/** Маркерът на изтрити по DSR отговори (`lib/dsr.js`) — не е отговор. */
const ERASED_KEY = "[erased]";

/** Стойност на отговор → текст. Низ/число — както е; списък (MULTI_SELECT) — със запетаи; друго — празно. */
export function answerText(v) {
  if (typeof v === "string") return v;
  if (typeof v === "number" && Number.isFinite(v)) return String(v);
  if (Array.isArray(v)) return v.filter((x) => typeof x === "string" || typeof x === "number").join(", ");
  return "";
}

/**
 * v70 (3.19.0) — снимката, която кандидатурата пази при подаване: само ID и текст, в реда на въпросите.
 * Празна форма → undefined (колоната остава null и показването е по текущите въпроси).
 */
export function snapshotQuestions(questions) {
  const list = (Array.isArray(questions) ? questions : []).map((q) => ({ id: q.id, label: q.label }));
  return list.length ? list : undefined;
}

/** Въпросите, по които се показва кандидатурата: снимката при подаване, а без нея — текущите. */
function questionsOf(questions, snapshot) {
  const snap = (Array.isArray(snapshot) ? snapshot : [])
    .filter((q) => q && typeof q.id === "string" && typeof q.label === "string");
  if (snap.length) return snap;
  return Array.isArray(questions) ? questions : [];
}

/**
 * Редовете за показване: въпросите с отговора им + отговорите без въпрос.
 * `snapshot` е `Application.questionSnapshot`. Подавай го винаги — без него смяна на текста на въпрос
 * слага старите отговори под новия въпрос (3.19.0, Д5).
 * @returns {{ rows: { id: string, label: string, answer: string }[], orphans: string[] }}
 */
export function answerRows(questions, answers, snapshot) {
  const a = answers && typeof answers === "object" && !Array.isArray(answers) ? answers : {};
  const qs = questionsOf(questions, snapshot);
  const ids = new Set(qs.map((q) => q.id));
  const rows = qs.map((q) => ({
    id: q.id,
    label: q.label,
    answer: Object.hasOwn(a, q.id) ? answerText(a[q.id]) : "",
  }));
  const orphans = Object.keys(a)
    .filter((k) => k !== ERASED_KEY && !ids.has(k))
    .map((k) => answerText(a[k]))
    .filter((t) => t.trim() !== "");
  return { rows, orphans };
}

export function buildTranscript(questions, answers, snapshot) {
  const { rows, orphans } = answerRows(questions, answers, snapshot);
  const main = rows.map((r) => `**${r.label}**\n${r.answer || "*No answer*"}`).join("\n\n");
  if (!orphans.length) return main;
  const extra = `**${ORPHAN_HEADING}**\n${orphans.map((t, i) => `${i + 1}. ${t}`).join("\n")}`;
  return main ? `${main}\n\n${extra}` : extra;
}
