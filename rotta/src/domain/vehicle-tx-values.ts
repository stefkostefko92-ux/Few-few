import { csvDecimal } from './csv-import.js';

/** Стойностите от файла на издателя (SPEC инв. 103): часът и литрите по десетичния знак на файла. */

/** „14:32“, „14.32“, „14:32:05“ → секундите от полунощ; невалидно → null. */
export function secondsOf(v: string): number | null {
  const m = /^(\d{1,2})[:.](\d{2})(?:[:.](\d{2}))?$/.exec(v);
  if (!m) return null;
  const [h, mi, s] = [Number(m[1]), Number(m[2]), Number(m[3] ?? 0)];
  return h < 24 && mi < 60 && s < 60 ? h * 3600 + mi * 60 + s : null;
}

const AMOUNT_FIELDS = ['litri', 'netto', 'lordo', 'iva'] as const;
export type DecimalStyle = 'comma' | 'dot' | 'unknown';

/**
 * Десетичният знак на файла по числата в него: „67,50“ — запетая; „67.50“ или „45.1234“ — точка (точката не може
 * да е хилядна). И двете или нито едно — неясно: тогава „1.250“ литра е грешка, не тихо 1,25 или 1250 l.
 */
export function decimalStyle(
  data: readonly (readonly string[])[],
  index: ReadonlyMap<string, number>,
): DecimalStyle {
  let comma = false;
  let dot = false;
  for (const cells of data) {
    for (const f of AMOUNT_FIELDS) {
      const at = index.get(f);
      const v = at === undefined ? '' : (cells[at] ?? '').replace(/[\s€]/g, '');
      if (/,\d+$/.test(v)) comma = true;
      else if (/\.(\d{1,2}|\d{4,})$/.test(v)) dot = true;
    }
  }
  return comma === dot ? 'unknown' : comma ? 'comma' : 'dot';
}

/** Литрите в милилитри; „1.250“ се чете по десетичния знак на файла. */
export function litresOf(v: string, style: DecimalStyle): number | null {
  if (/^\d{1,3}(\.\d{3})+$/.test(v)) {
    if (style === 'comma') return csvDecimal(v.replace(/\./g, ''), 3);
    if (style !== 'dot') return null;
  }
  return csvDecimal(v, 3);
}
