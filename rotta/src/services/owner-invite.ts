import type { PrismaClient } from '@prisma/client';
import { randomToken, sha256Hex } from '../auth/crypto.js';
import type { Tx } from '../http/deps.js';
import { smtpMailer, type MailerFactory } from '../mail/smtp.js';
import type { Settings } from '../settings/service.js';

/**
 * Поканата за собственика на нова фирма (SPEC инв. 65): еднократна, 7 дни; в базата е само SHA-256 на токена.
 * Праща се по SMTP; без поща (или при грешка) линкът се връща на мастъра — веднъж.
 */

export const INVITE_DAYS = 7;

/** Нова покана; старите неизползвани за фирмата се обезсилват. Връща токена — само тук го има в чист вид. */
export async function issueInvite(
  tx: Tx,
  input: { companyId: string; userId: string; actorUserId: string },
  now: Date,
): Promise<string> {
  await tx.ownerInvite.deleteMany({ where: { companyId: input.companyId, usedAt: null } });
  const token = randomToken(24);
  await tx.ownerInvite.create({
    data: {
      companyId: input.companyId,
      userId: input.userId,
      tokenHash: sha256Hex(token),
      expiresAt: new Date(now.getTime() + INVITE_DAYS * 86_400_000),
      createdById: input.actorUserId,
    },
  });
  return token;
}

export const inviteUrl = (publicUrl: string, token: string): string =>
  `${publicUrl}/invito/${token}`;

/** Писмото с поканата; връща дали е тръгнало — иначе мастърът показва линка. */
export async function sendInvite(
  deps: { db: PrismaClient; settings: Settings; mailerFactory?: MailerFactory },
  to: { email: string; name: string; company: string },
  url: string,
): Promise<boolean> {
  const smtp = (await deps.settings.current()).smtp;
  if (!smtp) return false;
  try {
    await (deps.mailerFactory ?? smtpMailer)(smtp).send({
      to: to.email,
      subject: `Invito a Rotta — ${to.company}`,
      text: [
        `Buongiorno ${to.name},`,
        '',
        `${to.company} usa Rotta per i viaggi e gli autisti. Per entrare, scegli la tua password da questo`,
        `link (vale ${INVITE_DAYS} giorni):`,
        '',
        url,
        '',
        "Dopo la password ti chiederemo di attivare il codice di verifica con un'app di autenticazione.",
        '',
        'Se non ti aspettavi questo invito, ignora questa email: senza il link non succede nulla.',
        '',
        'Rotta — Carbon Stealth VCC — https://carbonstealth.eu',
      ].join('\n'),
    });
    return true;
  } catch {
    return false;
  }
}
