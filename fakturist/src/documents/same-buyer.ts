import type { PartyInput } from '../einvoice/index.js';

/**
 * Един и същ получател ли са двете страни — за приспадане на аванс и за известие. ЕИК и български ДДС номер
 * са един идентификатор (клонът с 13 цифри е същата фирма); чуждият ДДС номер е с държавата си. Без
 * идентификатор и при двете (физическо лице) — по наименование и държава.
 */
type Buyer = Pick<PartyInput, 'name' | 'legalId' | 'vatId' | 'address'>;

const clean = (value: string | undefined): string =>
  (value ?? '').replace(/[^0-9A-Za-z]/g, '').toUpperCase();

function identifiers(party: Buyer): Set<string> {
  const found = new Set<string>();
  const vat = clean(party.vatId);
  if (vat) found.add(vat);
  const legal = clean(party.legalId);
  if (legal) {
    const country = party.address.countryCode;
    found.add(`${country}${country === 'BG' && legal.length === 13 ? legal.slice(0, 9) : legal}`);
  }
  return found;
}

const nameOf = (party: Buyer): string => party.name.trim().replace(/\s+/g, ' ').toLowerCase();

export function sameBuyer(a: Buyer, b: Buyer): boolean {
  const [left, right] = [identifiers(a), identifiers(b)];
  if (left.size === 0 && right.size === 0) {
    return nameOf(a) === nameOf(b) && a.address.countryCode === b.address.countryCode;
  }
  return [...left].some((id) => right.has(id));
}
