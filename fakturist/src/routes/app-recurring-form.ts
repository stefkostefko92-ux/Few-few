import type { Request, Response } from 'express';
import { prisma } from '../db.js';
import { HttpError, type OrgAccess } from '../auth/guards.js';
import { orgHasFeature } from '../billing/entitlements.js';
import { InvoiceInputSchema } from '../einvoice/index.js';
import { findRecurring, templateLines, templateOf } from '../recurring/recurring.js';
import { dueRequired } from '../recurring/due.js';
import { advance } from '../recurring/schedule.js';
import { sofiaToday } from '../time.js';

/**
 * Формата „Повтаряща се фактура“ (views/app/recurring-form.ejs): нова от издаден документ и редакция. При
 * отказ се показва със същите въведени стойности и причината — пренасочване с `?err=` би ги загубило.
 */
export interface RecurringRetry {
  body: unknown;
  err: string;
}

const iso = (date: Date | null) => (date ? date.toISOString().slice(0, 10) : '');

const FIELDS = ['name', 'frequency', 'nextRunOn', 'endOn', 'dueDays', 'sendTo'] as const;
type Values = Record<(typeof FIELDS)[number], string>;

function record(body: unknown): Record<string, unknown> {
  return typeof body === 'object' && body !== null ? (body as Record<string, unknown>) : {};
}

function entered(values: Values, retry: RecurringRetry | undefined): Values {
  if (!retry) return values;
  const body = record(retry.body);
  const out = { ...values };
  for (const field of FIELDS) {
    const value = body[field];
    if (typeof value === 'string') out[field] = value;
  }
  return out;
}

/** Въведеният текст на редовете; друг брой редове (подправена форма) → записаният текст. */
function enteredLines(
  lines: ReturnType<typeof templateLines>,
  retry: RecurringRetry | undefined,
): ReturnType<typeof templateLines> {
  const raw = record(retry?.body)['lineName'];
  const names: unknown[] = Array.isArray(raw) ? raw : raw === undefined ? [] : [raw];
  if (names.length !== lines.length) return lines;
  return lines.map((line, i) => {
    const name = names[i];
    return typeof name === 'string' ? { ...line, name } : line;
  });
}

const featureOf = (access: OrgAccess) =>
  orgHasFeature(access.organizationId, 'recurring', { viaFirmId: access.viaFirmId });

export async function renderNewRecurring(
  res: Response,
  access: OrgAccess,
  docId: string,
  retry?: RecurringRetry,
): Promise<void> {
  const [feature, doc] = await Promise.all([
    featureOf(access),
    prisma.document.findFirst({
      where: {
        id: docId,
        organizationId: access.organizationId,
        status: 'ISSUED',
        typeCode: '380',
      },
      select: { id: true, number: true, issueDate: true, dueDate: true, input: true },
    }),
  ]);
  if (!doc) throw new HttpError(404);
  const input = InvoiceInputSchema.safeParse(doc.input);
  const template = templateOf(doc.input);
  const today = sofiaToday();
  const values: Values = {
    name: input.success ? input.data.buyer.name : '',
    frequency: 'MONTHLY',
    nextRunOn: advance(today, 'MONTHLY', Number(today.slice(8, 10))),
    endOn: '',
    dueDays: doc.dueDate
      ? String(Math.round((doc.dueDate.getTime() - doc.issueDate.getTime()) / 86_400_000))
      : '',
    sendTo: input.success ? (input.data.buyer.contact?.email ?? '') : '',
  };
  res.status(retry ? 400 : 200).render('app/recurring-form', {
    orgId: access.organizationId,
    doc,
    template: null,
    lines: enteredLines(templateLines(template), retry),
    dueRequired: dueRequired(template),
    feature,
    values: entered(values, retry),
    err: retry?.err ?? '',
  });
}

export async function renderEditRecurring(
  req: Request,
  res: Response,
  access: OrgAccess,
  retry?: RecurringRetry,
): Promise<void> {
  let template;
  try {
    template = await findRecurring(access, String(req.params['id'] ?? ''));
  } catch {
    throw new HttpError(404);
  }
  const [feature, documents] = await Promise.all([
    featureOf(access),
    prisma.document.findMany({
      where: { recurringId: template.id, organizationId: access.organizationId },
      orderBy: { issueDate: 'desc' },
      take: 24,
      select: {
        id: true,
        number: true,
        issueDate: true,
        recurringPeriod: true,
        paymentState: true,
      },
    }),
  ]);
  const values: Values = {
    name: template.name,
    frequency: template.frequency,
    nextRunOn: iso(template.nextRunOn),
    endOn: iso(template.endOn),
    dueDays: template.dueDays === null ? '' : String(template.dueDays),
    sendTo: template.sendTo ?? '',
  };
  res.status(retry ? 400 : 200).render('app/recurring-form', {
    orgId: access.organizationId,
    doc: null,
    template,
    lines: enteredLines(templateLines(template.template), retry),
    dueRequired: dueRequired(template.template),
    documents,
    feature,
    values: entered(values, retry),
    err: retry?.err ?? '',
  });
}
