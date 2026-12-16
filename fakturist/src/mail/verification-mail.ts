import { z } from 'zod';
import { config } from '../config.js';
import { wrap } from './document-mail.js';
import { mailLongDate, mailSignature, recipientLocale } from './locale.js';
import type { MailMessage } from './mailer.js';

/**
 * Писмата за проверката на фирмата (SPEC 102–107): до подаващия/собственика — получено, решение,
 * напомняне, изтекъл срок, отнета проверка; до мастърите — нова заявка. Причината от мастъра е текст —
 * писмото е в обикновен текст и HTML-ът я екранира (`wrap`).
 */
export const VERIFICATION_MAIL_KINDS = [
  'verification.received',
  'verification.approved',
  'verification.needsMore',
  'verification.rejected',
  'verification.reminder',
  'verification.expired',
  'verification.revoked',
  'master.verification',
] as const;

const Org = z.object({
  legalName: z.string().min(1).max(300),
  organizationId: z.string().min(1).max(100),
});
const WithNote = Org.extend({ note: z.string().min(1).max(500) });
const WithDate = Org.extend({ deadline: z.string().max(40) });
const ForMaster = Org.extend({
  requestId: z.string().min(1).max(100),
  eik: z.string().max(13).nullable(),
});

export async function composeVerificationMail(
  kind: string,
  toEmail: string,
  payload: unknown,
): Promise<MailMessage> {
  const base = config().PUBLIC_BASE_URL;
  const locale = await recipientLocale(toEmail);
  const bg = locale === 'bg';
  let subject: string;
  let paragraphs: string[];
  if (kind === 'master.verification') {
    const { legalName, eik, requestId } = ForMaster.parse(payload);
    subject = bg
      ? `Фактурист — нова проверка: „${legalName}“`
      : `Fakturist — new verification: “${legalName}”`;
    paragraphs = bg
      ? [
          `„${legalName}“${eik ? `, ЕИК ${eik},` : ''} подаде документи за проверка. Обещаваме решение до 1 работен ден.`,
          `Заявката: ${base}/admin/proverki/${requestId}`,
        ]
      : [
          `“${legalName}”${eik ? `, UIC ${eik},` : ''} submitted documents for verification. We promise a decision within 1 business day.`,
          `The request: ${base}/admin/proverki/${requestId}`,
        ];
  } else {
    const link = (organizationId: string) => `${base}/app/o/${organizationId}/proverka`;
    if (kind === 'verification.received') {
      const { legalName, organizationId } = Org.parse(payload);
      subject = bg
        ? `Фактурист — получихме документите на „${legalName}“`
        : `Fakturist — we received the documents of “${legalName}”`;
      paragraphs = bg
        ? [
            `Получихме документите за проверка на „${legalName}“. Проверяваме ги до 1 работен ден (без почивните и празничните дни) и ще ви пишем.`,
            `Дотогава можете да подготвите фирмата — настройки, контрагенти, артикули, серии. Издаването се отключва след одобрението. Състоянието: ${link(organizationId)}`,
          ]
        : [
            `We received the verification documents of “${legalName}”. We review them within 1 business day (excluding weekends and public holidays) and will write to you.`,
            `Until then you can prepare the company — settings, contacts, items, series. Issuing unlocks after approval. Status: ${link(organizationId)}`,
          ];
    } else if (kind === 'verification.approved') {
      const { legalName, organizationId } = Org.parse(payload);
      subject = bg
        ? `Фактурист — „${legalName}“ е проверена`
        : `Fakturist — “${legalName}” is verified`;
      paragraphs = bg
        ? [
            `Проверихме документите — „${legalName}“ вече може да издава фактури, известия и проформи във Фактурист.`,
            `Към фирмата: ${base}/app/o/${organizationId}`,
          ]
        : [
            `We checked the documents — “${legalName}” can now issue invoices, notes and pro formas in Fakturist.`,
            `To the company: ${base}/app/o/${organizationId}`,
          ];
    } else if (kind === 'verification.needsMore') {
      const { legalName, organizationId, note } = WithNote.parse(payload);
      subject = bg
        ? `Фактурист — нужен е още документ за „${legalName}“`
        : `Fakturist — another document is needed for “${legalName}”`;
      paragraphs = bg
        ? [
            `Прегледахме документите на „${legalName}“, но не можем да одобрим проверката с тях. Причината:`,
            note,
            `Качете нов документ тук: ${link(organizationId)}`,
          ]
        : [
            `We reviewed the documents of “${legalName}” but cannot approve the verification with them. The reason:`,
            note,
            `Upload a new document here: ${link(organizationId)}`,
          ];
    } else if (kind === 'verification.rejected') {
      const { legalName, note } = WithNote.parse(payload);
      const contact = config().CONTACT_EMAIL;
      subject = bg
        ? `Фактурист — проверката на „${legalName}“ е отказана`
        : `Fakturist — the verification of “${legalName}” is refused`;
      paragraphs = bg
        ? [
            `Отказахме проверката на „${legalName}“ и прекратихме профила ѝ във Фактурист (общите условия, т. 3). Причината:`,
            note,
            `Ако смятате, че грешим, пишете ни на ${contact} — решението се преглежда от човек (т. 16).`,
          ]
        : [
            `We refused the verification of “${legalName}” and terminated its profile in Fakturist (terms, item 3). The reason:`,
            note,
            `If you believe we are wrong, write to us at ${contact} — a person reviews the decision (item 16).`,
          ];
    } else if (kind === 'verification.reminder') {
      const { legalName, organizationId, deadline } = WithDate.parse(payload);
      const date = mailLongDate(new Date(deadline), locale);
      subject = bg
        ? `Фактурист — качете документите на „${legalName}“ до ${date}`
        : `Fakturist — upload the documents of “${legalName}” by ${date}`;
      paragraphs = bg
        ? [
            `Регистрацията на „${legalName}“ още чака документ за представителство. Ако не го качите до ${date}, ще я изтрием, за да не държи ЕИК-а на фирмата (общите условия, т. 3).`,
            `Качете го тук: ${link(organizationId)}`,
          ]
        : [
            `The registration of “${legalName}” is still waiting for a document of representation. If you do not upload it by ${date}, we will delete it so that it does not hold the company’s UIC (terms, item 3).`,
            `Upload it here: ${link(organizationId)}`,
          ];
    } else if (kind === 'verification.expired') {
      const { legalName } = Org.parse(payload);
      subject = bg
        ? `Фактурист — регистрацията на „${legalName}“ е изтрита`
        : `Fakturist — the registration of “${legalName}” is deleted`;
      paragraphs = bg
        ? [
            `В срока от 30 дни не получихме документ за представителство на „${legalName}“, затова изтрихме регистрацията. Фирмата не е издавала документи.`,
            `Можете да се регистрирате отново по всяко време: ${base}/registraciya`,
          ]
        : [
            `We did not receive a document of representation for “${legalName}” within 30 days, so we deleted the registration. The company had not issued documents.`,
            `You can register again at any time: ${base}/registraciya?lang=en`,
          ];
    } else if (kind === 'verification.revoked') {
      const { legalName, organizationId, note } = WithNote.parse(payload);
      subject = bg
        ? `Фактурист — нужна е нова проверка на „${legalName}“`
        : `Fakturist — “${legalName}” needs a new verification`;
      paragraphs = bg
        ? [
            `Спряхме издаването от името на „${legalName}“, докато не проверим наново документ за представителство. Причината:`,
            note,
            `Издадените документи остават. Качете документа тук: ${link(organizationId)}`,
          ]
        : [
            `We stopped issuing on behalf of “${legalName}” until we check a document of representation again. The reason:`,
            note,
            `Issued documents stay. Upload the document here: ${link(organizationId)}`,
          ];
    } else {
      throw new Error(`Непознат вид писмо: ${kind}`);
    }
  }
  const signature = await mailSignature(locale);
  return { to: toEmail, subject, ...wrap(paragraphs, signature, locale), attachments: [] };
}
