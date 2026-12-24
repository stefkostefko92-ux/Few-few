import { ApiError } from '@/api/client';
import { errorKey } from '@/api/errors';
import type { Commessa, CommessaInput } from '@/api/commesse';
import type { QuoteInput } from '@/api/tariffs';
import { needsOf } from '@/editor/needs';
import type { Translate } from '@/i18n/I18n';
import { centsToInput, isIsoDate, parseEuroToCents } from '@/lib/format';
import { draftOf, toInput, validate, type DraftErrors, type StopDraft } from '@/editor/model';

/** Формата на commessa-та (SPEC инв. 84): проверката преди запис и тялото на заявката. */

export interface CommessaHead {
  customerId: string;
  reference: string;
  loadDate: string;
  deliveryDate: string;
  price: string;
  notes: string;
}

export const EMPTY_HEAD: CommessaHead = {
  customerId: '',
  reference: '',
  loadDate: '',
  deliveryDate: '',
  price: '',
  notes: '',
};

export type HeadErrors = Partial<
  Record<'customer' | 'loadDate' | 'dates' | 'price' | 'delivery', true>
>;

export function headOf(c: Commessa): CommessaHead {
  return {
    customerId: c.customerId,
    reference: c.reference ?? '',
    loadDate: c.loadDate.slice(0, 10),
    deliveryDate: c.deliveryDate?.slice(0, 10) ?? '',
    price: centsToInput(c.priceCents),
    notes: c.notes ?? '',
  };
}

/** Адресът на спирката като ключ: координатите важат, докато той не се смени. */
export const placeKey = (
  d: Pick<StopDraft, 'address' | 'city' | 'postalCode' | 'province' | 'country'>,
): string =>
  [d.address, d.city, d.postalCode, d.province, d.country]
    .map((x) => x.trim().toUpperCase())
    .join('|');

/** Спирките на шаблона в редактора: без id — записът сменя всички наведнъж. */
export const draftsOf = (c: Commessa): StopDraft[] =>
  c.stops.map((s) => {
    const { id: _drop, ...d } = draftOf(s);
    return s.lat != null && s.lng != null
      ? { ...d, geo: { lat: s.lat, lng: s.lng, at: placeKey(d) } }
      : d;
  });

export function checkCommessa(
  h: CommessaHead,
  stops: readonly StopDraft[],
): { head: HeadErrors; stops: Record<string, DraftErrors> } {
  const head: HeadErrors = {};
  if (!h.customerId) head.customer = true;
  if (!isIsoDate(h.loadDate)) head.loadDate = true;
  if (isIsoDate(h.loadDate) && isIsoDate(h.deliveryDate) && h.deliveryDate < h.loadDate) {
    head.dates = true;
  }
  if (h.price.trim() && parseEuroToCents(h.price) === null) head.price = true;
  if (!stops.some((s) => s.kind === 'DELIVERY')) head.delivery = true;
  const errs: Record<string, DraftErrors> = {};
  for (const s of stops) {
    const e = validate(s);
    if (Object.keys(e).length) errs[s.key] = e;
  }
  return { head, stops: errs };
}

/** Часовете на вземанията са в деня на товарене, на доставките — в деня на доставка (ако е даден). */
export function toCommessaInput(h: CommessaHead, stops: readonly StopDraft[]): CommessaInput {
  const deliveryDay = isIsoDate(h.deliveryDate) ? h.deliveryDate : h.loadDate;
  return {
    customerId: h.customerId,
    reference: h.reference.trim() || null,
    loadDate: h.loadDate,
    deliveryDate: isIsoDate(h.deliveryDate) ? h.deliveryDate : null,
    priceCents: h.price.trim() ? parseEuroToCents(h.price) : null,
    notes: h.notes.trim() || null,
    stops: stops.map((s, i) => {
      const { id: _drop, ...input } = toInput(
        s,
        s.kind === 'PICKUP' ? h.loadDate : deliveryDay,
        i + 1,
      );
      return input;
    }),
  };
}

/**
 * Входът за цената от тарифата (SPEC инв. 98); null — без клиент или дата на товарене. Записаните координати
 * отиват само със спирка, чийто адрес не е сменен — тогава km идват от OSRM като при „Applica tariffa“.
 */
export function quoteInputOf(
  h: CommessaHead,
  stops: readonly StopDraft[],
): Omit<QuoteInput, 'km'> | null {
  if (!h.customerId || !isIsoDate(h.loadDate)) return null;
  return {
    customerId: h.customerId,
    date: h.loadDate,
    stops: stops.map((s, i) => {
      const x = toInput(s, h.loadDate, i + 1);
      const geo = s.geo && s.geo.at === placeKey(s) ? { lat: s.geo.lat, lng: s.geo.lng } : {};
      return {
        kind: x.kind,
        country: x.country,
        province: x.province,
        grossWeightGrams: x.grossWeightGrams,
        needs: needsOf(x.needs),
        ...geo,
      };
    }),
  };
}

const CODES: Record<string, Parameters<Translate>[0]> = {
  COMMESSA_IN_TRIP: 'cm.err.inTrip',
  COMMESSA_CANCELLED: 'cm.err.cancelled',
  COMMESSA_LINKED: 'cm.err.linked',
  COMMESSA_TAKEN: 'cm.err.taken',
  TRIP_STARTED: 'cm.err.tripStarted',
  STOP_CLOSED: 'cm.err.stopClosed',
  DELIVERY_REQUIRED: 'cm.err.delivery',
  DATES: 'cm.err.dates',
};

/** Отговорът на сървъра с думи: конфликтите на commesse по кода, иначе общите думи (офлайн, 402, 404…). */
export function commessaError(e: unknown, t: Translate): string {
  const key = e instanceof ApiError ? CODES[e.code] : undefined;
  return t(key ?? errorKey(e));
}
