import { ApiError } from '@/api/client';
import type { Commessa, CommessaInput } from '@/api/commesse';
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

/** Спирките на шаблона в редактора: без id — записът сменя всички наведнъж. */
export const draftsOf = (c: Commessa): StopDraft[] =>
  c.stops.map((s) => {
    const { id: _drop, ...d } = draftOf(s);
    return d;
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

/** Отговорът на сървъра с думи: конфликтите на commesse по кода, иначе общото съобщение. */
export function commessaError(e: unknown, t: Translate): string {
  if (e instanceof ApiError) {
    const key = CODES[e.code];
    if (key) return t(key);
    if (e.status === 403) return t('error.forbidden');
  }
  return t('error.generic');
}
