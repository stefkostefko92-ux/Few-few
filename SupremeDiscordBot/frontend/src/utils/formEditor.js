// frontend/src/utils/formEditor.js
// 3.19.0 (docs/AUDIT_319_SPEC.md, Д15) — правилата на редактора за въпросите: разклонения и проверка на
// отговора. Сървърът е меродавен (backend/src/lib/formQuestions.js, regexSafety.js); тук е само това, което човекът вижда
// преди „Запази“.

let seq = 0;

/** Нов въпрос. `tempId` е името му до първия запис — разклонение може да сочи към него веднага. */
export const newQuestion = () => ({
  tempId: `new-${++seq}`,
  label: "",
  placeholder: "",
  type: "SHORT_TEXT",
  required: true,
  minLength: "",
  maxLength: "",
  branches: {},
  validationRegex: "",
  validationMessage: "",
  _choicesText: "",
});

export const questionRef = (q) => q.id || q.tempId;

const MAX_OPTIONS = 25;
const MAX_OPTION_CHARS = 100;
const lines = (text) => (text || "").split("\n").map((c) => c.trim());

/** Опциите, както ги показва Discord (bot/src/utils/formSession.js, selectChoiceValues). */
export function choiceOptions(text) {
  return [...new Set(lines(text).filter(Boolean).map((c) => c.slice(0, MAX_OPTION_CHARS)))].slice(0, MAX_OPTIONS);
}

/** Discord би показал различно от написаното: излишни, отрязани или слети опции. */
export function choicesOverLimit(text) {
  const list = lines(text).filter(Boolean);
  const cut = list.map((c) => c.slice(0, MAX_OPTION_CHARS));
  return list.length > MAX_OPTIONS || list.some((c) => c.length > MAX_OPTION_CHARS) || new Set(cut).size !== cut.length;
}

/** Въпросите, към които може да води отговор на въпрос `i`: само по-долните (нагоре = кръг). */
export function branchTargets(questions, i) {
  return questions.slice(i + 1).map((q, k) => ({ ref: questionRef(q), number: i + k + 2, label: q.label }));
}

/** Празна цел = „следващият въпрос подред“. */
export function setBranch(q, choice, ref) {
  const { [choice]: _old, ...rest } = q.branches || {};
  return { ...q, branches: ref ? { ...rest, [choice]: ref } : rest };
}

/**
 * Нов текст на опциите. Когато е сменен точно един ред, това е преименуване и опцията пази целта си —
 * иначе всяка поправка на буква би изтрила разклонението. Махнатите опции отпадат чак при запис.
 */
export function renameChoice(q, text) {
  const next = { ...q, _choicesText: text };
  const [before, after] = [lines(q._choicesText), lines(text)];
  const changed = before.length === after.length ? before.flatMap((c, i) => (c === after[i] ? [] : [i])) : [];
  if (changed.length !== 1) return next;
  const [from, to] = [before[changed[0]], after[changed[0]]].map((c) => c.slice(0, MAX_OPTION_CHARS));
  const target = q.branches?.[from];
  // Същият текст стои и на друг ред → целта е негова, не на сменения.
  if (!target || after.includes(from) || q.branches[to]) return next;
  return setBranch(setBranch(next, from, ""), to, target);
}

/** Маха въпрос `i` и разклоненията, които водят към него. */
export function dropQuestion(questions, i) {
  const gone = questionRef(questions[i]);
  return questions.filter((_, k) => k !== i).map((q) => ({
    ...q,
    branches: Object.fromEntries(Object.entries(q.branches || {}).filter(([, ref]) => ref !== gone)),
  }));
}

/** Въпросите за заявката: числата — числа, празното — изключено, нищо за вид, при който не важи. */
export function questionPayload(questions) {
  return questions.map(({ _choicesText, choices: _saved, ...q }, i) => {
    const single = q.type === "SELECT";
    const written = !single && q.type !== "MULTI_SELECT";
    const options = new Set(single ? choiceOptions(_choicesText) : []);
    const below = new Set(questions.slice(i + 1).map(questionRef));
    const validationRegex = (written && q.validationRegex) || null;
    return {
      ...q,
      minLength: q.minLength ? Number(q.minLength) : undefined,
      maxLength: q.maxLength ? Number(q.maxLength) : undefined,
      choices: written ? [] : lines(_choicesText).filter(Boolean),
      branches: Object.fromEntries(Object.entries(q.branches || {}).filter(([c, ref]) => options.has(c) && below.has(ref))),
      validationRegex,
      validationMessage: (validationRegex && q.validationMessage) || null,
    };
  });
}

/** Код на грешка от записа → преведен текст. */
export const QUESTION_ERROR_KEYS = {
  INVALID_BRANCH: "forms.branch.invalid",
  INVALID_LENGTH: "forms.lengthInvalid",
  INVALID_REGEX: "forms.check.invalid",
  UNSAFE_REGEX: "forms.check.unsafe",
};

/** Грешка при запис, която е за конкретен въпрос. @returns {{ index: number, code: string } | null} */
export function saveErrorOf(err) {
  const { code, question } = err?.response?.data || {};
  return Object.hasOwn(QUESTION_ERROR_KEYS, code || "") && Number.isInteger(question) ? { index: question, code } : null;
}
