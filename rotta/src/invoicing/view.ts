import type { Prisma } from '@prisma/client';
import { invoiceProblems, summarize, type Cedente, type Cessionario } from './fatturapa.js';
import { FUEL_PENDING, type FuelResult, type FuelStatus } from './fuel-quota.js';
import { BOLLO_THRESHOLD_CENTS, isVatRegime } from './vat.js';

/** Фактурата към уеба (SPEC инв. 71, 90): страните, номерът, режимът и делът на горивото на всеки ред. */

export const invoiceInclude = {
  lines: { orderBy: { seq: 'asc' as const } },
  customer: true,
} satisfies Prisma.InvoiceInclude;
export type InvoiceRow = Prisma.InvoiceGetPayload<{ include: typeof invoiceInclude }>;
type CompanyRow = Prisma.CompanyGetPayload<object>;
type CustomerRow = Prisma.CustomerGetPayload<object>;
type LineRow = InvoiceRow['lines'][number];

export const cedenteOf = (c: CompanyRow): Cedente => ({
  name: c.legalName ?? c.name,
  vatNumber: c.vatNumber,
  taxCode: c.taxCode,
  address: c.address,
  postalCode: c.postalCode,
  city: c.city,
  province: c.province,
  country: c.country,
  regimeFiscale: c.regimeFiscale,
  rea: c.reaOffice && c.reaNumber ? { office: c.reaOffice, number: c.reaNumber } : null,
  iban: c.iban,
});

export const cessionarioOf = (c: CustomerRow): Cessionario => ({
  name: c.name,
  vatNumber: c.vatNumber,
  taxCode: c.taxCode,
  address: c.address,
  postalCode: c.postalCode,
  city: c.city,
  province: c.province,
  country: c.country,
  sdiCode: c.sdiCode,
  pec: c.pec,
});

/** Записаното при издаването; редовете отпреди М30 нямат статус → `null`. */
const storedFuel = (l: LineRow): FuelResult | null =>
  l.fuelStatus
    ? {
        status: l.fuelStatus,
        fuelClass: l.fuelClass,
        bp: l.fuelBp,
        period: l.fuelPeriod,
        quotaCents: l.fuelQuotaCents,
      }
    : null;

/**
 * Отговорът към уеба: номерът като „7/2026“, режимът на всеки ред, какво липсва за издаване. Делът на горивото —
 * записаният за издадената, сметнатият сега (`preview`) за черновата.
 */
export function invoiceView(
  inv: InvoiceRow,
  company: CompanyRow | null,
  preview?: ReadonlyMap<string, FuelResult>,
) {
  const snap = inv.snapshot as { cessionario?: { name?: string } } | null;
  const problems =
    inv.status === 'DRAFT' && company && inv.customer
      ? invoiceProblems(cedenteOf(company), cessionarioOf(inv.customer))
      : [];
  const noVat = summarize(inv.lines.map((l) => ({ ...l, description: l.description }))).noVatCents;
  const fuelOfLine = (l: LineRow): FuelResult | null =>
    inv.status === 'ISSUED' ? storedFuel(l) : (preview?.get(l.id) ?? null);
  const lines = inv.lines.map((l) => ({
    id: l.id,
    seq: l.seq,
    tripId: l.tripId,
    description: l.description,
    quantity: l.quantity,
    unitPriceCents: l.unitPriceCents,
    vatRate: l.vatRate,
    natura: l.natura,
    legalRef: l.legalRef,
    regime: isVatRegime(l.regime) ? l.regime : null,
    fuelClass: l.fuelClass,
    fuel: fuelOfLine(l),
  }));
  const pending = (s: FuelStatus | undefined): boolean => !!s && FUEL_PENDING.has(s);
  return {
    id: inv.id,
    status: inv.status,
    number: inv.number && inv.year ? `${inv.number}/${inv.year}` : null,
    issueDate: inv.issueDate.toISOString().slice(0, 10),
    dueDate: inv.dueDate?.toISOString().slice(0, 10) ?? null,
    paymentMethod: inv.paymentMethod,
    bollo: inv.bollo,
    splitPayment: inv.splitPayment,
    bolloSuggested: noVat > BOLLO_THRESHOLD_CENTS,
    causale: inv.causale,
    taxableCents: inv.taxableCents,
    vatCents: inv.vatCents,
    totalCents: inv.totalCents,
    customer: inv.customer
      ? { id: inv.customer.id, name: snap?.cessionario?.name ?? inv.customer.name }
      : { id: null, name: snap?.cessionario?.name ?? '—' },
    fileName: inv.fileName,
    issuedAt: inv.issuedAt?.toISOString() ?? null,
    sentAt: inv.sentAt?.toISOString() ?? null,
    paidAt: inv.paidAt?.toISOString() ?? null,
    lines,
    fuelPending: lines.some((l) => pending(l.fuel?.status)),
    problems,
  };
}
