import type { Company } from '@prisma/client';
import { sha256Hex } from '../auth/crypto.js';
import { romeDate } from '../domain/deadlines.js';
import { canonicalJson } from '../domain/worktime/snapshot.js';
import type { Tx } from '../http/deps.js';
import { conflict } from '../http/errors.js';
import type { PayrollSettings } from './config.js';
import { RETENTION_YEARS } from './data.js';

/**
 * Информацията за шофьора преди първото „Inizio turno“ (SPEC инв. 91; чл. 13 GDPR, чл. 4, ал. 3 L. 300/1970,
 * чл. 1-bis D.Lgs. 152/1997): кой е администраторът, с кого се свързва, кой е консултантът, откъде идват часовете
 * (приложението, тахографът), ползват ли се за дисциплинарни цели и от кога, колко се пазят. Версията е текстът
 * плюс отпечатък от данните — промяна в настройките или във фирмата иска ново потвърждение. Без контакт за правата
 * информацията не е пълна (чл. 13, пар. 1, б. a GDPR): няма информация, няма и отметки.
 */

/**
 * Ревизията на текста на информацията в приложението (`HoursInfoText.REV` в Android): вдига се заедно с текста на
 * петте езика. Потвърждение от приложение с по-стар текст не се приема (SPEC инв. 93).
 */
export const HOURS_INFO_TEXT_REV = 1;
/** Началото на версията: текстът; след двоеточието — отпечатъкът на данните. */
export const HOURS_INFO_TEXT = `t${HOURS_INFO_TEXT_REV}`;

interface DriverInfo {
  version: string;
  controller: string;
  address: string | null;
  contact: string;
  dpo: string | null;
  consultant: string | null;
  sources: { app: boolean; tacho: boolean };
  /** Отсъствията (SPEC инв. 92) минават през приложението: включването им иска ново потвърждение. */
  absences: boolean;
  /** Командировките (SPEC инв. 93) се извеждат от спирките и смяната: включването им иска ново потвърждение. */
  trasferte: boolean;
  /** Седалището, спрямо което се смята „fuori sede“; null — командировките не са включени или няма адрес. */
  base: string | null;
  /** Ревизията на текста, която приложението трябва да показва. */
  textRev: number;
  /** Мигът на последното включване на командировките: ново включване иска ново потвърждение. */
  trasferteSince: string | null;
  disciplinary: boolean;
  /** Денят в Рим, от който отметките служат и за дисциплинарни цели; null — не служат. */
  disciplinarySince: string | null;
  retentionYears: number;
  noticeUrl: string | null;
}

type InfoCompany = Pick<
  Company,
  | 'name'
  | 'legalName'
  | 'address'
  | 'postalCode'
  | 'city'
  | 'province'
  | 'email'
  | 'pec'
  | 'depotCity'
  | 'depotPostalCode'
  | 'depotCountry'
>;

const INFO_COMPANY_SELECT = {
  name: true,
  legalName: true,
  address: true,
  postalCode: true,
  city: true,
  province: true,
  email: true,
  pec: true,
  depotCity: true,
  depotPostalCode: true,
  depotCountry: true,
} as const;

function addressOf(c: InfoCompany): string | null {
  const place = [c.postalCode, c.city].filter(Boolean).join(' ');
  const line = [c.address, place && c.province ? `${place} (${c.province})` : place]
    .filter(Boolean)
    .join(', ');
  return line || null;
}

/** Седалището, както го вижда шофьорът: градът (без него — CAP) и държавата. */
function baseOf(c: InfoCompany): string | null {
  const place = c.depotCity?.trim() || c.depotPostalCode?.trim();
  return place ? `${place}, ${c.depotCountry}` : null;
}

function driverInfo(c: InfoCompany, s: PayrollSettings): DriverInfo | null {
  const contact = s.infoContact ?? c.pec ?? c.email;
  if (!contact) return null;
  const since = s.attendanceDisciplinary ? s.attendanceDisciplinarySince : null;
  const fields = {
    controller: c.legalName ?? c.name,
    address: addressOf(c),
    contact,
    dpo: s.infoDpo,
    consultant: s.infoConsultant,
    sources: { app: s.useApp, tacho: s.useTacho },
    absences: s.absences,
    trasferte: s.trasferte,
    base: s.trasferte ? baseOf(c) : null,
    textRev: HOURS_INFO_TEXT_REV,
    trasferteSince: s.trasferte && s.trasferteSince ? s.trasferteSince.toISOString() : null,
    disciplinary: since !== null,
    disciplinarySince: since ? romeDate(since) : null,
    retentionYears: RETENTION_YEARS,
    noticeUrl: s.infoNoticeUrl,
  };
  const print = sha256Hex(canonicalJson(fields)).slice(0, 8);
  return { version: `${HOURS_INFO_TEXT}:${print}`, ...fields };
}

/** Информацията точно както я вижда шофьорът; null — липсва контакт за правата и модулът не приема отметки. */
export async function loadDriverInfo(
  db: Tx,
  companyId: string,
  s: PayrollSettings,
): Promise<DriverInfo | null> {
  const c = await db.company.findUniqueOrThrow({
    where: { id: companyId },
    select: INFO_COMPANY_SELECT,
  });
  return driverInfo(c, s);
}

/** Включен модул без контакт за правата → 409: промяната, която би го махнала, не минава. */
export async function requireInfoContact(
  db: Tx,
  companyId: string,
  s: PayrollSettings,
): Promise<void> {
  if (s.enabled && !(await loadDriverInfo(db, companyId, s))) {
    throw conflict('INFO_CONTACT_MISSING');
  }
}
