/**
 * Кодовите списъци на EN 16931, които ядрото ползва. Пълните списъци проверява официалният Schematron
 * (scripts/conformance/); тук са стойностите, които интерфейсът предлага, и формата на останалите.
 */

/** UNTDID 1001 — видът на документа (BT-3). 381 се пише като UBL CreditNote, останалите като Invoice. */
export const DOCUMENT_TYPES = ['380', '381', '383', '384', '386', '389'] as const;
export type DocumentType = (typeof DOCUMENT_TYPES)[number];

/** Видовете, които изискват препратка към предходна фактура (чл. 115 ЗДДС; BG-3). */
export const NOTE_TYPES: readonly DocumentType[] = ['381', '383', '384'];

/** UNCL 5305 — категориите ДДС (BT-118, BT-151). */
export const VAT_CATEGORIES = ['S', 'Z', 'E', 'AE', 'K', 'G', 'O'] as const;
export type VatCategory = (typeof VAT_CATEGORIES)[number];

/** Категориите без начислен данък — изискват основание (BT-120/BT-121; чл. 114, ал. 1, т. 12 ЗДДС). */
export const ZERO_VAT_CATEGORIES: readonly VatCategory[] = ['Z', 'E', 'AE', 'K', 'G', 'O'];

/** Основание по подразбиране на VATEX за категориите, при които кодът е еднозначен. */
export const DEFAULT_VATEX: Partial<Record<VatCategory, string>> = {
  AE: 'VATEX-EU-AE',
  K: 'VATEX-EU-IC',
  G: 'VATEX-EU-G',
  O: 'VATEX-EU-O',
};

export const VATEX = /^VATEX-[A-Z]{2}-[A-Z0-9-]{1,12}$/;

/** UN/ECE Rec. 20 — мерните единици, които интерфейсът предлага (BT-130). */
export const COMMON_UNITS = [
  'C62',
  'H87',
  'HUR',
  'DAY',
  'WEE',
  'MON',
  'ANN',
  'MIN',
  'KGM',
  'GRM',
  'TNE',
  'MTR',
  'KMT',
  'MTK',
  'MTQ',
  'LTR',
  'KWH',
  'SET',
  'PR',
  'LS',
  'E48',
] as const;

export const UNIT_CODE = /^[A-Z0-9]{2,3}$/;

/** UNTDID 4461 — начин на плащане (BT-81). */
export const PAYMENT_MEANS = [
  '10',
  '30',
  '31',
  '42',
  '48',
  '49',
  '57',
  '58',
  '59',
  '68',
  '97',
] as const;

/** Начините с превод по сметка — изискват IBAN или номер на сметка (BR-61). */
export const CREDIT_TRANSFER_MEANS = ['30', '58'];

/** EAS — схемите на електронния адрес (BT-34, BT-49): 9926 = ДДС номер в България. */
export const EAS = /^[0-9A-Z]{2,4}$/;
/** Схемите, които Peppol BIS 3 приема (PEPPOL-EN16931-CL008, правила 2026.5 — виж scripts/conformance). */
export const EAS_PEPPOL: ReadonlySet<string> = new Set(
  (
    '0002 0007 0009 0060 0088 0096 0097 0106 0130 0135 0142 0151 0183 0184 0188 0190 0191 0192 0195 ' +
    '0196 0198 0199 0200 0201 0204 0208 0209 0210 0211 0216 0218 0221 0225 0230 0235 0240 0242 0244 ' +
    '0245 0246 0248 9910 9913 9914 9915 9918 9919 9920 9922 9923 9924 9925 9926 9927 9928 9929 9930 ' +
    '9931 9932 9933 9934 9935 9936 9937 9938 9939 9940 9941 9942 9943 9944 9945 9946 9947 9948 9949 ' +
    '9950 9951 9952 9953 9957 9959'
  ).split(' '),
);
/** Останалите от списъка EAS на EN 16931 (BR-CL-25): извън мрежата на Peppol, напр. `EM` — имейл. */
const EAS_OTHER: ReadonlySet<string> = new Set(
  '0037 0147 0154 0158 0170 0177 0193 0194 0202 0203 0205 0212 0213 0215 0217 0219 0220 AN AQ AS AU EM'.split(
    ' ',
  ),
);
export const isEas = (scheme: string): boolean => EAS_PEPPOL.has(scheme) || EAS_OTHER.has(scheme);
export const EAS_BG_VAT = '9926';

const CURRENCIES = new Set(Intl.supportedValuesOf('currency'));

export function isCurrency(code: string): boolean {
  return /^[A-Z]{3}$/.test(code) && CURRENCIES.has(code);
}

const REGION_NAMES = new Intl.DisplayNames(['en'], { type: 'region', fallback: 'none' });
/** Кодове, които ICU знае, но не са държави по ISO 3166-1; XI (Северна Ирландия) е позволен от EN 16931. */
const NOT_COUNTRIES = new Set(['EU', 'EZ', 'UN', 'QO', 'ZZ']);

export function isCountry(code: string): boolean {
  if (code === 'XI') return true;
  if (!/^[A-Z]{2}$/.test(code) || NOT_COUNTRIES.has(code)) return false;
  return REGION_NAMES.of(code) !== undefined;
}
