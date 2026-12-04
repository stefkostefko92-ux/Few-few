import { createHash } from 'node:crypto';
import type { Prisma, PrismaClient } from '@prisma/client';
import { romeDate } from '../domain/deadlines.js';
import { routeLabel } from '../domain/return-stop.js';
import { conflict, HttpError, notFound } from '../http/errors.js';
import { audit } from '../services/audit.js';
import {
  buildFatturaPA,
  fileName,
  invoiceProblems,
  progressivo,
  summarize,
  type Cedente,
  type Cessionario,
  type InvoiceDoc,
} from './fatturapa.js';
import {
  BOLLO_THRESHOLD_CENTS,
  defaultRegime,
  isVatRegime,
  regimeLine,
  type VatRegimeKey,
} from './vat.js';

/**
 * Фактурите в базата (SPEC инв. 71): чернова от курсовете, промяна на черновата, издаване (номер по година,
 * дата не преди последната, не в бъдещето), записан XML. Издадената се пази от тригер в базата.
 */

type Tx = Prisma.TransactionClient;
type Db = PrismaClient | Tx;

export const invoiceInclude = {
  lines: { orderBy: { seq: 'asc' as const } },
  customer: true,
} satisfies Prisma.InvoiceInclude;
type InvoiceRow = Prisma.InvoiceGetPayload<{ include: typeof invoiceInclude }>;
type CompanyRow = Prisma.CompanyGetPayload<object>;
type CustomerRow = Prisma.CustomerGetPayload<object>;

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

const ddmmyyyy = (d: Date): string => d.toISOString().slice(0, 10).split('-').reverse().join('/');

/** Отговорът към уеба: номерът като „7/2026“, режимът на всеки ред, какво липсва за издаване. */
export function invoiceView(inv: InvoiceRow, company: CompanyRow | null) {
  const snap = inv.snapshot as { cessionario?: { name?: string } } | null;
  const problems =
    inv.status === 'DRAFT' && company && inv.customer
      ? invoiceProblems(cedenteOf(company), cessionarioOf(inv.customer))
      : [];
  const noVat = summarize(inv.lines.map((l) => ({ ...l, description: l.description }))).noVatCents;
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
    lines: inv.lines.map((l) => ({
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
    })),
    problems,
  };
}

export async function loadInvoice(db: Db, companyId: string, id: string): Promise<InvoiceRow> {
  const inv = await db.invoice.findFirst({ where: { id, companyId }, include: invoiceInclude });
  if (!inv) throw notFound();
  return inv;
}

interface LineInput {
  tripId?: string | null;
  description: string;
  quantity: number;
  unitPriceCents: number;
  regime: VatRegimeKey;
}

const totalsOf = (
  lines: {
    quantity: number;
    unitPriceCents: number;
    vatRate: number;
    natura: string | null;
    legalRef: string | null;
  }[],
) => {
  const s = summarize(lines.map((l) => ({ ...l, description: '' })));
  return { taxableCents: s.taxableCents, vatCents: s.vatCents, totalCents: s.totalCents };
};

/** Чернова от курсовете на един възложител: всеки курс с цена, на този възложител, още не фактуриран. */
export async function createFromTrips(
  tx: Tx,
  input: {
    companyId: string;
    userId: string;
    customerId: string;
    tripIds: string[];
    issueDate?: string;
  },
): Promise<string> {
  const customer = await tx.customer.findFirst({
    where: { id: input.customerId, companyId: input.companyId },
  });
  if (!customer) throw notFound();
  const trips = await tx.trip.findMany({
    where: { id: { in: input.tripIds }, companyId: input.companyId },
    include: {
      stops: { orderBy: { seq: 'asc' }, select: { kind: true, city: true, name: true } },
      invoiceLine: true,
    },
    orderBy: [{ date: 'asc' }, { createdAt: 'asc' }],
  });
  if (trips.length !== new Set(input.tripIds).size) throw notFound();
  for (const t of trips) {
    if (t.customerId !== customer.id) throw conflict('TRIP_CUSTOMER');
    if (t.priceCents === null) throw new HttpError(422, 'TRIP_NO_PRICE');
    if (t.invoiceLine) throw conflict('TRIP_INVOICED');
  }
  const issueDate = input.issueDate ?? romeDate(new Date());
  const regime = regimeLine(defaultRegime(customer.country), issueDate);
  const lines = trips.map((t, i) => {
    // Без „Rientro in sede“ (инв. 89): маршрутът е на стоката, не на връщането на камиона.
    const route = routeLabel(t.stops);
    return {
      seq: i + 1,
      tripId: t.id,
      description: `Trasporto del ${ddmmyyyy(t.date)}:${route}${t.reference ? ` (rif. ${t.reference})` : ''}`,
      quantity: 1,
      unitPriceCents: t.priceCents ?? 0,
      ...regime,
    };
  });
  const inv = await tx.invoice.create({
    data: {
      companyId: input.companyId,
      customerId: customer.id,
      issueDate: new Date(`${issueDate}T00:00:00Z`),
      ...totalsOf(lines),
      lines: { create: lines.map((l) => ({ ...l, companyId: input.companyId })) },
    },
  });
  await audit(tx, {
    companyId: input.companyId,
    action: 'invoice.create',
    entity: 'Invoice',
    entityId: inv.id,
    actorUserId: input.userId,
    meta: { trips: trips.length },
  });
  return inv.id;
}

/** Промяна на черновата: полетата и редовете наведнъж; курсът остава само на редовете, на които вече е бил. */
export async function saveDraft(
  tx: Tx,
  input: {
    companyId: string;
    userId: string;
    id: string;
    issueDate: string;
    dueDate?: string | null;
    paymentMethod?: string | null;
    bollo?: boolean;
    splitPayment?: boolean;
    causale?: string | null;
    lines: LineInput[];
  },
): Promise<void> {
  const inv = await loadInvoice(tx, input.companyId, input.id);
  if (inv.status !== 'DRAFT') throw conflict('NOT_DRAFT');
  if (!input.lines.length) throw new HttpError(400, 'NO_LINES');
  const own = new Set(inv.lines.map((l) => l.tripId).filter(Boolean));
  const lines = input.lines.map((l, i) => {
    if (l.tripId && !own.has(l.tripId)) throw conflict('TRIP_NOT_ON_INVOICE');
    return {
      seq: i + 1,
      tripId: l.tripId ?? null,
      description: l.description,
      quantity: l.quantity,
      unitPriceCents: l.unitPriceCents,
      ...regimeLine(l.regime, input.issueDate),
      companyId: input.companyId,
    };
  });
  await tx.invoiceLine.deleteMany({ where: { invoiceId: inv.id } });
  await tx.invoice.update({
    where: { id: inv.id },
    data: {
      issueDate: new Date(`${input.issueDate}T00:00:00Z`),
      dueDate: input.dueDate ? new Date(`${input.dueDate}T00:00:00Z`) : null,
      paymentMethod: input.paymentMethod === undefined ? inv.paymentMethod : input.paymentMethod,
      bollo: input.bollo ?? inv.bollo,
      splitPayment: input.splitPayment ?? inv.splitPayment,
      causale: input.causale === undefined ? inv.causale : input.causale,
      ...totalsOf(lines),
      lines: {
        create: lines.map(({ companyId: _c, ...l }) => ({ ...l, companyId: input.companyId })),
      },
    },
  });
  await audit(tx, {
    companyId: input.companyId,
    action: 'invoice.update',
    entity: 'Invoice',
    entityId: inv.id,
    actorUserId: input.userId,
    meta: { lines: lines.length },
  });
}

/**
 * Издаване: заключва черновата, брояча за годината и фирмата (ProgressivoInvio) — в една транзакция, така че
 * паралелните издавания получават поредни номера без дупки. XML-ът и страните се записват веднъж.
 */
export async function issueInvoice(
  tx: Tx,
  input: { companyId: string; userId: string; id: string; now: Date },
): Promise<void> {
  await tx.$queryRaw`SELECT 1 FROM "Invoice" WHERE "id" = ${input.id}::uuid AND "companyId" = ${input.companyId}::uuid FOR UPDATE`;
  const inv = await loadInvoice(tx, input.companyId, input.id);
  if (inv.status !== 'DRAFT') throw conflict('NOT_DRAFT');
  if (!inv.customer)
    throw new HttpError(422, 'INVOICE_DATA', { problems: ['cessionario.missing'] });
  if (!inv.lines.length) throw new HttpError(400, 'NO_LINES');
  const day = inv.issueDate.toISOString().slice(0, 10);
  if (day > romeDate(input.now)) throw conflict('FUTURE_DATE');
  const year = Number(day.slice(0, 4));

  // Брояч за годината: редът се създава при нужда и се заключва.
  await tx.$executeRaw`INSERT INTO "InvoiceCounter" ("companyId", "year", "last") VALUES (${input.companyId}::uuid, ${year}, 0) ON CONFLICT DO NOTHING`;
  const [counter] = await tx.$queryRaw<
    { last: number }[]
  >`SELECT "last" FROM "InvoiceCounter" WHERE "companyId" = ${input.companyId}::uuid AND "year" = ${year} FOR UPDATE`;
  const latest = await tx.invoice.findFirst({
    where: { companyId: input.companyId, year, status: 'ISSUED' },
    orderBy: { issueDate: 'desc' },
    select: { issueDate: true },
  });
  if (latest && latest.issueDate.getTime() > inv.issueDate.getTime()) throw conflict('DATE_ORDER');

  const company = await tx.company.update({
    where: { id: input.companyId },
    data: { sdiSeq: { increment: 1 } },
  });
  const cedente = cedenteOf(company);
  const cessionario = cessionarioOf(inv.customer);
  const problems = invoiceProblems(cedente, cessionario);
  if (problems.length) throw new HttpError(422, 'INVOICE_DATA', { problems });

  // Основанието следва датата на фактурата (DPR 633/72 до 31.12.2026, TU IVA след това) — опреснява се сега.
  const lines = inv.lines.map((l) => ({
    ...l,
    ...(isVatRegime(l.regime) ? regimeLine(l.regime, day) : {}),
  }));
  for (const l of lines) {
    const before = inv.lines.find((x) => x.id === l.id);
    if (before && before.legalRef !== l.legalRef) {
      await tx.invoiceLine.update({ where: { id: l.id }, data: { legalRef: l.legalRef } });
    }
  }
  const number = (counter?.last ?? 0) + 1;
  const prog = progressivo(company.sdiSeq);
  const doc: InvoiceDoc = {
    number: `${number}/${year}`,
    date: day,
    dueDate: inv.dueDate?.toISOString().slice(0, 10) ?? null,
    progressivo: prog,
    bollo: inv.bollo,
    splitPayment: inv.splitPayment,
    causale: inv.causale,
    paymentMethod: inv.paymentMethod,
    lines,
  };
  const xml = buildFatturaPA(doc, cedente, cessionario);
  await tx.invoiceCounter.update({
    where: { companyId_year: { companyId: input.companyId, year } },
    data: { last: number },
  });
  await tx.invoice.update({
    where: { id: inv.id },
    data: {
      status: 'ISSUED',
      year,
      number,
      progressivo: prog,
      fileName: fileName(cedente, prog),
      xml,
      xmlSha256: createHash('sha256').update(xml).digest('hex'),
      snapshot: { cedente, cessionario } as unknown as Prisma.InputJsonValue,
      issuedAt: input.now,
      issuedById: input.userId,
    },
  });
  await audit(tx, {
    companyId: input.companyId,
    action: 'invoice.issue',
    entity: 'Invoice',
    entityId: inv.id,
    actorUserId: input.userId,
    meta: { number: doc.number },
  });
}
