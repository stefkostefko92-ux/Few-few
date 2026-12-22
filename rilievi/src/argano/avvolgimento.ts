/**
 * Ъгълът на обхват на фрикционната шайба при машина горе с отклоняваща шайба (rinvio) — по Excel-а на
 * клиента „Calcolo avvolgimento frizione MA“, лист „Macchina in alto“ (собственикът, 19 декември 2026 —
 * „Остави arcotangente и замени 3.14 с π“). Входът е в mm, както в RT: A — вертикалното разстояние между
 * центровете на двете шайби (при интерфейсна рамка: от центъра на rinvio до опорната равнина на рамката плюс
 * от центъра на шайбата до основата на рамката ѝ), калатата на въжетата (разстоянието между падащите въжета
 * на кабината и на противотежестта), D1 — фрикционната шайба, D2 — rinvio. B = калата − r1 − r2 е
 * хоризонталното разстояние между центровете; α = π − atan(B/A) + atan((r1 − r2)/L), L = √(A² + B²) — като
 * в Excel-а, с π вместо 3,14. Формулата е само на сървъра (клиентът: „la formula non la renderei visibile“):
 * браузърът получава резултата. Без база.
 */

export interface QuoteAvvolgimento {
  a: number;
  calata: number;
  d1: number;
  d2: number;
}

export interface RisultatoAvvolgimento {
  b: number;
  r1: number;
  r2: number;
  radianti: number;
  gradi: number;
}

/** Шайбите — поне 40 пъти диаметъра на въжето (както D/d в листа „Funi“). */
export const MINIMO_D_SU_D = 40;

/** Резултатът; null — когато A не е положително или двете шайби нямат обща допирателна. */
export function calcolaAvvolgimento(q: QuoteAvvolgimento): RisultatoAvvolgimento | null {
  const r1 = q.d1 / 2;
  const r2 = q.d2 / 2;
  const b = q.calata - r1 - r2;
  const l = Math.hypot(q.a, b);
  if (!(q.a > 0) || Math.abs(r1 - r2) >= l) return null;
  const radianti = Math.PI - Math.atan(b / q.a) + Math.atan((r1 - r2) / l);
  return { b, r1, r2, radianti, gradi: (radianti * 180) / Math.PI };
}

/** Ъгълът в градуси с два знака — този, който влиза в проверката на сцеплението и в листа. */
export function angoloDaQuote(q: QuoteAvvolgimento): number | null {
  const r = calcolaAvvolgimento(q);
  return r ? Math.round(r.gradi * 100) / 100 : null;
}

export interface AvvisoPuleggia {
  puleggia: 'trazione' | 'rinvio';
  diametro: number;
  minimo: number;
}

/** Коя шайба е под 40 × d; без въже или без шайба — нищо за нея. */
export function avvisiPulegge(p: {
  d1: number | null;
  d2: number | null;
  d: number | null;
}): AvvisoPuleggia[] {
  if (p.d === null) return [];
  const minimo = MINIMO_D_SU_D * p.d;
  const avvisi: AvvisoPuleggia[] = [];
  if (p.d1 !== null && p.d1 < minimo) avvisi.push({ puleggia: 'trazione', diametro: p.d1, minimo });
  if (p.d2 !== null && p.d2 < minimo) avvisi.push({ puleggia: 'rinvio', diametro: p.d2, minimo });
  return avvisi;
}
