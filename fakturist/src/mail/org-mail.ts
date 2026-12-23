import { z } from 'zod';
import { config } from '../config.js';
import { prisma } from '../db.js';
import { translator } from '../i18n.js';
import { wrap } from './document-mail.js';
import type { MailMessage } from './mailer.js';
import { mailLongDate, mailSignature, recipientLocale } from './locale.js';

/**
 * Писмата за прекратяването на фирма (src/accounts/termination.ts, termination-purge.ts): до
 * собствениците и администраторите — заявено (с датата на изтриването), отменено, изтрито. Без токени.
 */
const Terminated = z.object({
  legalName: z.string().min(1).max(300),
  purgeAfter: z.string().datetime(),
});
const Named = z.object({ legalName: z.string().min(1).max(300) });

export const ORG_MAIL_KINDS = [
  'org.terminated',
  'org.termination.cancelled',
  'org.purged',
  'org.notice',
  'org.ownershipRevoked',
  'org.eikChanged',
  'org.recurringPaused',
] as const;

const EikChanged = z.object({
  legalName: z.string().min(1).max(300),
  eik: z.string().regex(/^\d{9}(\d{4})?$/),
});

const RecurringPaused = z.object({
  recurringId: z.string().min(1).max(40),
  reason: z.string().regex(/^[a-zA-Z]{2,30}$/),
});
const Notice = z.object({ announcementId: z.string().min(1).max(40) });
const Revoked = z.object({
  legalName: z.string().min(1).max(300),
  reason: z.enum(['disputed', 'mistake', 'other']),
});
const REVOKE_REASON = {
  bg: {
    disputed: 'има спор кой представлява фирмата',
    mistake: 'собственикът е вписан по грешка',
    other: 'друга причина, записана в решението',
  },
  en: {
    disputed: 'there is a dispute over who represents the company',
    mistake: 'the owner was recorded by mistake',
    other: 'another reason, recorded in the decision',
  },
} as const;

/**
 * Писмата са на езика на профила на получателя (src/mail/locale.ts). Съобщението от мастъра е написано
 * от него — то остава както е; преведени са темата и изречението за влизането в сила.
 */
export async function composeOrgMail(
  kind: string,
  toEmail: string,
  payload: unknown,
): Promise<MailMessage> {
  const base = config().PUBLIC_BASE_URL;
  const locale = await recipientLocale(toEmail);
  const bg = locale === 'bg';
  const longDate = (iso: string) => mailLongDate(new Date(iso), locale);
  let subject: string;
  let paragraphs: string[];
  if (kind === 'org.terminated') {
    const { legalName, purgeAfter } = Terminated.parse(payload);
    subject = bg
      ? `Фактурист — „${legalName}“ е прекратена`
      : `Fakturist — “${legalName}” is terminated`;
    paragraphs = bg
      ? [
          `Ползването на Фактурист за „${legalName}“ е прекратено. До ${longDate(purgeAfter)} можете да преглеждате и изтегляте документите — архивът е в „Износ (ZIP)“ на фирмата (${base}/app).`,
          'След тази дата изтриваме данните на фирмата по договора за обработване (т. 11). Задължението да пазите фактурите си по Закона за счетоводството остава ваше.',
          'Собственикът може да отмени прекратяването до датата от „Прекратяване“. Ако не сте го заявили вие, отговорете ни веднага.',
        ]
      : [
          `The use of Fakturist for “${legalName}” has been terminated. Until ${longDate(purgeAfter)} you can view and download the documents — the archive is under “Export (ZIP)” of the company (${base}/app).`,
          'After that date we delete the company’s data under the data processing agreement (item 11). Keeping your invoices under the Bulgarian Accountancy Act remains your obligation.',
          'The owner can cancel the termination until that date from “Termination”. If you did not request it, reply to us at once.',
        ];
  } else if (kind === 'org.termination.cancelled') {
    const { legalName } = Named.parse(payload);
    subject = bg
      ? `Фактурист — прекратяването на „${legalName}“ е отменено`
      : `Fakturist — the termination of “${legalName}” is cancelled`;
    paragraphs = bg
      ? [
          `Прекратяването на „${legalName}“ е отменено — фирмата работи отново (${base}/app).`,
          'API ключовете остават оттеглени, а повтарящите се фактури — на пауза; включете ги, ако ви трябват.',
        ]
      : [
          `The termination of “${legalName}” is cancelled — the company works again (${base}/app).`,
          'The API keys stay revoked and the recurring invoices stay paused; turn them on if you need them.',
        ];
  } else if (kind === 'org.purged') {
    const { legalName } = Named.parse(payload);
    subject = bg
      ? `Фактурист — данните на „${legalName}“ са изтрити`
      : `Fakturist — the data of “${legalName}” is deleted`;
    paragraphs = bg
      ? [
          `Данните на „${legalName}“ във Фактурист са изтрити след срока за изтегляне. Резервните копия ги губят до 90 дни.`,
          'Пазим само наименованието, одита, приетите условия и фактурите за плана — те са и наши счетоводни документи. Документите, изпратени до други фирми във Фактурист, остават при тях.',
        ]
      : [
          `The data of “${legalName}” in Fakturist was deleted after the download period. The backups lose it within 90 days.`,
          'We keep only the legal name, the audit log, the accepted terms and the invoices for the plan — they are our accounting documents too. Documents sent to other companies in Fakturist stay with them.',
        ];
  } else if (kind === 'org.ownershipRevoked') {
    const { legalName, reason } = Revoked.parse(payload);
    const contact = config().CONTACT_EMAIL;
    subject = bg
      ? `Фактурист — достъпът ви до „${legalName}“ е спрян`
      : `Fakturist — your access to “${legalName}” is suspended`;
    paragraphs = bg
      ? [
          `Отнехме собствеността на „${legalName}“ във Фактурист и достъпът на членовете ѝ е спрян. Причина: ${REVOKE_REASON.bg[reason]}.`,
          'Основание: т. 10 и 11 от общите условия. Издадените документи остават при фирмата; пълномощията на кантори чакат новия собственик.',
          `Ако не сте съгласни, пишете ни на ${contact} — решението се преглежда от човек и ще ви отговорим. Истинският собственик получава достъп с покана от нас след документ за представителство.`,
        ]
      : [
          `We have revoked the ownership of “${legalName}” in Fakturist and its members’ access is suspended. Reason: ${REVOKE_REASON.en[reason]}.`,
          'Basis: items 10 and 11 of the terms of service. The issued documents stay with the company; accounting-firm authorisations wait for the new owner.',
          `If you disagree, write to us at ${contact} — a person reviews the decision and we will reply. The real owner gets access through our invitation after a document of representation.`,
        ];
  } else if (kind === 'org.eikChanged') {
    const { legalName, eik } = EikChanged.parse(payload);
    const contact = config().CONTACT_EMAIL;
    subject = bg
      ? `Фактурист — ЕИК на „${legalName}“ е сменен`
      : `Fakturist — the EIK of “${legalName}” is changed`;
    paragraphs = bg
      ? [
          `ЕИК на „${legalName}“ във Фактурист е сменен на ${eik} след проверка на документите. Новите документи се издават с него; издадените не се променят.`,
          `Ако не сте поискали това, пишете ни веднага на ${contact}.`,
        ]
      : [
          `The EIK of “${legalName}” in Fakturist is changed to ${eik} after checking the documents. New documents are issued with it; the issued ones do not change.`,
          `If you did not ask for this, write to us at once at ${contact}.`,
        ];
  } else if (kind === 'org.recurringPaused') {
    const { recurringId, reason } = RecurringPaused.parse(payload);
    const template = await prisma.recurringInvoice.findUniqueOrThrow({
      where: { id: recurringId },
      select: {
        name: true,
        organizationId: true,
        organization: { select: { legalName: true } },
      },
    });
    const { legalName } = template.organization;
    const why = translator(locale)(`app.recurring.errors.${reason}`);
    const link = `${base}/app/o/${template.organizationId}/povtaryashti`;
    subject = bg
      ? `Фактурист — повтарящата се фактура „${template.name}“ спря`
      : `Fakturist — the recurring invoice “${template.name}” has stopped`;
    paragraphs = bg
      ? [
          `Повтарящата се фактура „${template.name}“ на „${legalName}“ е на пауза и не издава нови документи. Причина: ${why}.`,
          `Поправете причината и натиснете „Продължи“ в „Повтарящи се“: ${link}`,
          'Периодите, които минат през това време, не се издават сами — издайте ги ръчно.',
        ]
      : [
          `The recurring invoice “${template.name}” of “${legalName}” is paused and does not issue new documents. Reason: ${why}.`,
          `Fix the cause and press “Resume” under “Recurring”: ${link}`,
          'Periods that pass in the meantime are not issued automatically — issue them by hand.',
        ];
  } else if (kind === 'org.notice') {
    // Съобщението от мастъра (src/admin/announcements.ts): текстът е в записа, не в опашката.
    const { announcementId } = Notice.parse(payload);
    const notice = await prisma.announcement.findUniqueOrThrow({ where: { id: announcementId } });
    subject = `${bg ? 'Фактурист' : 'Fakturist'} — ${notice.subject}`;
    paragraphs = notice.body
      .split(/\n\s*\n/)
      .map((p) => p.trim())
      .filter(Boolean);
    if (notice.kind === 'legal' && notice.effectiveOn) {
      const date = longDate(notice.effectiveOn.toISOString());
      paragraphs.push(
        bg
          ? `Промяната е в сила от ${date}. Ако не сте съгласни, можете да прекратите ползването преди това без неустойка (общите условия, т. 15).`
          : `The change takes effect on ${date}. If you do not agree, you can stop using the service before then without a penalty (terms of service, item 15).`,
      );
    }
  } else {
    throw new Error(`Непознат вид писмо: ${kind}`);
  }
  const signature = await mailSignature(locale);
  return { to: toEmail, subject, ...wrap(paragraphs, signature, locale), attachments: [] };
}
