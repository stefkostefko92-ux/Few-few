import type { PrismaClient } from '@prisma/client';
import type { AppConfig } from '../config.js';
import { enqueue } from '../jobs/queue.js';
import type { Mailer } from '../mail/brevo.js';
import { audit } from './audit.js';
import { renderPod } from './pod.js';

/**
 * POD по имейл до клиента (SPEC инв. 56). Задачата решава сама: праща ли се, чака ли още доказателства,
 * или вече е пратено. Адресът не се пише нито в одита, нито в логовете.
 */

const WAIT_STEP_MS = 10 * 60_000;
const WAIT_MAX_MS = 6 * 3_600_000;
/** Наш таван за прикачения файл; снимките в PDF-а са JPEG, така че обикновено е под 2 MiB. */
const MAX_POD_BYTES = 8 * 1024 * 1024;

export interface PodEmailJob {
  stopId: string;
  companyId: string;
  /** Повторно пращане от офиса: и при вече пратен POD. */
  force?: boolean;
}

export type PodEmailResult = 'SENT' | 'WAITING' | 'SKIPPED';

const day = (d: Date): string =>
  new Intl.DateTimeFormat('it-IT', {
    timeZone: 'Europe/Rome',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).format(d);

export async function sendPodEmail(
  db: PrismaClient,
  config: AppConfig,
  mailer: Mailer,
  job: PodEmailJob,
  now: Date,
): Promise<PodEmailResult> {
  const stop = await db.stop.findFirst({
    where: { id: job.stopId, companyId: job.companyId },
    include: {
      customer: { select: { email: true, podEmail: true } },
      trip: { select: { company: { select: { name: true } } } },
      _count: { select: { attachments: { where: { kind: { not: 'LEGAL_BASIS' } } } } },
    },
  });
  if (!stop || stop.status !== 'DONE' || !stop.completedAt) return 'SKIPPED';
  if (stop.podEmailedAt && !job.force) return 'SKIPPED';
  const to = stop.customer?.podEmail || job.force ? stop.customer?.email : null;
  if (!to) return 'SKIPPED';

  // Снимките и подписът тръгват от телефона отделно от „Доставено“: изчакваме ги, но не безкрай.
  const waiting =
    !job.force &&
    stop.proofsExpected !== null &&
    stop._count.attachments < stop.proofsExpected &&
    now.getTime() - stop.completedAt.getTime() < WAIT_MAX_MS;
  if (waiting) {
    await enqueue(
      db,
      'POD_EMAIL',
      { stopId: stop.id, companyId: stop.companyId },
      new Date(now.getTime() + WAIT_STEP_MS),
    );
    return 'WAITING';
  }

  const pdf = await renderPod(db, config, stop.companyId, stop.id);
  if (!pdf) return 'SKIPPED';
  if (pdf.length > MAX_POD_BYTES) throw new Error('POD_TOO_LARGE');
  const company = stop.trip.company.name;
  const date = day(stop.completedAt);
  const sends = await db.auditLog.count({
    where: { companyId: stop.companyId, action: 'pod.email', entityId: stop.id },
  });
  await mailer.send({
    to,
    fromName: `${company} via Rotta`.slice(0, 70),
    subject: `Prova di consegna — ${company} — ${stop.name}, ${date}`,
    text: [
      'Buongiorno,',
      '',
      `in allegato la prova di consegna di ${company} per ${stop.name}, ${stop.address}, del ${date}.`,
      '',
      `Il messaggio è inviato automaticamente da Rotta per conto di ${company}.`,
    ].join('\n'),
    attachments: [
      { name: `POD-${date.replaceAll('/', '-')}-${stop.id.slice(0, 8)}.pdf`, content: pdf },
    ],
    // Повтор на задачата след грешка в базата не праща второ писмо; повторното от офиса е ново.
    idempotencyKey: `pod-${stop.id}-${sends}`,
  });
  await db.$transaction(async (tx) => {
    await tx.stop.update({ where: { id: stop.id }, data: { podEmailedAt: now } });
    await audit(tx, {
      companyId: stop.companyId,
      action: 'pod.email',
      entity: 'Stop',
      entityId: stop.id,
      meta: { customerId: stop.customerId, again: Boolean(stop.podEmailedAt) },
    });
  });
  return 'SENT';
}
