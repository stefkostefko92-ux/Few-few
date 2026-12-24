/** Без главни букви и ударения: „Città“ и „CITTA“ са едно и също при търсене. */
export function fold(text: string): string {
  return text
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLocaleLowerCase();
}

/**
 * Търсенето в списъците на офиса: всяка дума от заявката трябва да е някъде в полетата, в произволен ред.
 * Празна заявка пропуска всичко. Филтрира само заредените редове — сървърът не вижда заявката.
 */
export function matches(query: string, ...fields: (string | null | undefined)[]): boolean {
  const words = fold(query).split(/\s+/).filter(Boolean);
  if (words.length === 0) return true;
  const haystack = fold(fields.filter((f): f is string => Boolean(f)).join(' '));
  return words.every((w) => haystack.includes(w));
}
