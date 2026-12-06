import { csvDate, csvDecimal } from './csv-import.js';
import { MAX_COD_CENTS } from './money.js';
import { romeInstant } from './month.js';
import { MAX_PALLETS, type PalletType } from './pallets.js';
import { identityOf } from './registry-match.js';
import type { ModelOrder, ModelStop } from './ai-order-schema.js';

/**
 * Черновата на commessa от изхода на модела (SPEC инв. 108) — чисто, без запис. Всяко поле се проверява и се
 * реже до границите на `CommessaBody`; каквото не минава, остава празно с предупреждение до полето. Клиентът
 * се търси само сред подадените записи (регистъра на същата фирма).
 */

export const AI_MAX_STOPS = 50;
const MAX_NOTES = 10;
const MAX_NOTE_CHARS = 300;

export type DraftWarningCode =
  | 'CUSTOMER_NOT_FOUND'
  | 'BAD_DATE'
  | 'BAD_PRICE'
  | 'BAD_NUMBER'
  | 'PALLETS_INCOMPLETE'
  | 'STOP_INCOMPLETE'
  | 'TOO_MANY_STOPS'
  | 'DELIVERY_MISSING';

export interface DraftWarning {
  code: DraftWarningCode;
  /** Поредният номер на спирката в черновата, от 1. */
  stop?: number;
  field?: string;
}

export interface CustomerCandidate {
  id: string;
  name: string;
  vatNumber: string | null;
  taxCode: string | null;
}

export interface DraftStop {
  kind: 'PICKUP' | 'DELIVERY';
  name: string;
  address: string;
  city: string | null;
  postalCode: string | null;
  province: string | null;
  country?: string;
  windowFrom: string | null;
  windowTo: string | null;
  goodsDescription: string | null;
  packageCount: number | null;
  grossWeightGrams: number | null;
  palletType: PalletType | null;
  palletTypeName: string | null;
  palletCount: number | null;
  dangerousGoods: string | null;
  notes: string | null;
}

export interface CommessaDraft {
  customerId: string | null;
  reference: string | null;
  loadDate: string | null;
  deliveryDate: string | null;
  priceCents: number | null;
  notes: string | null;
  stops: DraftStop[];
}

// Контролните знаци (без нов ред и табулация) не са текст на поръчка.
const CONTROL = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g;

/** Текст до `max` знака; празното е null. */
export function clampText(v: string | null, max: number): string | null {
  const s = (v ?? '').replace(CONTROL, '').trim();
  return s ? s.slice(0, max).trim() : null;
}

/** Първо по ДДС номер (и codice fiscale от 11 цифри), после по точно име; повече от един → никой. */
export function matchCustomer(
  name: string | null,
  vat: string | null,
  candidates: readonly CustomerCandidate[],
): string | null {
  const doc = identityOf('customers', { name, vatNumber: vat });
  const ids = candidates.map((c) => ({ id: c.id, ...identityOf('customers', { ...c }) }));
  if (doc.vat) {
    const hits = ids.filter(
      (c) => c.vat === doc.vat || (c.cf === doc.vat && /^\d{11}$/.test(doc.vat ?? '')),
    );
    if (hits.length) return hits.length === 1 ? (hits[0]?.id ?? null) : null;
  }
  if (!doc.name) return null;
  const hits = ids.filter((c) => c.name === doc.name);
  return hits.length === 1 ? (hits[0]?.id ?? null) : null;
}

const TIME = /^(\d{1,2})[:.](\d{2})$/;

/** „HH:MM“ (или „H.MM“) → минута от деня; невалидно → null. */
function minuteOf(t: string): number | null {
  const m = TIME.exec(t.trim());
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  return h <= 23 && min <= 59 ? h * 60 + min : null;
}

/** „1250.50“, „1.250,50“, „€ 80“, „80 EUR“ → центове без float; над тавана → null. */
export function priceCents(v: string): number | null {
  const cents = csvDecimal(v.replace(/\b(eur|euro)\b/gi, ''), 2);
  return cents !== null && cents <= MAX_COD_CENTS ? cents : null;
}

const intIn = (v: number | null, min: number, max: number): number | null | 'BAD' =>
  v === null ? null : Number.isInteger(v) && v >= min && v <= max ? v : 'BAD';

interface StopCtx {
  loadDate: string | null;
  deliveryDate: string | null;
  warn: (w: Omit<DraftWarning, 'stop'>) => void;
}

function stopOf(s: ModelStop, ctx: StopCtx): DraftStop {
  const { warn } = ctx;
  const ownDate = s.date ? csvDate(s.date.trim()) : null;
  if (s.date && !ownDate) warn({ code: 'BAD_DATE', field: 'windowFrom' });
  const date = ownDate ?? (s.kind === 'PICKUP' ? ctx.loadDate : ctx.deliveryDate);
  const at = (t: string | null, field: 'windowFrom' | 'windowTo'): string | null => {
    if (!t?.trim()) return null;
    const min = minuteOf(t);
    if (min === null || !date) {
      warn({ code: 'BAD_DATE', field });
      return null;
    }
    return romeInstant(date, min).toISOString();
  };
  const windowFrom = at(s.timeFrom, 'windowFrom');
  let windowTo = at(s.timeTo, 'windowTo');
  if (windowFrom && windowTo && windowTo < windowFrom) {
    warn({ code: 'BAD_DATE', field: 'windowTo' });
    windowTo = null;
  }

  const packages = intIn(s.packages, 0, 100_000);
  if (packages === 'BAD') warn({ code: 'BAD_NUMBER', field: 'packageCount' });
  const grams = s.weightKg === null ? null : intIn(Math.round(s.weightKg * 1000), 0, 100_000_000);
  if (grams === 'BAD') warn({ code: 'BAD_NUMBER', field: 'grossWeightGrams' });

  const count = intIn(s.pallets, 1, MAX_PALLETS);
  const typeName = clampText(s.palletTypeName, 40);
  const palletsOk =
    s.palletType !== null && typeof count === 'number' && (s.palletType !== 'OTHER' || !!typeName);
  if (!palletsOk && (s.palletType !== null || s.pallets !== null)) {
    warn({ code: 'PALLETS_INCOMPLETE', field: 'palletType' });
  }

  const country = s.country?.trim() ?? '';
  return {
    kind: s.kind,
    name: clampText(s.name, 200) ?? '',
    address: clampText(s.address, 300) ?? '',
    city: clampText(s.city, 120),
    postalCode: clampText(s.postalCode, 16),
    province: clampText(s.province, 8),
    ...(/^[A-Za-z]{2}$/.test(country) ? { country: country.toUpperCase() } : {}),
    windowFrom,
    windowTo,
    goodsDescription: clampText(s.goods, 500),
    packageCount: packages === 'BAD' ? null : packages,
    grossWeightGrams: grams === 'BAD' ? null : grams,
    palletType: palletsOk ? s.palletType : null,
    palletTypeName: palletsOk && s.palletType === 'OTHER' ? typeName : null,
    palletCount: palletsOk && typeof count === 'number' ? count : null,
    dangerousGoods: clampText(s.dangerousGoods, 300),
    notes: clampText(s.notes, 1000),
  };
}

export function draftFromModel(
  order: ModelOrder,
  candidates: readonly CustomerCandidate[],
): { draft: CommessaDraft; warnings: DraftWarning[]; notes: string[] } {
  const warnings: DraftWarning[] = [];
  const customerId = matchCustomer(order.customerName, order.customerVat, candidates);
  if (!customerId) warnings.push({ code: 'CUSTOMER_NOT_FOUND' });

  const dateOf = (v: string | null, field: string): string | null => {
    if (!v?.trim()) return null;
    const d = csvDate(v.trim());
    if (!d) warnings.push({ code: 'BAD_DATE', field });
    return d;
  };
  const firstPickup = order.stops.find((s) => s.kind === 'PICKUP' && s.date);
  let loadDate = dateOf(order.loadDate, 'loadDate');
  if (!loadDate && !order.loadDate?.trim() && firstPickup?.date) {
    loadDate = csvDate(firstPickup.date.trim());
  }
  let deliveryDate = dateOf(order.deliveryDate, 'deliveryDate');
  if (deliveryDate && loadDate && deliveryDate < loadDate) {
    warnings.push({ code: 'BAD_DATE', field: 'deliveryDate' });
    deliveryDate = null;
  }

  let priceCentsValue: number | null = null;
  if (order.price?.trim()) {
    priceCentsValue = priceCents(order.price);
    if (priceCentsValue === null) warnings.push({ code: 'BAD_PRICE', field: 'priceCents' });
  }

  const stops: DraftStop[] = [];
  for (const s of order.stops) {
    if (stops.length === AI_MAX_STOPS) {
      warnings.push({ code: 'TOO_MANY_STOPS' });
      break;
    }
    if (!clampText(s.name, 200) || !clampText(s.address, 300)) {
      warnings.push({ code: 'STOP_INCOMPLETE' });
      continue;
    }
    const n = stops.length + 1;
    stops.push(
      stopOf(s, {
        loadDate,
        deliveryDate,
        warn: (w) =>
          warnings.push({ code: w.code, stop: n, ...(w.field ? { field: w.field } : {}) }),
      }),
    );
  }
  if (!stops.some((s) => s.kind === 'DELIVERY')) warnings.push({ code: 'DELIVERY_MISSING' });

  const notes = order.remarks
    .map((r) => clampText(r, MAX_NOTE_CHARS))
    .filter((r): r is string => r !== null)
    .slice(0, MAX_NOTES);
  return {
    draft: {
      customerId,
      reference: clampText(order.reference, 64),
      loadDate,
      deliveryDate,
      priceCents: priceCentsValue,
      notes: clampText(order.notes, 1000),
      stops,
    },
    warnings,
    notes,
  };
}
