import { addDays, daysBetween, romeDate } from './deadlines.js';

/**
 * Палетите за размяна и ваучерите (SPEC инв. 100, чл. 17-bis и 17-ter DL 21/2022) — чиста логика: срокът,
 * задължителните данни, етапът за „Scadenze“, ориентировъчната сума, списъкът „Pallet da regolare“ и редът в
 * товарителницата. Сумите са цели евроцентове; датите — YYYY-MM-DD в Рим.
 */

export const PALLET_TYPES = ['EPAL', 'EUR_UIC', 'OTHER'] as const;
export type PalletType = (typeof PALLET_TYPES)[number];
export const PALLET_TERMS = ['EXCHANGE', 'SOLD', 'FREE'] as const;
export type PalletTerms = (typeof PALLET_TERMS)[number];
/** Системите, които публикуват пазарна стойност (ал. 4). */
export const VALUED_TYPES = ['EPAL', 'EUR_UIC'] as const;

/** Колко дни преди срока ваучерът влиза в „Scadenze“. */
export const DUE_SOON_DAYS = 30;
export const MAX_PALLETS = 10_000;
/** Таванът на платената стойност на ваучер — 1 000 000 € (10 000 палета по 100 €; CHECK в базата). */
export const MAX_VOUCHER_PAID_CENTS = 100_000_000;

/** Датата на издаване + 6 месеца; ако денят го няма в месеца — последният ден на месеца (ал. 4). */
export function voucherDueOn(issuedOn: string): string {
  const [y, m, d] = issuedOn.split('-').map(Number) as [number, number, number];
  const months = y * 12 + (m - 1) + 6;
  const year = Math.floor(months / 12);
  const month = (months % 12) + 1;
  const last = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const day = Math.min(d, last);
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

export interface VoucherData {
  number: string | null;
  issuedOn: string;
  obligorName: string | null;
  obligorTaxId: string | null;
  obligorEmail: string | null;
  beneficiaryName: string | null;
  beneficiaryTaxId: string | null;
  palletType: PalletType;
  quantity: number;
}

/** Задължителните данни по ал. 3, които празни на ваучера (видът, броят и датата се искат винаги от входа). */
export const VOUCHER_FIELDS = [
  'number',
  'obligorName',
  'obligorTaxId',
  'obligorEmail',
  'beneficiaryName',
  'beneficiaryTaxId',
] as const;
export type VoucherField = (typeof VOUCHER_FIELDS)[number];

export function missingVoucherFields(v: VoucherData): VoucherField[] {
  return VOUCHER_FIELDS.filter((f) => !(v[f] ?? '').trim());
}

export type VoucherStageName =
  'REQUEST' | 'REQUEST_LATE' | 'AWAIT_RETURN' | 'RETURN' | 'ON_REQUEST' | 'PAYMENT_DUE';
export interface VoucherStage {
  stage: VoucherStageName;
  daysLeft: number;
}

/** Дните, които задълженият има след късно искане (чл. 17-ter, ал. 5). */
export const LATE_REQUEST_DAYS = 30;

/**
 * Какво следва за отворен ваучер (чл. 17-ter, ал. 4–5; ревюто от 06.12.2026). `recoveryRequestedAt` е искането за
 * връщане — нашето при RECEIVED, полученото при ISSUED.
 * - Без искане: до срока RECEIVED — `REQUEST`, ISSUED — `RETURN`; след срока стойността не може да се иска:
 *   RECEIVED — `REQUEST_LATE` (остава искане), ISSUED — `ON_REQUEST` (връщаме при искане).
 * - Искане до срока: след срока се дължи стойността (`PAYMENT_DUE`); преди това RECEIVED — нищо, ISSUED — `RETURN`.
 * - Искане след срока: задълженият има 30 дни (RECEIVED — `AWAIT_RETURN`, ISSUED — `RETURN`), после `PAYMENT_DUE`.
 * `daysLeft` е до срока, който важи в момента. Затворен ваучер — нищо.
 */
export function voucherStage(
  v: {
    direction: 'ISSUED' | 'RECEIVED';
    status: string;
    dueOn: string;
    recoveryRequestedAt: string | null;
  },
  today: string,
): VoucherStage | null {
  if (v.status !== 'OPEN') return null;
  const issued = v.direction === 'ISSUED';
  const request = v.recoveryRequestedAt;
  if (request && request > v.dueOn) {
    const daysLeft = daysBetween(today, addDays(request, LATE_REQUEST_DAYS));
    if (daysLeft < 0) return { stage: 'PAYMENT_DUE', daysLeft };
    return { stage: issued ? 'RETURN' : 'AWAIT_RETURN', daysLeft };
  }
  const daysLeft = daysBetween(today, v.dueOn);
  if (!request) {
    if (daysLeft >= 0) return { stage: issued ? 'RETURN' : 'REQUEST', daysLeft };
    return { stage: issued ? 'ON_REQUEST' : 'REQUEST_LATE', daysLeft };
  }
  if (daysLeft < 0) return { stage: 'PAYMENT_DUE', daysLeft };
  return issued ? { stage: 'RETURN', daysLeft } : null;
}

export interface PalletValueRow {
  palletType: PalletType;
  valueCents: number;
  publishedOn: string;
}

/** Ориентировъчната сума: последната стойност, публикувана до днес, × броя. Без стойност или брой — нищо. */
export function indicativeCents(
  values: readonly PalletValueRow[],
  type: PalletType,
  quantity: number,
  today: string,
): { cents: number; valueCents: number; publishedOn: string } | null {
  if (quantity <= 0) return null;
  let best: PalletValueRow | null = null;
  for (const v of values) {
    if (v.palletType !== type || v.publishedOn > today) continue;
    if (!best || v.publishedOn > best.publishedOn) best = v;
  }
  return best
    ? {
        cents: best.valueCents * quantity,
        valueCents: best.valueCents,
        publishedOn: best.publishedOn,
      }
    : null;
}

/**
 * Печатът върху PDF-а на приключен ваучер (ревюто от 06.12.2026): анулираният, върнатият или платеният не бива да
 * изглежда като валиден. Отвореният е без печат.
 */
export function voucherStatusLine(v: {
  status: string;
  closedAt: Date | null;
  cancelReason: string | null;
}): string | null {
  if (v.status === 'OPEN') return null;
  const on = v.closedAt ? ` il ${romeDate(v.closedAt).split('-').reverse().join('/')}` : '';
  if (v.status === 'CANCELLED') return `ANNULLATO${on}: ${v.cancelReason ?? ''}`.trim();
  return `CHIUSO${on}: ${v.status === 'PAID' ? 'valore pagato' : 'pallet restituiti'}`;
}

/**
 * Приключена спирка с размяна, по-малко върнати от броя и без действащ ваучер — за „Pallet da regolare“ (ал. 6).
 * `vouchers` брои само неанулираните: анулираният не урежда нищо.
 */
export function palletsToSettle(s: {
  status: string;
  palletTerms: PalletTerms | null;
  palletCount: number | null;
  palletsReturned: number | null;
  vouchers: number;
}): boolean {
  if (s.status === 'PENDING' || s.palletCount === null || s.palletsReturned === null) return false;
  if ((s.palletTerms ?? 'EXCHANGE') !== 'EXCHANGE') return false;
  return s.palletsReturned < s.palletCount && s.vouchers === 0;
}

const TERMS_IT: Record<PalletTerms, string> = {
  EXCHANGE: 'interscambio',
  SOLD: 'venduti',
  FREE: 'a perdere',
};

export const palletTypeLabel = (type: PalletType, name: string | null): string =>
  type === 'OTHER' ? (name ?? '') : type === 'EUR_UIC' ? 'EUR-UIC' : 'EPAL';

/** „12 EPAL (interscambio)“ за товарителницата; без палети — null. */
export function palletLine(s: {
  palletType: PalletType | null;
  palletTypeName: string | null;
  palletCount: number | null;
  palletTerms: PalletTerms | null;
}): string | null {
  if (!s.palletType || s.palletCount === null) return null;
  return `${s.palletCount} ${palletTypeLabel(s.palletType, s.palletTypeName)} (${TERMS_IT[s.palletTerms ?? 'EXCHANGE']})`;
}
