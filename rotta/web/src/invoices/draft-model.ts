import type { DraftInput, Fuel, FuelClass, Invoice, Regime } from '@/api/invoices';
import type { MessageKey } from '@/i18n/it';
import { centsToInput, parseEuroToCents } from '@/lib/format';

/** Черновата на фактура като полета във формата (SPEC инв. 71): текст, докато не се запише. */
export interface LineDraft {
  key: string;
  tripId: string | null;
  description: string;
  quantity: string;
  price: string;
  regime: Regime;
  /** Класът на MIT за дела на горивото; само на ред с курс (SPEC инв. 90). */
  fuelClass: FuelClass | null;
  /** Делът, сметнат от сървъра при последния запис; `null`, след като класът е сменен тук. */
  fuel: Fuel | null;
}

export interface HeadDraft {
  issueDate: string;
  dueDate: string;
  paymentMethod: string;
  bollo: boolean;
  splitPayment: boolean;
  causale: string;
}

/** The same bound as the server (`routes/invoices.ts`). */
const MAX_QUANTITY = 100_000;

let n = 0;
const nextKey = () => `l${++n}`;

export const lineOf = (l: Invoice['lines'][number]): LineDraft => ({
  key: nextKey(),
  tripId: l.tripId,
  description: l.description,
  quantity: String(l.quantity),
  price: centsToInput(l.unitPriceCents),
  regime: l.regime ?? 'IVA22',
  fuelClass: l.fuelClass,
  fuel: l.fuel,
});

export const emptyLine = (regime: Regime): LineDraft => ({
  key: nextKey(),
  tripId: null,
  description: '',
  quantity: '1',
  price: '',
  regime,
  fuelClass: null,
  fuel: null,
});

export const headOf = (inv: Invoice): HeadDraft => ({
  issueDate: inv.issueDate,
  dueDate: inv.dueDate ?? '',
  paymentMethod: inv.paymentMethod ?? '',
  bollo: inv.bollo,
  splitPayment: inv.splitPayment,
  causale: inv.causale ?? '',
});

export const ERR: Record<string, MessageKey> = {
  DATE_ORDER: 'invoice.err.DATE_ORDER',
  DUE_BEFORE_ISSUE: 'invoice.err.DUE_BEFORE_ISSUE',
  FUTURE_DATE: 'invoice.err.FUTURE_DATE',
  INVOICE_DATA: 'invoice.err.INVOICE_DATA',
  NOT_DRAFT: 'invoice.err.NOT_DRAFT',
  /** Ours, before sending: a line is incomplete and its fields say what is missing. */
  LINES: 'invoice.err.lines',
};

const quantityOf = (s: string): number | null => {
  const q = /^\d{1,6}$/.test(s.trim()) ? Number(s.trim()) : NaN;
  return Number.isInteger(q) && q >= 1 && q <= MAX_QUANTITY ? q : null;
};

/** What is wrong with one line, field by field; empty when the line can be sent. */
export function lineProblems(
  l: LineDraft,
): Partial<Record<'description' | 'quantity' | 'price', MessageKey>> {
  return {
    ...(l.description.trim() ? {} : { description: 'invoice.err.description' }),
    ...(quantityOf(l.quantity) === null ? { quantity: 'invoice.err.quantity' } : {}),
    ...(parseEuroToCents(l.price) === null ? { price: 'invoice.err.price' } : {}),
  };
}

/** The body for PUT /invoices/:id, or null while a line is incomplete. */
export function toInput(f: HeadDraft, lines: LineDraft[]): DraftInput | null {
  if (!lines.length || lines.some((l) => Object.keys(lineProblems(l)).length > 0)) return null;
  return {
    issueDate: f.issueDate,
    dueDate: f.dueDate || null,
    paymentMethod: f.paymentMethod || null,
    bollo: f.bollo,
    splitPayment: f.splitPayment,
    causale: f.causale.trim() || null,
    lines: lines.map((l) => ({
      tripId: l.tripId,
      description: l.description.trim(),
      quantity: quantityOf(l.quantity) ?? 1,
      unitPriceCents: parseEuroToCents(l.price) ?? 0,
      regime: l.regime,
      fuelClass: l.tripId ? l.fuelClass : null,
    })),
  };
}
