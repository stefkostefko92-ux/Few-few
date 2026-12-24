// Изход от команда към ФУ, когато отговор няма. Вторият преглед на Касаджията (#553, F2):
// таймаут или прекъсната връзка СЛЕД изпратена команда не е отказ — бонът може да е издаден.
// Окончателен отказ е само грешка ПРЕДИ изпращането (няма връзка, няма такъв хост).

const NOTHING_SENT = new Set(["ECONNREFUSED", "ENOTFOUND", "EHOSTUNREACH", "ENETUNREACH", "EAI_AGAIN", "EADDRNOTAVAIL"]);

/** true = командата със сигурност не е стигнала до моста/ФУ (връзката изобщо не се е отворила). */
export function sentNothing(e: unknown): boolean {
  const code = (x: unknown) => (x && typeof x === "object" && "code" in x ? String((x as { code: unknown }).code) : "");
  const cause = e && typeof e === "object" && "cause" in e ? (e as { cause: unknown }).cause : undefined;
  return NOTHING_SENT.has(code(e)) || NOTHING_SENT.has(code(cause));
}
