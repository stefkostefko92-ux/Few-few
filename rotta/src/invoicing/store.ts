import { createHash } from 'node:crypto';
import type { Prisma, PrismaClient } from '@prisma/client';
import { romeDate } from '../domain/deadlines.js';
import type { FuelClass } from '../domain/fuel-class.js';
import { defaultDueDate } from '../domain/payments.js';
import { conflict, HttpError, notFound } from '../http/errors.js';
import { audit } from '../services/audit.js';
import {
  buildFatturaPA,
  fileName,
  invoiceProblems,
  progressivo,
  summarize,
  type InvoiceDoc,
} from './fatturapa.js';
import { FUEL_PENDING, fuelQuotaOf } from './fuel-quota.js';
import { fuelPreview } from './fuel-store.js';
import { isVatRegime, regimeLine, type VatRegimeKey } from './vat.js';
import { cedenteOf, cessionarioOf, invoiceInclude, type InvoiceRow } from './view.js';

/**
 * Фактурите в базата (SPEC инв. 71): промяна на черновата, издаване (номер по година, дата не преди последната, не
 * в бъдещето), записан XML. Издадената се пази от тригер в базата. Черновата от курсовете е в `create.ts`.
 */

type Tx = Prisma.TransactionClient;
type Db = PrismaClient | Tx;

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
  /** Класът за дела на горивото (SPEC инв. 90); липсващ → остава този на реда за същия курс. */
  fuelClass?: FuelClass | null;
}

export const totalsOf = (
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
  // Същото заключване като при издаването: записът чака издаването и после връща NOT_DRAFT, вместо deadlock.
  await tx.$queryRaw`SELECT 1 FROM "Invoice" WHERE "id" = ${input.id}::uuid AND "companyId" = ${input.companyId}::uuid FOR UPDATE`;
  const inv = await loadInvoice(tx, input.companyId, input.id);
  if (inv.status !== 'DRAFT') throw conflict('NOT_DRAFT');
  if (!input.lines.length) throw new HttpError(400, 'NO_LINES');
  if (input.dueDate && input.dueDate < input.issueDate) {
    throw new HttpError(400, 'DUE_BEFORE_ISSUE');
  }
  const own = new Map(
    inv.lines.flatMap((l) => (l.tripId ? [[l.tripId, l.fuelClass] as const] : [])),
  );
  const lines = input.lines.map((l, i) => {
    if (l.tripId && !own.has(l.tripId)) throw conflict('TRIP_NOT_ON_INVOICE');
    return {
      seq: i + 1,
      tripId: l.tripId ?? null,
      // Класът е само за ред с курс; липсващ в заявката → този, който редът вече има.
      fuelClass: l.tripId
        ? l.fuelClass === undefined
          ? (own.get(l.tripId) ?? null)
          : l.fuelClass
        : null,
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
  // Без падеж в черновата: по условията на клиента от датата на издаване (SPEC инв. 95).
  const dueDate = inv.dueDate?.toISOString().slice(0, 10) ?? defaultDueDate(day, inv.customer);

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

  // Основанието следва датата на фактурата (DPR 633/72 до 31.12.2026, TU IVA след това), а делът на горивото —
  // договора и стойностите на MIT към момента (SPEC инв. 90). И двете се записват в реда сега.
  const fuel = await fuelPreview(tx, inv);
  const lines = inv.lines.map((l) => {
    const f = fuel.get(l.id);
    return {
      ...l,
      ...(isVatRegime(l.regime) ? regimeLine(l.regime, day) : {}),
      fuelStatus: f?.status ?? 'NOT_REQUIRED',
      fuelClass: f?.fuelClass ?? null,
      fuelBp: f?.bp ?? null,
      fuelPeriod: f?.period ?? null,
      fuelQuotaCents: f?.quotaCents ?? null,
    };
  });
  for (const l of lines) {
    await tx.invoiceLine.update({
      where: { id: l.id },
      data: {
        legalRef: l.legalRef,
        fuelStatus: l.fuelStatus,
        fuelClass: l.fuelClass,
        fuelBp: l.fuelBp,
        fuelPeriod: l.fuelPeriod,
        fuelQuotaCents: l.fuelQuotaCents,
      },
    });
  }
  const number = (counter?.last ?? 0) + 1;
  const prog = progressivo(company.sdiSeq);
  const doc: InvoiceDoc = {
    number: `${number}/${year}`,
    date: day,
    dueDate,
    progressivo: prog,
    bollo: inv.bollo,
    splitPayment: inv.splitPayment,
    causale: inv.causale,
    paymentMethod: inv.paymentMethod,
    lines: lines.map((l) => ({ ...l, fuel: fuelQuotaOf(l) })),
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
      dueDate: dueDate ? new Date(`${dueDate}T00:00:00Z`) : null,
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
  // Делът е нужен, а не е сметнат: издаването не спира (решение на собственика от 04.12.2026), остава следа.
  const pending = lines.flatMap((l) =>
    FUEL_PENDING.has(l.fuelStatus) ? [{ seq: l.seq, status: l.fuelStatus }] : [],
  );
  if (pending.length) {
    await audit(tx, {
      companyId: input.companyId,
      action: 'invoice.fuel_pending',
      entity: 'Invoice',
      entityId: inv.id,
      actorUserId: input.userId,
      meta: { lines: pending },
    });
  }
}
