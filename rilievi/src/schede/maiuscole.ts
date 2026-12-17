import { nameOf } from '../ordini/valori.js';
import { fieldsOf } from '../ordini/moduli.js';
import { SLOTS } from '../ordini/registry.js';
import { FIELDS } from './fields.js';
import { MISURA_COLUMNS, misuraOf } from './misure.js';

/**
 * „Solo lettere maiuscole“ (собственикът, 16 декември 2026 — „дай възможност при създаване на scheda най-отгоре с
 * чекбокс да може да се избере да се пише само с главни букви“): отметка най-горе във формата на картата, пази се с
 * картата (`Scheda.maiuscole`). Отметната — сървърът вдига всеки текст на картата (текстовите полета и бележките,
 * текстовите колони на мерките по спирки) и на модулите за поръчка в нея, и без JavaScript; браузърът
 * (`public/js/maiuscole.js`) само показва същото, докато се пише. Избор, „Sì/No“, число, дата и имейл — никога:
 * стойностите им са ключове, не текст.
 */
export const MAIUSCOLE_KEY = 'maiuscole';

/** Отметката: точно „1“ (подправен списък — не). */
export const vuoleMaiuscole = (raw: Record<string, unknown>): boolean => raw[MAIUSCOLE_KEY] === '1';

const maiuscolo = (value: string): string => value.toLocaleUpperCase('it-IT');

/** Имейлът в модула („email“ в данните на клиента на MoviLift) остава както е написан. */
const EMAIL = /mail/i;

/** Имената на текстовите полета: на картата и на всеки модул (`<префикс>-<ключ>`). */
const TESTI: ReadonlySet<string> = new Set([
  ...FIELDS.filter((f) => f.kind === 'text' || f.kind === 'textarea').map((f) => f.key),
  ...SLOTS.flatMap((slot) =>
    fieldsOf(slot.modulo)
      .filter((f) => (f.kind === 'text' || f.kind === 'textarea') && !EMAIL.test(f.key))
      .map((f) => nameOf(slot.prefix, f.key)),
  ),
]);

const MISURE_TESTO: ReadonlySet<string> = new Set(
  MISURA_COLUMNS.filter((c) => c.kind === 'text').map((c) => c.key),
);

const testuale = (name: string): boolean => {
  if (TESTI.has(name)) return true;
  const misura = misuraOf(name);
  return misura !== null && MISURE_TESTO.has(misura.column.key);
};

/** Пратеното от формата с текстовете в главни букви — само при отметката; иначе същият обект. */
export function inMaiuscolo(body: Record<string, unknown>): Record<string, unknown> {
  if (!vuoleMaiuscole(body)) return body;
  return Object.fromEntries(
    Object.entries(body).map(([name, value]) => [
      name,
      typeof value === 'string' && testuale(name) ? maiuscolo(value) : value,
    ]),
  );
}
