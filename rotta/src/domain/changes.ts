/**
 * Кои подадени полета се различават от записаните. `undefined` значи „не е подадено“; датите се сравняват по
 * време, списъците — по елементи. Записът на курса пипа само сменените спирки (SPEC инв. 86).
 */
export function changedKeys(
  before: Readonly<Record<string, unknown>>,
  data: Readonly<Record<string, unknown>>,
): string[] {
  return Object.entries(data)
    .filter(([k, v]) => v !== undefined && !same(before[k], v))
    .map(([k]) => k);
}

function same(a: unknown, b: unknown): boolean {
  if (a instanceof Date && b instanceof Date) return a.getTime() === b.getTime();
  if (Array.isArray(a) && Array.isArray(b)) {
    return a.length === b.length && a.every((x, i) => same(x, b[i]));
  }
  return (a ?? null) === (b ?? null);
}
