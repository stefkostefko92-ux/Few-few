// backend/src/lib/formQuestions.js
// Правилата за въпросите на форма при запис (3.19.0, docs/AUDIT_319_SPEC.md, Д2 и Д15): кое премиум поле
// е наистина променено и накъде сочат разклоненията. Шаблонът за проверка — lib/regexSafety.js.

/** „Изключено“: null, "", false, 0, празен списък, празен обект. Таблото праща точно такива стойности. */
function isOff(v) {
  if (v === null || v === undefined || v === "" || v === false || v === 0) return true;
  if (Array.isArray(v)) return v.length === 0;
  return typeof v === "object" && Object.keys(v).length === 0;
}

/** Нищо ново спрямо записаното: същата стойност или част от същия списък/карта (редът не е промяна). */
function addsNothing(v, current) {
  if (Array.isArray(v)) return Array.isArray(current) && v.every((x) => current.includes(x));
  if (v && typeof v === "object") return !!current && typeof current === "object" && Object.keys(v).every((k) => Object.hasOwn(current, k) && current[k] === v[k]);
  return v === current;
}

/**
 * Премиум полетата, които записът ВКЛЮЧВА или СМЕНЯ спрямо записаното. Само те искат план: сървър, свален
 * от Premium, записва формата си със старите стойности (ботът ги чисти при четене — `sanitizeFormForTier`),
 * а изключването, вкл. частичното (махната роля или разклонение), е позволено винаги.
 * @param {object|null} current записаният ред (null = нов)
 * @param {object} next каквото идва от заявката
 * @param {Record<string,string>} fieldMap поле → ключ на функцията
 */
export function changedPremiumFields(current, next, fieldMap) {
  const out = {};
  for (const field of Object.keys(fieldMap)) {
    const v = next?.[field];
    if (isOff(v) || addsNothing(v, current?.[field])) continue;
    out[field] = v;
  }
  return out;
}

/**
 * Разклоненията: „стойност → въпрос“. Целта в заявката е ID или временният `tempId` на въпрос от СЪЩАТА
 * заявка (нов въпрос още няма ID). Връща се позицията на целта; ID-то се слага след записа на въпросите.
 *
 * - Цел нагоре или самият въпрос → грешка: ботът би въртял човека в кръг.
 * - Цел, която я няма в заявката (изтрит въпрос, чужда форма), и махната опция → разклонението отпада.
 *   Ботът и без това минава към следващия подред, значи за попълващия нищо не се променя.
 * @returns {{ ok: true, targets: Record<string, number>[] } | { ok: false, index: number }}
 */
export function resolveBranches(questions) {
  const at = new Map();
  questions.forEach((q, i) => {
    for (const ref of [q.id, q.tempId]) if (ref && !at.has(ref)) at.set(ref, i);
  });
  const targets = [];
  for (const [i, q] of questions.entries()) {
    const mine = {};
    // Опцията в Discord е до 100 знака — отговорът идва отрязан (bot/src/utils/formSession.js, selectChoiceValues).
    const options = q.type === "SELECT" ? new Set((q.choices || []).map((c) => String(c).slice(0, 100))) : null;
    for (const [value, ref] of Object.entries(q.branches || {})) {
      const key = value.slice(0, 100);
      const to = at.get(ref);
      if (to === undefined || (options && !options.has(key))) continue;
      if (to <= i) return { ok: false, index: i };
      mine[key] = to;
    }
    targets.push(mine);
  }
  return { ok: true, targets };
}

const ANSWER_MAX = 4000; // таванът на Discord за текстово поле и за съобщение

/** Границите за дължина, ако са сменени и никой не може да ги изпълни (или Discord ги отказва). */
export function lengthProblem(q, current = null) {
  const min = q.minLength ?? null, max = q.maxLength ?? null;
  if (current && min === (current.minLength ?? null) && max === (current.maxLength ?? null)) return null;
  const outside = (n, from) => n !== null && (n < from || n > ANSWER_MAX);
  return outside(min, 0) || outside(max, 1) || (min ?? 0) > (max ?? ANSWER_MAX) ? "INVALID_LENGTH" : null;
}
