/**
 * VIES (Европейската комисия) за ДДС номера на фирмата — сигнал за проверяващия (SPEC 104), не решение.
 * Публичният REST адрес без ключ: `GET …/vies/rest-api/ms/BG/vat/<номер>` (сверено на 28.11.2026:
 * отговорът носи `isValid`, `userError`, `name`, `address`). Праща се само ДДС номерът. Недостъпен
 * VIES, таймаут или грешка — „unavailable“; подаването не спира.
 */
export type ViesResult = {
  status: 'valid' | 'invalid' | 'unavailable';
  name?: string;
  address?: string;
  checkedAt: string;
};

export const VIES_URL = 'https://ec.europa.eu/taxation_customs/vies/rest-api/ms/BG/vat/';
const TIMEOUT_MS = 5000;

type Fetch = (input: string, init?: RequestInit) => Promise<Response>;

export async function checkVies(
  vatNumber: string,
  fetchFn: Fetch = fetch,
  timeoutMs = TIMEOUT_MS,
): Promise<ViesResult> {
  const checkedAt = new Date().toISOString();
  const match = /^BG(\d{9,10})$/.exec(vatNumber.trim().toUpperCase());
  if (!match) return { status: 'unavailable', checkedAt };
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetchFn(`${VIES_URL}${match[1]}`, {
      signal: controller.signal,
      headers: { accept: 'application/json' },
    });
    if (!response.ok) return { status: 'unavailable', checkedAt };
    const body = (await response.json()) as unknown;
    if (typeof body !== 'object' || body === null) return { status: 'unavailable', checkedAt };
    const data = body as Record<string, unknown>;
    const field = (key: string) => {
      const raw = data[key];
      return typeof raw === 'string' && raw.trim() !== '' && raw.trim() !== '---'
        ? raw.trim().slice(0, 300)
        : undefined;
    };
    if (data['isValid'] === true) {
      return { status: 'valid', name: field('name'), address: field('address'), checkedAt };
    }
    if (data['userError'] === 'INVALID') return { status: 'invalid', checkedAt };
    return { status: 'unavailable', checkedAt };
  } catch {
    return { status: 'unavailable', checkedAt };
  } finally {
    clearTimeout(timer);
  }
}

/** Правните форми, които VIES понякога пропуска или пише различно. */
const LEGAL_FORMS = ['ЕООД', 'ООД', 'ЕАД', 'АД', 'ЕТ', 'СД', 'КД', 'КДА', 'АДСИЦ', 'ДЗЗД', 'ЕДТ'];

function normalizeName(name: string): string {
  let out = name
    .toUpperCase()
    .replace(/[„“”"'«»‘’`]/g, ' ')
    .replace(/[–—-]/g, ' ')
    .replace(/[.,;:()]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const words = out.split(' ').filter((word) => !LEGAL_FORMS.includes(word));
  out = words.join(' ');
  return out;
}

/** Същото наименование ли е — без правна форма, кавички, тирета, главни/малки и интервали. */
export function sameCompanyName(a: string, b: string): boolean {
  const left = normalizeName(a);
  const right = normalizeName(b);
  return left !== '' && left === right;
}
