import { z } from 'zod';
import { config } from '../config.js';
import { prisma } from '../db.js';
import { BRAND } from '../brand.js';
import { errorMessage, logger } from '../logger.js';
import { documentPdf } from '../documents/render.js';
import { bgAmount } from '../documents/pdf.js';
import { fromCents } from '../einvoice/decimal.js';
import { decryptInviteToken } from '../auth/keys.js';
import { inboxReceivedMail, ownershipReviewMail, transferInviteMail } from './templates.js';
import { mailSender, type MailMessage, type SendMail } from './mailer.js';
import { ACCOUNT_MAILS, composeAccountMail, composeLockedMail } from './account-mail.js';
import { composeMemberInviteMail } from './member-mail.js';
import { composeAnnulledMail } from './annul-mail.js';
import { composeDocumentSentMail, composeReminderMail } from './document-mail.js';
import { composeProformaSentMail } from '../proforma/mail.js';
import { composeMasterMail, MASTER_MAIL_KINDS } from './master-mail.js';
import { composeHandoverMail, HANDOVER_MAIL_KINDS } from './handover-mail.js';
import { composeOrgMail, ORG_MAIL_KINDS } from './org-mail.js';
import { composeVerificationMail, VERIFICATION_MAIL_KINDS } from './verification-mail.js';
import { DAY, MINUTE } from '../time.js';
import { RETENTION } from '../maintenance.js';
import { legalPath } from '../legal/documents.js';
import { mailSignature, recipientLocale } from './locale.js';
import type { Locale } from '../i18n.js';

/** Опитите на едно писмо; паузата расте: 1, 5, 15, 60, 240 минути. */
export const MAX_ATTEMPTS = 6;
const BACKOFF_MIN = [1, 5, 15, 60, 240, 240];

const TITLES: Record<Locale, Record<string, string>> = {
  bg: {
    '380': 'Фактура',
    '381': 'Кредитно известие',
    '383': 'Дебитно известие',
    '384': 'Коригираща фактура',
    '386': 'Авансова фактура',
    '389': 'Самофактура',
  },
  en: {
    '380': 'Invoice',
    '381': 'Credit note',
    '383': 'Debit note',
    '384': 'Corrected invoice',
    '386': 'Prepayment invoice',
    '389': 'Self-billed invoice',
  },
};

/** Датата на документа (без часова зона — денят в нея): „12.11.2026“ / „12/11/2026“. */
function docDate(date: Date, locale: Locale): string {
  const iso = date.toISOString().slice(0, 10);
  const [y, m, d] = iso.split('-');
  return locale === 'bg' ? `${d}.${m}.${y}` : `${d}/${m}/${y}`;
}

const InboxPayload = z.object({ inboxEntryId: z.string().min(1) });

/** Писмото за нов документ в шкафчето: текст + PDF + UBL XML. */
async function composeInboxMail(toEmail: string, payload: unknown): Promise<MailMessage> {
  const { inboxEntryId } = InboxPayload.parse(payload);
  const entry = await prisma.inboxEntry.findUniqueOrThrow({
    where: { id: inboxEntryId },
    include: {
      senderOrg: { select: { legalName: true, eik: true, verifiedAt: true } },
      recipientOrg: { select: { legalName: true } },
      document: {
        select: {
          organizationId: true,
          number: true,
          typeCode: true,
          issueDate: true,
          dueDate: true,
          payableCents: true,
          currency: true,
          input: true,
          chainIndex: true,
          sha256: true,
          inputSha256: true,
          ublXml: true,
          firm: { select: { legalName: true } },
          mandateRef: true,
          mandate: { select: { documentRef: true } },
        },
      },
    },
  });
  const doc = entry.document;
  const number = doc.number ?? '';
  const locale = await recipientLocale(toEmail);
  const signature = await mailSignature(locale);
  const amount = fromCents(doc.payableCents);
  const mail = inboxReceivedMail({
    locale,
    senderName: entry.senderOrg.legalName,
    senderEik: entry.senderOrg.eik,
    senderVerified: entry.senderOrg.verifiedAt !== null,
    recipientName: entry.recipientOrg.legalName,
    documentTitle: TITLES[locale][doc.typeCode] ?? (locale === 'bg' ? 'Документ' : 'Document'),
    number,
    issueDate: docDate(doc.issueDate, locale),
    dueDate: doc.dueDate ? docDate(doc.dueDate, locale) : null,
    amount: `${locale === 'bg' ? bgAmount(amount) : amount} ${doc.currency}`,
    link: `${config().PUBLIC_BASE_URL}/app/o/${entry.recipientOrgId}/shkafche/${entry.id}`,
    signature,
    domain: BRAND.signatureDomain,
  });
  return {
    to: toEmail,
    ...mail,
    attachments: [
      {
        filename: `${number}.pdf`,
        content: await documentPdf(doc),
        contentType: 'application/pdf',
      },
      { filename: `${number}-ubl.xml`, content: doc.ublXml ?? '', contentType: 'application/xml' },
    ],
  };
}

const InvitePayload = z.object({ inviteId: z.string().min(1), tokenEnc: z.string().min(1) });

/** Поканата за прехвърляне на фирма: връзката с токена (шифрован в опашката, хеширан в поканата). */
async function composeInviteMail(toEmail: string, payload: unknown): Promise<MailMessage> {
  const { inviteId, tokenEnc } = InvitePayload.parse(payload);
  const invite = await prisma.transferInvite.findUniqueOrThrow({
    where: { id: inviteId },
    include: {
      organization: { select: { legalName: true, eik: true } },
      mandate: { select: { firm: { select: { legalName: true } } } },
      createdBy: { select: { locale: true } },
      fromUser: { select: { name: true } },
    },
  });
  if (invite.acceptedAt || invite.revokedAt || invite.expiresAt <= new Date()) {
    throw new Error('Поканата вече не е отворена');
  }
  const token = decryptInviteToken(tokenEnc, inviteId);
  // На профила на поканения, ако има; иначе на поканилия — и страницата на поканата се отваря на него.
  const locale = await recipientLocale(toEmail, invite.createdBy?.locale === 'en' ? 'en' : 'bg');
  const signature = await mailSignature(locale);
  const mail = transferInviteMail({
    locale,
    companyName: invite.organization.legalName,
    companyEik: invite.organization.eik,
    firmName: invite.mandate?.firm.legalName ?? null,
    fromName: invite.fromUser?.name ?? null,
    privacyUrl: `${config().PUBLIC_BASE_URL}${legalPath('privacy', locale)}`,
    retentionDays: {
      invite: RETENTION.expiredTokensMs / DAY,
      mail: RETENTION.finishedMailsMs / DAY,
    },
    link: `${config().PUBLIC_BASE_URL}/pokana/${token}${locale === 'en' ? '?lang=en' : ''}`,
    expires: docDate(invite.expiresAt, locale),
    signature,
    domain: BRAND.signatureDomain,
  });
  return { to: toEmail, ...mail, attachments: [] };
}

const ReviewPayload = z.object({ organizationId: z.string().min(1), inviteId: z.string().min(1) });

/** Писмото до мастъра за собственик, поканен от кантора. */
async function composeReviewMail(toEmail: string, payload: unknown): Promise<MailMessage> {
  const { organizationId, inviteId } = ReviewPayload.parse(payload);
  const [org, invite] = await Promise.all([
    prisma.organization.findUniqueOrThrow({
      where: { id: organizationId },
      select: { legalName: true, eik: true },
    }),
    prisma.transferInvite.findUniqueOrThrow({
      where: { id: inviteId },
      select: { mandate: { select: { firm: { select: { legalName: true } } } } },
    }),
  ]);
  const mail = ownershipReviewMail({
    locale: await recipientLocale(toEmail),
    companyName: org.legalName,
    companyEik: org.eik,
    firmName: invite.mandate?.firm.legalName ?? '—',
    link: `${config().PUBLIC_BASE_URL}/admin/r/organizations/${organizationId}`,
  });
  return { to: toEmail, ...mail, attachments: [] };
}

async function compose(kind: string, toEmail: string, payload: unknown): Promise<MailMessage> {
  if (kind === 'ownership.review') return composeReviewMail(toEmail, payload);
  if (kind === 'inbox.received') return composeInboxMail(toEmail, payload);
  if (kind === 'transfer.invite') return composeInviteMail(toEmail, payload);
  if (Object.hasOwn(ACCOUNT_MAILS, kind)) return composeAccountMail(kind, toEmail, payload);
  if (kind === 'account.locked') return composeLockedMail(toEmail, payload);
  if (kind === 'member.invite') return composeMemberInviteMail(toEmail, payload);
  if (kind === 'inbox.annulled') return composeAnnulledMail(toEmail, payload);
  if (kind === 'document.sent') return composeDocumentSentMail(toEmail, payload);
  if (kind === 'document.reminder') return composeReminderMail(toEmail, payload);
  if (kind === 'proforma.sent') return composeProformaSentMail(toEmail, payload);
  if ((ORG_MAIL_KINDS as readonly string[]).includes(kind)) {
    return composeOrgMail(kind, toEmail, payload);
  }
  if ((VERIFICATION_MAIL_KINDS as readonly string[]).includes(kind)) {
    return composeVerificationMail(kind, toEmail, payload);
  }
  if ((MASTER_MAIL_KINDS as readonly string[]).includes(kind)) {
    return composeMasterMail(kind, toEmail, payload);
  }
  if ((HANDOVER_MAIL_KINDS as readonly string[]).includes(kind)) {
    return composeHandoverMail(kind, toEmail, payload);
  }
  throw new Error(`Непознат вид писмо: ${kind}`);
}

/** Грешката за записа — без имейл адреси (SMTP съобщенията понякога ги съдържат). */
function safeError(error: unknown): string {
  return errorMessage(error).slice(0, 300);
}

/**
 * Праща чакащите писма. Всяко се „заема“ с условен UPDATE (броят опити трябва да е същият) — два процеса
 * не пращат едно писмо два пъти. Без настроена поща не прави нищо: писмата чакат. Без `send` — пощата
 * от мастър настройките (резерва: .env); `null` — изрично без поща.
 */
export async function processOutbox(
  sendMail?: SendMail | null,
  now: Date = new Date(),
  limit = 20,
): Promise<{ sent: number; failed: number }> {
  const send = sendMail === undefined ? await mailSender() : sendMail;
  if (!send) return { sent: 0, failed: 0 };
  const due = await prisma.notification.findMany({
    where: { status: 'PENDING', nextAttemptAt: { lte: now } },
    orderBy: { createdAt: 'asc' },
    take: limit,
  });
  let sent = 0;
  let failed = 0;
  for (const item of due) {
    const attempt = item.attempts + 1;
    const claimed = await prisma.notification.updateMany({
      where: { id: item.id, status: 'PENDING', attempts: item.attempts },
      data: {
        attempts: attempt,
        nextAttemptAt: new Date(now.getTime() + (BACKOFF_MIN[item.attempts] ?? 240) * MINUTE),
      },
    });
    if (claimed.count !== 1) continue;
    try {
      await send(await compose(item.kind, item.toEmail, item.payload));
      await prisma.notification.update({
        where: { id: item.id },
        data: { status: 'SENT', sentAt: new Date(), lastError: null },
      });
      sent += 1;
    } catch (error) {
      const final = attempt >= MAX_ATTEMPTS;
      await prisma.notification.update({
        where: { id: item.id },
        data: { lastError: safeError(error), ...(final ? { status: 'FAILED' } : {}) },
      });
      if (final) failed += 1;
      logger.warn({ notificationId: item.id, attempt, final }, 'писмото не тръгна');
    }
  }
  return { sent, failed };
}

let running = false;

/** Пуска обработката, ако не тече вече (след издаване и на всеки 30 секунди). */
export function kickOutbox(): void {
  if (running) return;
  running = true;
  processOutbox()
    .catch((error: unknown) =>
      logger.error({ err: errorMessage(error) }, 'опашката с писма се провали'),
    )
    .finally(() => {
      running = false;
    });
}

export function startOutboxLoop(): NodeJS.Timeout {
  const timer = setInterval(kickOutbox, 30_000);
  timer.unref();
  return timer;
}
