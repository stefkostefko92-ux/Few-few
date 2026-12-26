// frontend/src/utils/answerRows.js
// 3.18.5 — отговорите на кандидатура за показване. Огледало на backend/src/lib/appTranscript.js
// (answerRows/answerText): отговорите се пазят по ID на въпроса, а до 3.18.5 всяко „Запази“ на формата
// сменяше ID-тата. Отговорите без текущ въпрос не се скриват — връщат се в `orphans`, по реда на
// ключовете в записа (при запечатаните — редът на подаване), без да се гадае към кой въпрос са били.

/** Маркерът на изтрити по DSR отговори (backend/src/lib/dsr.js) — не е отговор. */
const ERASED_KEY = "[erased]";

/** Стойност на отговор → текст. Низ/число — както е; списък (MULTI_SELECT) — със запетаи; друго — празно. */
export function answerText(v) {
  if (typeof v === "string") return v;
  if (typeof v === "number" && Number.isFinite(v)) return String(v);
  if (Array.isArray(v)) return v.filter((x) => typeof x === "string" || typeof x === "number").join(", ");
  return "";
}

/**
 * `snapshot` е `Application.questionSnapshot` (3.19.0): въпросите, както са били при подаването. Без нея
 * смяна на текста на въпрос слага старите отговори под новия въпрос.
 * @returns {{ rows: { id: string, label: string, answer: string }[], orphans: string[] }}
 */
export function answerRows(questions, answers, snapshot) {
  const a = answers && typeof answers === "object" && !Array.isArray(answers) ? answers : {};
  const snap = (Array.isArray(snapshot) ? snapshot : [])
    .filter((q) => q && typeof q.id === "string" && typeof q.label === "string");
  const qs = snap.length ? snap : Array.isArray(questions) ? questions : [];
  const ids = new Set(qs.map((q) => q.id));
  const rows = qs.map((q) => ({
    id: q.id,
    label: q.label,
    answer: Object.prototype.hasOwnProperty.call(a, q.id) ? answerText(a[q.id]) : "",
  }));
  const orphans = Object.keys(a)
    .filter((k) => k !== ERASED_KEY && !ids.has(k))
    .map((k) => answerText(a[k]))
    .filter((t) => t.trim() !== "");
  return { rows, orphans };
}
