import { ABSENCE_KINDS } from '@/api/absences';
import { PAY_ITEMS, type PayrollConfig, type TrasfertaRates } from '@/api/payroll';
import { TRASFERTA_ITEMS } from '@/api/trasferte';
import { centsToInput, clockOf, minuteOf, parseEuroToCents } from '@/lib/format';

/**
 * Формата „Paghe“ (SPEC инв. 91–93): чернова с текстови полета ↔ тялото за PUT /payroll/config. Числата се проверяват
 * тук със същите граници като на сървъра; невалидна чернова → null и бутонът е изключен.
 */

/** Кодовете във формата: перата на часовете, видовете отсъствие и лентите на командировките. */
export const CODE_KEYS = [...PAY_ITEMS, ...ABSENCE_KINDS, ...TRASFERTA_ITEMS] as const;
export type CodeKey = (typeof CODE_KEYS)[number];

type Band = [string, string, string];

export interface Draft {
  ccnl: PayrollConfig['ccnl'];
  weeklyHours: string;
  nightFrom: string;
  nightTo: string;
  patronDay: string;
  useTacho: boolean;
  useApp: boolean;
  workDaysPerWeek: 5 | 6;
  csvSeparator: ';' | ',';
  decimalComma: boolean;
  codes: Record<CodeKey, string>;
  /** Собствени ставки за командировките (инв. 93); изключени — само CCNL. */
  ratesOn: boolean;
  rates: { it: Band; abroad: Band };
}

const bandOf = (b: readonly [number, number, number] | undefined): Band =>
  b ? [centsToInput(b[0]), centsToInput(b[1]), centsToInput(b[2])] : ['', '', ''];

/** Резервата за код, който по-стар сървър не връща — като неговата (EX_FESTIVITA е над 10 знака). */
const fallbackCode = (k: CodeKey): string => (k === 'EX_FESTIVITA' ? 'EX_FEST' : k);

export const draftOf = (c: PayrollConfig): Draft => ({
  ccnl: c.ccnl,
  weeklyHours: String(c.weeklyNormalMin / 60).replace('.', ','),
  nightFrom: clockOf(c.nightFromMin),
  nightTo: clockOf(c.nightToMin),
  patronDay: c.patronDay ?? '',
  useTacho: c.useTacho,
  useApp: c.useApp,
  workDaysPerWeek: c.workDaysPerWeek,
  csvSeparator: c.csvSeparator,
  decimalComma: c.decimalComma,
  codes: Object.fromEntries(CODE_KEYS.map((i) => [i, c.codes[i] ?? fallbackCode(i)])) as Record<
    CodeKey,
    string
  >,
  ratesOn: Boolean(c.trasfertaRates),
  rates: { it: bandOf(c.trasfertaRates?.it), abroad: bandOf(c.trasfertaRates?.abroad) },
});

/** Часове „39“ или „39,5“ → цели минути (10–60 ч, като на сървъра); друго → null. */
export function weeklyMinOf(v: string): number | null {
  const m = /^(\d{1,2})(?:[.,](\d{1,2}))?$/.exec(v.trim());
  if (!m) return null;
  const min = Math.round(Number(`${m[1]}.${m[2] ?? '0'}`) * 60);
  return min >= 600 && min <= 3600 ? min : null;
}

/** Ставка „23,80“ → цели центове, до 1000 € (таванът на сървъра); друго → null. */
export const rateCentsOf = (v: string): number | null => parseEuroToCents(v, 100_000);

function ratesOf(d: Draft): TrasfertaRates | null | undefined {
  if (!d.ratesOn) return null;
  const it = d.rates.it.map(rateCentsOf);
  const abroad = d.rates.abroad.map(rateCentsOf);
  const all = [...it, ...abroad];
  if (all.some((x) => x === null)) return undefined;
  const [a, b, c] = it as [number, number, number];
  const [x, y, z] = abroad as [number, number, number];
  return { it: [a, b, c], abroad: [x, y, z] };
}

/** Тялото за записа; `trasferte` — включен модул: само тогава се пращат ставките (иначе сървърът ги пази). */
export function configOf(d: Draft, trasferte: boolean): PayrollConfig | null {
  const weeklyNormalMin = weeklyMinOf(d.weeklyHours);
  const nightFromMin = minuteOf(d.nightFrom);
  const nightToMin = minuteOf(d.nightTo);
  if (weeklyNormalMin === null || nightFromMin === null || nightToMin === null) return null;
  const rates = trasferte ? ratesOf(d) : null;
  if (rates === undefined) return null;
  return {
    ccnl: d.ccnl,
    weeklyNormalMin,
    nightFromMin,
    nightToMin,
    patronDay: d.patronDay.trim() || null,
    useTacho: d.useTacho,
    useApp: d.useApp,
    workDaysPerWeek: d.workDaysPerWeek,
    csvSeparator: d.csvSeparator,
    decimalComma: d.decimalComma,
    codes: Object.fromEntries(CODE_KEYS.map((i) => [i, d.codes[i].trim()])),
    ...(trasferte ? { trasfertaRates: rates } : {}),
  };
}
