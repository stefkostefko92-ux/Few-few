/**
 * Проверки на италиански данни с контролни знаци (SPEC инв. 70): грешка при писане се хваща във формата,
 * а не във фактурата или в банката. Само формат и контролни знаци — не дали кодът съществува.
 */

/** Дължината на IBAN по държава (ISO 13616); непозната държава → 15–34 знака. */
const IBAN_LENGTH: Record<string, number> = {
  IT: 27,
  SM: 27,
  VA: 22,
  AT: 20,
  BE: 16,
  BG: 22,
  CH: 21,
  DE: 22,
  ES: 24,
  FR: 27,
  GB: 22,
  GR: 27,
  HR: 21,
  NL: 18,
  PL: 28,
  PT: 25,
  RO: 24,
  SI: 19,
  SK: 24,
};

export function isIban(value: string): boolean {
  const v = value.replace(/\s/g, '').toUpperCase();
  if (!/^[A-Z]{2}[0-9]{2}[A-Z0-9]{11,30}$/.test(v)) return false;
  const expected = IBAN_LENGTH[v.slice(0, 2)];
  if (expected !== undefined && v.length !== expected) return false;
  let rest = 0;
  for (const ch of v.slice(4) + v.slice(0, 4)) {
    const digits = ch >= 'A' ? String(ch.charCodeAt(0) - 55) : ch;
    for (const d of digits) rest = (rest * 10 + Number(d)) % 97;
  }
  return rest === 1;
}

/** Контролната цифра на 11-цифрения код (partita IVA и codice fiscale на фирма). */
function numericCheck(v: string): boolean {
  let sum = 0;
  for (let i = 0; i < 10; i++) {
    let d = Number(v[i]);
    if (i % 2 === 1) {
      d *= 2;
      if (d > 9) d -= 9;
    }
    sum += d;
  }
  return (10 - (sum % 10)) % 10 === Number(v[10]);
}

const ODD: Record<string, number> = {
  '0': 1,
  '1': 0,
  '2': 5,
  '3': 7,
  '4': 9,
  '5': 13,
  '6': 15,
  '7': 17,
  '8': 19,
  '9': 21,
  A: 1,
  B: 0,
  C: 5,
  D: 7,
  E: 9,
  F: 13,
  G: 15,
  H: 17,
  I: 19,
  J: 21,
  K: 2,
  L: 4,
  M: 18,
  N: 20,
  O: 11,
  P: 3,
  Q: 6,
  R: 8,
  S: 12,
  T: 14,
  U: 16,
  V: 10,
  W: 22,
  X: 25,
  Y: 24,
  Z: 23,
};

/** Контролната буква на 16-знаковия код на лице (DM 23/12/1976), с омокодия. */
function personCheck(v: string): boolean {
  let sum = 0;
  for (let i = 0; i < 15; i++) {
    const c = v[i]!;
    sum += i % 2 === 0 ? ODD[c]! : c >= 'A' ? c.charCodeAt(0) - 65 : Number(c);
  }
  return String.fromCharCode(65 + (sum % 26)) === v[15];
}

const PERSON = /^[A-Z]{6}[0-9LMNPQRSTUV]{2}[A-Z][0-9LMNPQRSTUV]{2}[A-Z][0-9LMNPQRSTUV]{3}[A-Z]$/;

export function isItalianTaxCode(value: string): boolean {
  const v = value.trim().toUpperCase();
  if (/^[0-9]{11}$/.test(v)) return numericCheck(v);
  return PERSON.test(v) && personCheck(v);
}

export const isProvinceCode = (v: string): boolean => /^[A-Z]{2}$/.test(v);
export const isItalianPostalCode = (v: string): boolean => /^[0-9]{5}$/.test(v);

/**
 * P.IVA на клиент спрямо държавата му (M24): в Италия 11 цифри с контролна цифра, „IT“ отпред по избор;
 * в чужбина — само формата на ДДС номер в ЕС (дали съществува казва VIES, не ние).
 */
export function isVatNumber(value: string, country: string): boolean {
  const v = value.replace(/[\s.-]/g, '').toUpperCase();
  if (country === 'IT') {
    const code = v.startsWith('IT') ? v.slice(2) : v;
    return /^[0-9]{11}$/.test(code) && numericCheck(code);
  }
  return /^[A-Z0-9]{2,16}$/.test(v);
}
