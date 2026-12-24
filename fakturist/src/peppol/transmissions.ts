import { randomUUID } from 'node:crypto';
import type { Prisma } from '@prisma/client';
import { prisma } from '../db.js';
import { audit } from '../audit.js';
import { MINUTE } from '../time.js';
import { AccessPointError, type AccessPoint } from './access-point.js';
import { PeppolError } from './participants.js';
import { peppolAllowed } from './settings.js';
import { AP_ANNULLED, AP_NO_UBL, GENERIC_ERROR, UNKNOWN_ERROR } from '../system-text.js';

/**
 * Изпращането през Peppol (SPEC 58): ред в транзакцията на издаването → работникът го взема с условен
 * запис (заемане за 10 мин), качва UBL-а с нашия UUID (повторение → „вече прието“) и записва резултата.
 * Временна грешка → нов опит след 2^n минути (до 6 ч), до 8 опита; постоянна → FAILED. Окончателният
 * статус (изпратено / нов опит / грешка) идва от известията на точката за достъп.
 */
export const MAX_ATTEMPTS = 8;
const LEASE_MS = 10 * MINUTE;

interface QueueInput {
  organizationId: string;
  documentId: string;
  receiverPartyId: string;
  actorId: string | null;
}

async function activeParticipant(tx: Prisma.TransactionClient, organizationId: string) {
  const participant = await tx.peppolParticipant.findUnique({
    where: { organizationId },
    select: { partyId: true, status: true },
  });
  if (participant?.status !== 'ACTIVE') throw new PeppolError('notActive');
  if (!(await peppolAllowed(organizationId, { db: tx }))) throw new PeppolError('notAvailable');
  return participant;
}

async function auditQueued(tx: Prisma.TransactionClient, input: QueueInput): Promise<void> {
  await audit(tx, {
    actorId: input.actorId,
    organizationId: input.organizationId,
    action: 'peppol.queued',
    targetType: 'Document',
    targetId: input.documentId,
    details: { receiver: input.receiverPartyId },
  });
}

export async function queueTransmission(
  tx: Prisma.TransactionClient,
  input: QueueInput,
): Promise<void> {
  const participant = await activeParticipant(tx, input.organizationId);
  await tx.peppolTransmission.create({
    data: {
      organizationId: input.organizationId,
      documentId: input.documentId,
      senderPartyId: participant.partyId,
      receiverPartyId: input.receiverPartyId,
      providerDocumentId: randomUUID(),
      createdById: input.actorId,
    },
  });
  await auditQueued(tx, input);
}

/**
 * „Опитай пак“ за неуспешно изпращане; false — редът вече не е неуспешен. Номерът пред доставчика остава,
 * когато опитите са се изчерпали без отговор — той може да е приел документа и новият номер би го доставил
 * втори път („409 = вече прието“). След отказ или грешка при доставката старият номер е изхабен.
 */
export async function requeueFailed(
  tx: Prisma.TransactionClient,
  input: QueueInput,
): Promise<boolean> {
  const row = await tx.peppolTransmission.findFirst({
    where: { documentId: input.documentId, organizationId: input.organizationId, status: 'FAILED' },
    select: { id: true, attempts: true, providerDocumentId: true },
  });
  if (!row) return false;
  const participant = await activeParticipant(tx, input.organizationId);
  const refused = await tx.peppolEvent.count({
    where: { documentId: row.providerDocumentId, topic: 'InvoiceSentError' },
  });
  const keep = row.attempts >= MAX_ATTEMPTS && refused === 0;
  const updated = await tx.peppolTransmission.updateMany({
    where: { id: row.id, status: 'FAILED', providerDocumentId: row.providerDocumentId },
    data: {
      status: 'QUEUED',
      attempts: 0,
      nextAttemptAt: new Date(),
      lastError: null,
      sentAt: null,
      failedAt: null,
      senderPartyId: participant.partyId,
      receiverPartyId: input.receiverPartyId,
      ...(keep ? {} : { providerDocumentId: randomUUID() }),
    },
  });
  if (updated.count !== 1) return false;
  await auditQueued(tx, input);
  return true;
}

/** Колко чака ред на фирма, на която Peppol не е разрешен към момента (план, флаг, проба). */
const PARKED_MS = 60 * MINUTE;

function backoff(attempts: number): number {
  return Math.min(2 ** attempts * MINUTE, 6 * 60 * MINUTE);
}

/** Праща чакащите; връща колко са приети от точката за достъп. */
export async function sendDueTransmissions(
  ap: AccessPoint | null,
  now = new Date(),
  limit = 20,
): Promise<number> {
  if (!ap) return 0;
  const due = await prisma.peppolTransmission.findMany({
    // Прекратена или изтрита фирма не чака изобщо (редовете ѝ се трият след срока).
    where: {
      status: 'QUEUED',
      nextAttemptAt: { lte: now },
      organization: { terminatedAt: null, deletedAt: null },
    },
    orderBy: { nextAttemptAt: 'asc' },
    take: limit,
    select: { id: true, attempts: true, organizationId: true },
  });
  let accepted = 0;
  for (const row of due) {
    // Изключена функция (флаг, план, краят на пробата) — редът чака, нищо не тръгва към доставчика. Чака
    // назад в опашката (час): иначе 20 такива реда отпред запушват изпращането за всички (Кодаджията,
    // 16.11.2026; както при напомнянията — неподходящ ред не запушва опашката).
    if (!(await peppolAllowed(row.organizationId))) {
      await prisma.peppolTransmission.updateMany({
        where: { id: row.id, status: 'QUEUED', attempts: row.attempts },
        data: { nextAttemptAt: new Date(now.getTime() + PARKED_MS) },
      });
      continue;
    }
    // Заемане: само един процес взема реда (броят опити трябва да е същият).
    const claimed = await prisma.peppolTransmission.updateMany({
      where: { id: row.id, status: 'QUEUED', attempts: row.attempts },
      data: { attempts: { increment: 1 }, nextAttemptAt: new Date(now.getTime() + LEASE_MS) },
    });
    if (claimed.count !== 1) continue;
    const item = await prisma.peppolTransmission.findUniqueOrThrow({
      where: { id: row.id },
      include: { document: { select: { ublXml: true, status: true } } },
    });
    try {
      // Анулиран, докато е чакал: получателят не бива да получи документ, който вече не важи.
      if (item.document.status !== 'ISSUED') throw new AccessPointError('rejected', AP_ANNULLED);
      if (!item.document.ublXml) throw new AccessPointError('rejected', AP_NO_UBL);
      await ap.send({
        senderPartyId: item.senderPartyId,
        documentId: item.providerDocumentId,
        ubl: item.document.ublXml,
      });
      // Само ако редът още е наш (QUEUED): известие, дошло докато заявката тече, печели.
      await prisma.peppolTransmission.updateMany({
        where: { id: item.id, status: 'QUEUED' },
        data: { status: 'ACCEPTED', lastError: null },
      });
      accepted += 1;
    } catch (error) {
      const retry =
        error instanceof AccessPointError ? error.retryable : true; /* неочаквано — пак */
      const message = error instanceof Error ? error.message.slice(0, 500) : UNKNOWN_ERROR;
      const exhausted = item.attempts >= MAX_ATTEMPTS;
      await prisma.peppolTransmission.updateMany({
        where: { id: item.id, status: 'QUEUED' },
        data:
          retry && !exhausted
            ? {
                status: 'QUEUED',
                lastError: message,
                nextAttemptAt: new Date(now.getTime() + backoff(item.attempts)),
              }
            : { status: 'FAILED', lastError: message },
      });
    }
  }
  return accepted;
}

/**
 * Статусът от известие на точката за достъп; непознат документ — false. Подписът удостоверява само
 * `partyId` на известието, затова документът се търси само сред изпращанията на този подател.
 */
export async function applyTransmissionEvent(input: {
  topic: 'InvoiceSent' | 'InvoiceSentRetry' | 'InvoiceSentError';
  partyId: string;
  providerDocumentId: string;
  message: string | null;
  /** Часът на събитието при доставчика (`sentOn`), не на получаването. */
  at: Date;
}): Promise<boolean> {
  const row = await prisma.peppolTransmission.findFirst({
    where: { providerDocumentId: input.providerDocumentId, senderPartyId: input.partyId },
    select: { id: true, organizationId: true, documentId: true },
  });
  if (!row) return false;
  const message = input.message?.slice(0, 500) ?? null;
  // Известията идват и в друг ред: „нов опит“ не връща окончателно състояние, а между доставка и грешка важи
  // по-новото. Условието е в самия запис — две едновременни известия не се презаписват.
  const change: Prisma.PeppolTransmissionUpdateManyArgs =
    input.topic === 'InvoiceSent'
      ? {
          where: {
            // Повторна по-нова доставка мести часа ѝ: иначе закъсняла грешка между двете би я отменила.
            AND: [
              {
                OR: [{ status: { not: 'SENT' } }, { sentAt: null }, { sentAt: { lt: input.at } }],
              },
              { OR: [{ failedAt: null }, { failedAt: { lte: input.at } }] },
            ],
          },
          data: { status: 'SENT', sentAt: input.at, failedAt: null, lastError: null },
        }
      : input.topic === 'InvoiceSentRetry'
        ? {
            where: { status: { in: ['QUEUED', 'ACCEPTED', 'RETRYING'] } },
            data: { status: 'RETRYING', lastError: message },
          }
        : {
            where: {
              AND: [
                {
                  OR: [
                    { status: { not: 'SENT' } },
                    { sentAt: null },
                    { sentAt: { lte: input.at } },
                  ],
                },
                { OR: [{ failedAt: null }, { failedAt: { lte: input.at } }] },
              ],
            },
            data: { status: 'FAILED', failedAt: input.at, lastError: message ?? GENERIC_ERROR },
          };
  await prisma.$transaction(async (tx) => {
    const updated = await tx.peppolTransmission.updateMany({
      where: { ...change.where, id: row.id, providerDocumentId: input.providerDocumentId },
      data: change.data,
    });
    if (updated.count === 0) return;
    await audit(tx, {
      actorId: null,
      organizationId: row.organizationId,
      action: `peppol.${input.topic}`,
      targetType: 'Document',
      targetId: row.documentId,
    });
  });
  return true;
}
