import { z } from 'zod';
import { config } from '../config.js';
import { prisma } from '../db.js';
import { BRAND } from '../brand.js';
import { decryptUserToken } from '../auth/keys.js';
import { accountMail, lockedMail, type AccountMailKind } from './account-templates.js';
import type { Factor } from '../auth/lockout.js';
import type { MailMessage } from './mailer.js';
import { mailSignature } from './locale.js';

const Payload = z.object({ tokenId: z.string().min(1), tokenEnc: z.string().min(1) });

const LockedPayload = z.object({
  until: z.string().datetime(),
  // Писмата, записани преди отделния брояч на кода, са без поле — те са за паролата.
  factor: z.enum(['password', 'code']).default('password'),
});

/** Писмото „профилът е заключен временно“ (SPEC 46) — без връзка, само предупреждение. */
export async function queueLockedMail(
  userId: string,
  toEmail: string,
  until: Date,
  factor: Factor = 'password',
): Promise<void> {
  await prisma.notification.create({
    data: {
      kind: 'account.locked',
      toEmail,
      payload: { userId, until: until.toISOString(), factor },
    },
  });
}

export async function composeLockedMail(toEmail: string, payload: unknown): Promise<MailMessage> {
  const { until, factor } = LockedPayload.parse(payload);
  const user = await prisma.user.findUnique({
    where: { email: toEmail },
    select: { name: true, locale: true },
  });
  const locale = user?.locale === 'en' ? 'en' : 'bg';
  const time = new Intl.DateTimeFormat(locale === 'bg' ? 'bg-BG' : 'en-GB', {
    dateStyle: 'short',
    timeStyle: 'short',
    timeZone: 'Europe/Sofia',
  }).format(new Date(until));
  const signature = await mailSignature(locale);
  const mail = lockedMail({
    locale,
    factor,
    name: user?.name ?? '',
    until: time,
    link: `${config().PUBLIC_BASE_URL}/zabravena-parola${locale === 'en' ? '?lang=en' : ''}`,
    signature,
    domain: BRAND.signatureDomain,
  });
  return { to: toEmail, ...mail, attachments: [] };
}

/** Видът в опашката → писмото и пътят на връзката. */
export const ACCOUNT_MAILS: Record<string, { kind: AccountMailKind; path: string }> = {
  'account.passwordReset': { kind: 'passwordReset', path: '/nova-parola' },
  'account.verifyEmail': { kind: 'verifyEmail', path: '/potvardi-imeyl' },
};

function validity(kind: AccountMailKind, expiresAt: Date, locale: 'bg' | 'en'): string {
  if (kind === 'passwordReset') return locale === 'bg' ? '1 час' : 'for 1 hour';
  const date = new Intl.DateTimeFormat(locale === 'bg' ? 'bg-BG' : 'en-GB', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    timeZone: 'Europe/Sofia',
  }).format(expiresAt);
  return locale === 'bg' ? `до ${date}` : `until ${date}`;
}

/**
 * Писмото с връзка за профила. Използвана, изтекла или за стар имейл връзка не се праща (хвърля — опашката
 * я отбелязва като неуспешна след опитите си).
 */
export async function composeAccountMail(
  queueKind: string,
  toEmail: string,
  payload: unknown,
): Promise<MailMessage> {
  const meta = Object.hasOwn(ACCOUNT_MAILS, queueKind) ? ACCOUNT_MAILS[queueKind] : undefined;
  if (!meta) throw new Error(`Непознат вид писмо: ${queueKind}`);
  const { tokenId, tokenEnc } = Payload.parse(payload);
  const row = await prisma.userToken.findUniqueOrThrow({
    where: { id: tokenId },
    select: {
      usedAt: true,
      expiresAt: true,
      email: true,
      user: { select: { name: true, locale: true, email: true } },
    },
  });
  if (row.usedAt || row.expiresAt <= new Date() || row.user.email !== row.email) {
    throw new Error('Връзката вече не е отворена');
  }
  const token = decryptUserToken(tokenEnc, tokenId);
  const locale = row.user.locale === 'en' ? 'en' : 'bg';
  const signature = await mailSignature(locale);
  const mail = accountMail(meta.kind, {
    locale,
    name: row.user.name,
    link: `${config().PUBLIC_BASE_URL}${meta.path}/${token}`,
    validity: validity(meta.kind, row.expiresAt, locale),
    signature,
    domain: BRAND.signatureDomain,
  });
  return { to: toEmail, ...mail, attachments: [] };
}
