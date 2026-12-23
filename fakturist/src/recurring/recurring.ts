import { z } from 'zod';
import type { Prisma } from '@prisma/client';
import { prisma } from '../db.js';
import { audit } from '../audit.js';
import type { OrgAccess } from '../auth/guards.js';
import { orgHasFeature } from '../billing/entitlements.js';
import { InvoiceInputSchema } from '../einvoice/index.js';
import { sofiaToday } from '../time.js';
import { fillPeriod, isIsoDate } from './schedule.js';
import { dueRequired } from './due.js';
import { ADVANCE_LINE_PREFIX } from '../documents/references.js';

/**
 * Повтарящи се фактури (SPEC 51): шаблонът се прави от издадена фактура (380) — получателят, редовете,
 * бележките и плащането ѝ; номерът, датите и доставчикът се слагат при всяко издаване. Само с плана
 * (`recurring`), само с правото да издава. Работникът е в `run.ts`.
 */
export class RecurringError extends Error {
  constructor(
    readonly code:
      | 'feature'
      | 'notInvoice'
      | 'notFound'
      | 'invalid'
      | 'dueRequired'
      | 'state'
      | 'frequencyLocked'
      | 'limit',
  ) {
    super(code);
  }
}

/** Таван на неприключените шаблони на фирма (злоупотреба с писмата навън). */
export const MAX_OPEN_TEMPLATES = 100;

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const optional = <T extends z.ZodType>(schema: T) =>
  z.union([z.literal('').transform(() => undefined), schema]).optional();

/**
 * Наименованието на ред е до 200 знака в издадения документ (BT-153) — мери се след замяната на „{период}“ с
 * най-дългото име на период, иначе шаблонът се записва, а издаването му пада.
 */
const LONGEST_PERIOD = 'III тримесечие 2026';
const lineName = z
  .string()
  .trim()
  .min(1)
  .refine((value) => fillPeriod(value, LONGEST_PERIOD).length <= 200);

export const RecurringFormSchema = z.object({
  name: z.string().trim().min(1).max(120),
  frequency: z.enum(['MONTHLY', 'QUARTERLY', 'YEARLY']),
  nextRunOn: isoDate,
  endOn: optional(isoDate),
  dueDays: optional(z.coerce.number().int().min(0).max(365)),
  sendTo: optional(z.string().trim().toLowerCase().email().max(200)),
  // Текстът на всеки ред (за „{период}“); броят и редът на редовете са от документа.
  lineName: z
    .union([z.string(), z.array(z.string())])
    .optional()
    .transform((value) =>
      value === undefined ? undefined : Array.isArray(value) ? value : [value],
    )
    .pipe(z.array(lineName).max(200).optional()),
});
export type RecurringForm = z.infer<typeof RecurringFormSchema>;

/**
 * Проверка на датите спрямо днес: следващото издаване не е в миналото (освен ако е записаното — шаблон на пауза се
 * поправя, без да си сменя деня), краят е след него.
 */
function checkDates(form: RecurringForm, today: string, saved?: string): void {
  if (!isIsoDate(form.nextRunOn) || (form.nextRunOn < today && form.nextRunOn !== saved)) {
    throw new RecurringError('invalid');
  }
  if (form.endOn && (!isIsoDate(form.endOn) || form.endOn < form.nextRunOn)) {
    throw new RecurringError('invalid');
  }
}

/**
 * Входът на фактурата без номер, дати, доставчик и предплатено — шаблонът. Без курса към еврото (той е
 * на ЕЦБ към деня на данъчното събитие — чл. 26, ал. 6 ЗДДС; фактура във валута с остарял курс е грешна,
 * затова без курс тя спира с „rejected“ и се издава ръчно), без датата на доставка и без периода на
 * фактуриране (те са на изходната фактура); адресът на доставка остава.
 */
export function templateOf(input: unknown): Prisma.InputJsonValue {
  const parsed = InvoiceInputSchema.parse(input);
  const {
    number: _number,
    seller: _seller,
    issueDate: _issue,
    taxPointDate: _taxPoint,
    dueDate: _due,
    prepaidAmount: _prepaid,
    eurExchangeRate: _rate,
    invoicingPeriod: _period,
    delivery,
    ...rest
  } = parsed;
  return {
    ...rest,
    // Приспаднатият аванс е на изходната фактура — не се повтаря всеки период (src/documents/advance.ts).
    lines: rest.lines.filter(
      (line) => !(line.quantity.startsWith('-') && line.name.startsWith(ADVANCE_LINE_PREFIX)),
    ),
    ...(delivery?.address ? { delivery: { address: delivery.address } } : {}),
    precedingInvoices: [],
  } as unknown as Prisma.InputJsonValue;
}

/** Редовете на шаблона за формата. */
export function templateLines(template: unknown): Array<{ name: string; quantity: string }> {
  const lines = (template as { lines?: unknown }).lines;
  if (!Array.isArray(lines)) return [];
  return lines.map((line: unknown) => {
    const l = line as { name?: unknown; quantity?: unknown };
    return {
      name: typeof l.name === 'string' ? l.name : '',
      quantity: typeof l.quantity === 'string' ? l.quantity : '',
    };
  });
}

/** Новият текст на редовете — само ако са толкова, колкото в шаблона. */
function withLineNames(template: Prisma.InputJsonValue, names: string[] | undefined) {
  if (!names) return template;
  const value = template as { lines?: Array<Record<string, unknown>> };
  if (!Array.isArray(value.lines) || value.lines.length !== names.length) {
    throw new RecurringError('invalid');
  }
  return {
    ...value,
    lines: value.lines.map((line, i) => ({ ...line, name: names[i] })),
  } as Prisma.InputJsonValue;
}

export async function createRecurring(
  access: OrgAccess,
  actorId: string,
  documentId: string,
  form: RecurringForm,
  today = sofiaToday(),
): Promise<string> {
  if (!(await orgHasFeature(access.organizationId, 'recurring', { viaFirmId: access.viaFirmId }))) {
    throw new RecurringError('feature');
  }
  checkDates(form, today);
  const doc = await prisma.document.findFirst({
    where: {
      id: documentId,
      organizationId: access.organizationId,
      status: 'ISSUED',
      cancelledAt: null,
      typeCode: '380',
      seriesId: { not: null },
    },
    select: { id: true, input: true, seriesId: true, number: true, pdfLanguage: true },
  });
  if (!doc?.seriesId) throw new RecurringError('notInvoice');
  const template = withLineNames(templateOf(doc.input), form.lineName);
  if (form.dueDays === undefined && dueRequired(template)) throw new RecurringError('dueRequired');
  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`
      SELECT "id" FROM "Organization" WHERE "id" = ${access.organizationId} FOR NO KEY UPDATE`;
    const open = await tx.recurringInvoice.count({
      where: { organizationId: access.organizationId, status: { not: 'ENDED' } },
    });
    if (open >= MAX_OPEN_TEMPLATES) throw new RecurringError('limit');
    const created = await tx.recurringInvoice.create({
      data: {
        organizationId: access.organizationId,
        seriesId: doc.seriesId!,
        sourceDocumentId: doc.id,
        name: form.name,
        template,
        frequency: form.frequency,
        anchorDay: Number(form.nextRunOn.slice(8, 10)),
        nextRunOn: new Date(`${form.nextRunOn}T00:00:00Z`),
        endOn: form.endOn ? new Date(`${form.endOn}T00:00:00Z`) : null,
        dueDays: form.dueDays ?? null,
        sendTo: form.sendTo ?? null,
        pdfLanguage: doc.pdfLanguage,
        createdById: actorId,
        viaFirmId: access.viaFirmId,
      },
      select: { id: true },
    });
    await audit(tx, {
      actorId,
      organizationId: access.organizationId,
      action: 'recurring.created',
      targetType: 'RecurringInvoice',
      targetId: created.id,
      details: { frequency: form.frequency, from: doc.number, viaFirmId: access.viaFirmId },
    });
    return created.id;
  });
}

/** Шаблонът на фирмата (и по пълномощно — само създадените от същата кантора). */
export async function findRecurring(access: OrgAccess, id: string) {
  const found = await prisma.recurringInvoice.findFirst({
    where: {
      id,
      organizationId: access.organizationId,
      ...(access.viaFirmId ? { viaFirmId: access.viaFirmId } : {}),
    },
  });
  if (!found) throw new RecurringError('notFound');
  return found;
}

export async function updateRecurring(
  access: OrgAccess,
  actorId: string,
  id: string,
  form: RecurringForm,
  today = sofiaToday(),
): Promise<void> {
  const current = await findRecurring(access, id);
  if (current.status === 'ENDED') throw new RecurringError('state');
  const saved = current.nextRunOn.toISOString().slice(0, 10);
  checkDates(form, today, saved);
  // Ключът на периода зависи от честотата („2026-11“ срещу „2026-Q4“): смяна след издаване би
  // фактурирала същия месец втори път. Друга честота — нов шаблон.
  if (current.lastIssuedOn && form.frequency !== current.frequency) {
    throw new RecurringError('frequencyLocked');
  }
  if (form.dueDays === undefined && dueRequired(current.template)) {
    throw new RecurringError('dueRequired');
  }
  await prisma.$transaction(async (tx) => {
    await tx.recurringInvoice.update({
      where: { id: current.id },
      data: {
        name: form.name,
        template: withLineNames(current.template as Prisma.InputJsonValue, form.lineName),
        frequency: form.frequency,
        // Нова котва само при сменена дата: 28.02 на шаблон за 31-во пак е 31-во (одит 2, №3).
        anchorDay:
          form.nextRunOn === saved ? current.anchorDay : Number(form.nextRunOn.slice(8, 10)),
        nextRunOn: new Date(`${form.nextRunOn}T00:00:00Z`),
        endOn: form.endOn ? new Date(`${form.endOn}T00:00:00Z`) : null,
        dueDays: form.dueDays ?? null,
        sendTo: form.sendTo ?? null,
      },
    });
    await audit(tx, {
      actorId,
      organizationId: access.organizationId,
      action: 'recurring.updated',
      targetType: 'RecurringInvoice',
      targetId: current.id,
      details: { frequency: form.frequency },
    });
  });
}
