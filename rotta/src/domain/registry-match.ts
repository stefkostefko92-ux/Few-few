import { noSpaces, type RegistryKind } from './registry-fields.js';

/** Кога два записа на регистъра са един и същ (SPEC инв. 82) — във файла и спрямо вече записаните. */
export interface Identity {
  name: string;
  vat: string | null;
  cf: string | null;
}

const fold = (s: string) => s.trim().replace(/\s+/g, ' ').toLowerCase();
const plateKey = (p: string) => p.toUpperCase().replace(/[\s-]/g, '');
const vatKey = (v: string) => {
  const x = v.replace(/[\s.]/g, '').toUpperCase();
  return x.startsWith('IT') ? x.slice(2) : x;
};

export function identityOf(kind: RegistryKind, row: Readonly<Record<string, unknown>>): Identity {
  const s = (k: string): string | null => {
    const v = row[k];
    return typeof v === 'string' && v.trim() ? v : null;
  };
  switch (kind) {
    case 'drivers':
      return {
        name: `${fold(s('firstName') ?? '')}|${fold(s('lastName') ?? '')}`,
        vat: null,
        cf: null,
      };
    case 'vehicles':
    case 'trailers':
      return { name: plateKey(s('plate') ?? ''), vat: null, cf: null };
    case 'customers': {
      const vat = s('vatNumber');
      const cf = s('taxCode');
      return {
        name: fold(s('name') ?? ''),
        vat: vat ? vatKey(vat) : null,
        cf: cf ? noSpaces(cf).toUpperCase() : null,
      };
    }
  }
}

export interface Matcher {
  has(r: { identity: Identity }): boolean;
  add(r: { identity: Identity }): void;
}

/** Codice fiscale от 11 цифри е на фирма и е същият като ДДС номера ѝ (16 знака — на физическо лице). */
const companyNumber = (x: string | null): x is string => x !== null && /^\d{11}$/.test(x);

/**
 * Същият ДДС номер или същият codice fiscale — същият запис; codice fiscale от 11 цифри се сравнява и с ДДС
 * номерата, и обратно. Иначе същото име, ако идентификаторите не се разминават. За шофьорите и номерата има само
 * име.
 */
export function createMatcher(
  kind: RegistryKind,
  existing: readonly Readonly<Record<string, unknown>>[],
): Matcher {
  const vats = new Set<string>();
  const cfs = new Set<string>();
  const names = new Map<string, Identity[]>();
  const numbers = new Set<string>();
  const add = (id: Identity) => {
    if (id.vat) vats.add(id.vat);
    if (id.cf) cfs.add(id.cf);
    for (const n of [id.vat, id.cf]) if (companyNumber(n)) numbers.add(n);
    names.set(id.name, [...(names.get(id.name) ?? []), id]);
  };
  for (const row of existing) add(identityOf(kind, row));
  return {
    has: ({ identity: id }) =>
      (id.vat !== null && vats.has(id.vat)) ||
      (id.cf !== null && cfs.has(id.cf)) ||
      [id.vat, id.cf].some((n) => companyNumber(n) && numbers.has(n)) ||
      (names.get(id.name) ?? []).some(
        (o) => !(id.vat && o.vat && id.vat !== o.vat) && !(id.cf && o.cf && id.cf !== o.cf),
      ),
    add: ({ identity }) => add(identity),
  };
}
