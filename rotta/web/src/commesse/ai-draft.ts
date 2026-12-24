import { ApiError } from '@/api/client';
import type { AiDraftAnswer } from '@/api/commesse-draft';
import { errorKey } from '@/api/errors';
import { emptyStop, type StopDraft } from '@/editor/model';
import { palletDraftOf } from '@/editor/pallets';
import type { MessageKey } from '@/i18n/it';
import { centsToInput, gramsToKgInput, hhmmOf } from '@/lib/format';
import type { CommessaHead } from './form';

/**
 * Черновата от документ в редактора на commessa (SPEC инв. 108): полетата като текст, предупрежденията до
 * спирката им (по ключа в редактора — следват спирката, когато се мести) и бележките на модела само като текст.
 */

export type AiWarning = AiDraftAnswer['warnings'][number];

export interface AiEditorDraft {
  head: CommessaHead;
  stops: StopDraft[];
  byStop: Record<string, AiWarning[]>;
  /** Предупрежденията за полетата на commessa-та и за цялата чернова. */
  general: AiWarning[];
  notes: string[];
}

export function editorDraftOf(a: AiDraftAnswer): AiEditorDraft {
  const d = a.draft;
  const stops = d.stops.map((s): StopDraft => ({
    ...emptyStop(s.kind),
    name: s.name,
    address: s.address,
    city: s.city ?? '',
    postalCode: s.postalCode ?? '',
    province: s.province ?? '',
    country: s.country || 'IT',
    windowFrom: hhmmOf(s.windowFrom),
    windowTo: hhmmOf(s.windowTo),
    goods: s.goodsDescription ?? '',
    packages: s.packageCount === null ? '' : String(s.packageCount),
    weightKg: gramsToKgInput(s.grossWeightGrams),
    dangerousGoods: s.dangerousGoods ?? '',
    notes: s.notes ?? '',
    pallets: palletDraftOf(s),
  }));
  const byStop: Record<string, AiWarning[]> = {};
  const general: AiWarning[] = [];
  for (const w of a.warnings) {
    const key = w.stop === undefined ? undefined : stops[w.stop - 1]?.key;
    if (key) (byStop[key] ??= []).push(w);
    else general.push(w);
  }
  return {
    head: {
      customerId: d.customerId ?? '',
      reference: d.reference ?? '',
      loadDate: d.loadDate ?? '',
      deliveryDate: d.deliveryDate ?? '',
      price: centsToInput(d.priceCents),
      notes: d.notes ?? '',
    },
    stops: stops.length ? stops : [emptyStop('PICKUP'), emptyStop('DELIVERY')],
    byStop,
    general,
    notes: a.notes,
  };
}

/**
 * Черновата между диалога и редактора — само в паметта на страницата, никога в историята на браузъра или в
 * хранилище: след презареждане я няма (документът и черновата не се пазят).
 */
let pending: AiEditorDraft | null = null;
export const stashAiDraft = (d: AiEditorDraft): void => {
  pending = d;
};
export const peekAiDraft = (): AiEditorDraft | null => pending;
export const clearAiDraft = (): void => {
  pending = null;
};

export type AiHeadField = 'customer' | 'loadDate' | 'deliveryDate' | 'price';

const HEAD: Record<AiHeadField, (w: AiWarning) => boolean> = {
  customer: (w) => w.code === 'CUSTOMER_NOT_FOUND',
  loadDate: (w) => w.code === 'BAD_DATE' && w.field === 'loadDate',
  deliveryDate: (w) => w.code === 'BAD_DATE' && w.field === 'deliveryDate',
  price: (w) => w.code === 'BAD_PRICE',
};

/** Предупреждението до поле на commessa-та; null — няма. */
export function headWarning(d: AiEditorDraft | null, f: AiHeadField): MessageKey | null {
  const w = d?.general.find(HEAD[f]);
  return w ? warningKey(w) : null;
}

/** Предупрежденията, които не са до поле: изпуснати спирки, липсваща доставка, непознат код. */
export const looseWarnings = (d: AiEditorDraft): AiWarning[] =>
  d.general.filter((w) => !Object.values(HEAD).some((is) => is(w)));

const WARNINGS: Record<string, MessageKey> = {
  CUSTOMER_NOT_FOUND: 'aid.w.CUSTOMER_NOT_FOUND',
  BAD_DATE: 'aid.w.BAD_DATE',
  BAD_PRICE: 'aid.w.BAD_PRICE',
  BAD_NUMBER: 'aid.w.BAD_NUMBER',
  PALLETS_INCOMPLETE: 'aid.w.PALLETS_INCOMPLETE',
  STOP_INCOMPLETE: 'aid.w.STOP_INCOMPLETE',
  TOO_MANY_STOPS: 'aid.w.TOO_MANY_STOPS',
  DELIVERY_MISSING: 'aid.w.DELIVERY_MISSING',
  STOP_OTHER_DAY: 'aid.w.STOP_OTHER_DAY',
};
export const warningKey = (w: AiWarning): MessageKey => WARNINGS[w.code] ?? 'aid.w.other';

const FIELDS: Record<string, MessageKey> = {
  windowFrom: 'aid.f.windowFrom',
  windowTo: 'aid.f.windowTo',
  packageCount: 'aid.f.packageCount',
  grossWeightGrams: 'aid.f.grossWeightGrams',
  palletType: 'aid.f.palletType',
};
export const fieldKey = (w: AiWarning): MessageKey | null =>
  w.field ? (FIELDS[w.field] ?? null) : null;

const ERRORS: Record<string, MessageKey> = {
  NOT_PDF: 'aid.err.NOT_PDF',
  EMPTY_BODY: 'aid.err.EMPTY',
  TOO_LARGE: 'aid.err.TOO_LARGE',
  MODULE_OFF: 'aid.err.MODULE_OFF',
  AI_NOT_CONFIGURED: 'aid.err.AI_NOT_CONFIGURED',
  AI_REFUSED: 'aid.err.AI_REFUSED',
  AI_TRUNCATED: 'aid.err.AI_TRUNCATED',
  AI_UNREADABLE: 'aid.err.AI_UNREADABLE',
  AI_INPUT_REJECTED: 'aid.err.AI_INPUT_REJECTED',
  AI_BUSY: 'aid.err.AI_BUSY',
  AI_UNAVAILABLE: 'aid.err.AI_UNAVAILABLE',
  AI_DAILY_LIMIT: 'aid.err.AI_DAILY_LIMIT',
  AI_PLATFORM_LIMIT: 'aid.err.AI_PLATFORM_LIMIT',
};

/** Отказът с думи: нашите кодове по име, иначе общите думи (офлайн, 403, твърде много опити…). */
export const aiErrorKey = (e: unknown): MessageKey =>
  (e instanceof ApiError ? ERRORS[e.code] : undefined) ?? errorKey(e);
