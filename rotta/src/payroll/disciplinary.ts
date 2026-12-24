import type { Tx } from '../http/deps.js';
import { badRequest } from '../http/errors.js';
import { audit } from '../services/audit.js';
import { lockPayrollSettings, type ConfigBody, type PayrollSettings } from './config.js';

/**
 * Дисциплинарната употреба на присъствието (чл. 4, ал. 3 L. 300/1970) след записа: важи от момента на включването,
 * който остава, докато не се изключи, и само с пълната информация на работодателя (адресът ѝ). Без поле в заявката —
 * стойността остава (по-стар клиент не я пипа).
 */
export function disciplinaryOf(
  body: Pick<ConfigBody, 'attendanceDisciplinary' | 'infoNoticeUrl'>,
  before: PayrollSettings,
  now: Date,
): { attendanceDisciplinary: boolean; attendanceDisciplinarySince: Date | null } {
  const on = body.attendanceDisciplinary ?? before.attendanceDisciplinary;
  const url = body.infoNoticeUrl === undefined ? before.infoNoticeUrl : body.infoNoticeUrl;
  if (on && !url) throw badRequest('NOTICE_URL_REQUIRED');
  const since = before.attendanceDisciplinary ? before.attendanceDisciplinarySince : null;
  return { attendanceDisciplinary: on, attendanceDisciplinarySince: on ? (since ?? now) : null };
}

/**
 * CCNL Logistica забранява дисциплинарната употреба на сателитните уреди — GPS, `disciplinaryUse` (чл. 11 septies,
 * ал. 3); без настройки важи Logistica. Отметките нямат позиция и не са такъв уред: тяхната дисциплинарна употреба
 * (`attendanceDisciplinary`) е по чл. 4, ал. 3 L. 300/1970 и не се заключва (правният преглед от 04.12.2026).
 */
export const forbidsDisciplinary = (s: PayrollSettings): boolean =>
  s.ccnl === 'LOGISTICA_TRASPORTO_MERCI';

/** Изборът на Logistica изключва вече включения флаг и маха датата му — с одит (SPEC инв. 91). */
export async function lockDisciplinary(
  tx: Tx,
  companyId: string,
  actorUserId: string | null,
): Promise<boolean> {
  await lockPayrollSettings(tx, companyId);
  const p = await tx.complianceProfile.findUnique({
    where: { companyId },
    select: { disciplinaryUse: true, disciplinarySince: true },
  });
  if (!p?.disciplinaryUse) return false;
  await tx.complianceProfile.update({
    where: { companyId },
    data: { disciplinaryUse: false, disciplinarySince: null },
  });
  await audit(tx, {
    companyId,
    action: 'compliance.ccnl_lock',
    entity: 'ComplianceProfile',
    entityId: companyId,
    actorUserId,
    meta: {
      ccnl: 'LOGISTICA_TRASPORTO_MERCI',
      disciplinarySince: p.disciplinarySince?.toISOString() ?? null,
    },
  });
  return true;
}
