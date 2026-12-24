import type { Tariff, TariffInput, TariffRule } from '@/api/tariffs';
import { STOP_NEEDS, type StopNeed } from '@/editor/needs';
import { centsToInput, isIsoDate, parseEuroToCents } from '@/lib/format';

/**
 * Формата на ценовата листа (SPEC инв. 98): полетата като текст, редът на правилата е `seq`. Проверката тук
 * повтаря сървъра, за да се оцвети полето; последната дума е на сървъра.
 */

export interface RuleDraft {
  key: string;
  fromCountry: string;
  fromProvince: string;
  toCountry: string;
  toProvince: string;
  maxKm: string;
  maxKg: string;
  fixed: string;
  perKm: string;
  perQuintal: string;
  perStop: string;
}
export type RuleField = Exclude<keyof RuleDraft, 'key'>;

export interface TariffDraft {
  customerId: string;
  name: string;
  validFrom: string;
  validTo: string;
  min: string;
  rules: RuleDraft[];
  surcharges: Record<StopNeed, string>;
}

let next = 0;
const newKey = () => `r${++next}`;

export const emptyRule = (): RuleDraft => ({
  key: newKey(),
  fromCountry: '',
  fromProvince: '',
  toCountry: '',
  toProvince: '',
  maxKm: '',
  maxKg: '',
  fixed: '',
  perKm: '',
  perQuintal: '',
  perStop: '',
});

const noSurcharges = (): Record<StopNeed, string> =>
  Object.fromEntries(STOP_NEEDS.map((n) => [n, ''])) as Record<StopNeed, string>;

export const emptyTariff = (validFrom: string): TariffDraft => ({
  customerId: '',
  name: '',
  validFrom,
  validTo: '',
  min: '',
  rules: [emptyRule()],
  surcharges: noSurcharges(),
});

const money = (cents: number) => (cents ? centsToInput(cents) : '');

export function draftOfTariff(t: Tariff): TariffDraft {
  const surcharges = noSurcharges();
  for (const s of t.surcharges) surcharges[s.need] = centsToInput(s.cents);
  return {
    customerId: t.customerId ?? '',
    name: t.name,
    validFrom: t.validFrom,
    validTo: t.validTo ?? '',
    min: t.minCents === null ? '' : centsToInput(t.minCents),
    rules: t.rules.map((r) => ({
      key: newKey(),
      fromCountry: r.fromCountry ?? '',
      fromProvince: r.fromProvince ?? '',
      toCountry: r.toCountry ?? '',
      toProvince: r.toProvince ?? '',
      maxKm: r.maxKm === null ? '' : String(r.maxKm),
      maxKg: r.maxKg === null ? '' : String(r.maxKg),
      fixed: money(r.fixedCents),
      perKm: money(r.perKmCents),
      perQuintal: money(r.perQuintalCents),
      perStop: money(r.perExtraStopCents),
    })),
    surcharges,
  };
}

const code = (v: string): string | null => (v.trim() ? v.trim().toUpperCase() : null);
const isCode = (v: string) => !v.trim() || /^[A-Za-z]{2}$/.test(v.trim());
const band = (v: string): number | null => (v.trim() ? Number(v.trim()) : null);
const isBand = (v: string) =>
  !v.trim() || (/^\d{1,6}$/.test(v.trim()) && Number(v) >= 1 && Number(v) <= 100_000);
const cents = (v: string): number => (v.trim() ? (parseEuroToCents(v) ?? 0) : 0);
const isCents = (v: string) => !v.trim() || parseEuroToCents(v) !== null;
/** Провинцията е италианска сигла: само при държава IT или празна. */
const italyOnly = (country: string, province: string) =>
  !province.trim() || !country.trim() || country.trim().toUpperCase() === 'IT';

export interface TariffErrors {
  name?: true;
  validFrom?: true;
  dates?: true;
  min?: true;
  rules: Record<string, Partial<Record<RuleField, true>>>;
  surcharges: Partial<Record<StopNeed, true>>;
}

export function checkTariff(d: TariffDraft): TariffErrors {
  const e: TariffErrors = { rules: {}, surcharges: {} };
  if (!d.name.trim()) e.name = true;
  if (!isIsoDate(d.validFrom)) e.validFrom = true;
  if (isIsoDate(d.validFrom) && isIsoDate(d.validTo) && d.validTo < d.validFrom) e.dates = true;
  if (!isCents(d.min)) e.min = true;
  for (const r of d.rules) {
    const bad: Partial<Record<RuleField, true>> = {};
    for (const f of ['fromCountry', 'fromProvince', 'toCountry', 'toProvince'] as const) {
      if (!isCode(r[f])) bad[f] = true;
    }
    if (!italyOnly(r.fromCountry, r.fromProvince)) bad.fromProvince = true;
    if (!italyOnly(r.toCountry, r.toProvince)) bad.toProvince = true;
    for (const f of ['maxKm', 'maxKg'] as const) if (!isBand(r[f])) bad[f] = true;
    for (const f of ['fixed', 'perKm', 'perQuintal', 'perStop'] as const) {
      if (!isCents(r[f])) bad[f] = true;
    }
    if (Object.keys(bad).length) e.rules[r.key] = bad;
  }
  for (const n of STOP_NEEDS) if (!isCents(d.surcharges[n])) e.surcharges[n] = true;
  return e;
}

export const hasErrors = (e: TariffErrors): boolean =>
  Boolean(e.name || e.validFrom || e.dates || e.min) ||
  Object.keys(e.rules).length > 0 ||
  Object.keys(e.surcharges).length > 0;

const ruleInput = (r: RuleDraft, i: number): TariffRule => ({
  seq: i + 1,
  fromCountry: code(r.fromCountry),
  fromProvince: code(r.fromProvince),
  toCountry: code(r.toCountry),
  toProvince: code(r.toProvince),
  maxKm: band(r.maxKm),
  maxKg: band(r.maxKg),
  fixedCents: cents(r.fixed),
  perKmCents: cents(r.perKm),
  perQuintalCents: cents(r.perQuintal),
  perExtraStopCents: cents(r.perStop),
});

export function toTariffInput(d: TariffDraft): TariffInput {
  return {
    customerId: d.customerId || null,
    name: d.name.trim(),
    validFrom: d.validFrom,
    validTo: isIsoDate(d.validTo) ? d.validTo : null,
    minCents: d.min.trim() ? parseEuroToCents(d.min) : null,
    rules: d.rules.map(ruleInput),
    surcharges: STOP_NEEDS.filter((n) => d.surcharges[n].trim()).map((need) => ({
      need,
      cents: cents(d.surcharges[need]),
    })),
  };
}
