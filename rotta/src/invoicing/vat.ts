/**
 * ДДС режимите на редовете на фактурата за превоз (SPEC инв. 71). Изборът е на потребителя — сървърът само
 * предлага по държавата на възложителя. Не е данъчен съвет: казусът на Данъчника (02.12.2026) е за commercialista.
 *
 * Законът изисква анотацията („inversione contabile“, „operazione non soggetta“, „non imponibile“); нормата е
 * „eventuale“. Тя се сменя по датата на фактурата: до 31.12.2026 — DPR 633/72; от 01.01.2027 — Testo unico IVA
 * (D.Lgs. 19.01.2026 n. 10): чл. 7-ter → чл. 17, чл. 9 → чл. 49.
 */
export const TU_IVA_FROM = '2027-01-01';

interface Regime {
  vatRate: number;
  natura: string | null;
  /** Основанието до 31.12.2026 и от 01.01.2027. */
  legalRef: { dpr: string; tu: string } | null;
}

export const VAT_REGIMES = {
  /** Възложител в Италия: 22 % (мястото е при възложителя). */
  IVA22: { vatRate: 2200, natura: null, legalRef: null },
  /** Възложител данъчно задължено лице от друга държава от ЕС. */
  N2_1_UE: {
    vatRate: 0,
    natura: 'N2.1',
    legalRef: {
      dpr: 'Inversione contabile - art. 7-ter DPR 633/72',
      tu: 'Inversione contabile - art. 17 D.Lgs. 10/2026',
    },
  },
  /** Възложител извън ЕС. */
  N2_1_EXTRA: {
    vatRate: 0,
    natura: 'N2.1',
    legalRef: {
      dpr: 'Operazione non soggetta - art. 7-ter DPR 633/72',
      tu: 'Operazione non soggetta - art. 17 D.Lgs. 10/2026',
    },
  },
  /**
   * Превоз на стоки при износ/внос — само ако го възлага износителят, вносителят, получателят или спедиторът;
   * подизпълнение за друг превозвач е 22 % (чл. 9, последна алинея; TU чл. 49, ал. 3).
   */
  N3_4: {
    vatRate: 0,
    natura: 'N3.4',
    legalRef: {
      dpr: 'Non imponibile - art. 9, c. 1, n. 2, DPR 633/72',
      tu: 'Non imponibile - art. 49, c. 1, lett. b), D.Lgs. 10/2026',
    },
  },
} as const satisfies Record<string, Regime>;
export type VatRegimeKey = keyof typeof VAT_REGIMES;
export const VAT_REGIME_KEYS = Object.keys(VAT_REGIMES) as VatRegimeKey[];
export const isVatRegime = (v: string): v is VatRegimeKey => v in VAT_REGIMES;

/** Ставка, Natura и основание на реда за датата на фактурата (ISO „ГГГГ-ММ-ДД“). */
export function regimeLine(
  key: VatRegimeKey,
  issueDate: string,
): { regime: VatRegimeKey; vatRate: number; natura: string | null; legalRef: string | null } {
  const r: Regime = VAT_REGIMES[key];
  const legalRef = r.legalRef ? (issueDate >= TU_IVA_FROM ? r.legalRef.tu : r.legalRef.dpr) : null;
  return { regime: key, vatRate: r.vatRate, natura: r.natura, legalRef };
}

const EU = new Set([
  'AT',
  'BE',
  'BG',
  'CY',
  'CZ',
  'DE',
  'DK',
  'EE',
  'ES',
  'FI',
  'FR',
  'GR',
  'HR',
  'HU',
  'IE',
  'IT',
  'LT',
  'LU',
  'LV',
  'MT',
  'NL',
  'PL',
  'PT',
  'RO',
  'SE',
  'SI',
  'SK',
]);

/** Предложение по държавата (ISO) на възложителя; N3.4 не се предлага — зависи от това кой възлага. */
export function defaultRegime(country: string): VatRegimeKey {
  if (country === 'IT') return 'IVA22';
  return EU.has(country) ? 'N2_1_UE' : 'N2_1_EXTRA';
}

/** Бандерол: над 77,47 € без ДДС се предлага (решава потребителят). */
export const BOLLO_THRESHOLD_CENTS = 7747;
