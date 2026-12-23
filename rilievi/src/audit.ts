import type { Prisma } from '@prisma/client';
import { prisma } from './db.js';

/**
 * Действията в одита. Пазят се знаци, не изречения — превеждат се при показване (`audit.action.<…>`).
 * Само добавяне: маршрут за промяна или изтриване на ред няма; чисти го единствено срокът (maintenance.ts).
 */
export const AUDIT_ACTIONS = [
  'LOGIN',
  'LOGIN_LOCKED',
  'TOTP_ON',
  'TOTP_OFF',
  'TOTP_RESET',
  'TOTP_CODES',
  'LOGOUT',
  'INVITE_CREATE',
  'INVITE_REVOKE',
  'INVITE_ACCEPT',
  'USER_ROLE',
  'USER_EDIT',
  'USER_DEACTIVATE',
  'USER_REACTIVATE',
  'USER_DELETE',
  'PASSWORD_CHANGE',
  'PASSWORD_RESET_LINK',
  'PASSWORD_RESET',
  'OWNER_CREATE',
  'SCHEDA_CREATE',
  'SCHEDA_UPDATE',
  'SCHEDA_DELETE',
  'SCHEDA_RESTORE',
  'SCHEDA_PURGE',
  'ALLEGATO_UPLOAD',
  'ALLEGATO_UPDATE',
  'ALLEGATO_DELETE',
  'INTERVENTO_CREATE',
  'INTERVENTO_UPDATE',
  'INTERVENTO_CONFIRM',
  'INTERVENTO_EMAIL',
  'CARTELLO_CREATE',
  'CARTELLO_UPDATE',
  'CARTELLO_DELETE',
  'VERBALE_CREATE',
  'VERBALE_UPDATE',
  'VERBALE_CONFIRM',
  // „Scheda presa impianto“ (src/prese/): създаване, промяна, потвърждение, имейл — без съдържанието и адреса.
  'PRESA_CREATE',
  'PRESA_UPDATE',
  'PRESA_CONFIRM',
  'PRESA_EMAIL',
  'ARGANO_CALCOLO',
  'ARGANO_CALCOLO_DELETE',
  'LIMITATORE_CALCOLO',
  'LIMITATORE_CALCOLO_DELETE',
  'AZIENDA_CREATE',
  'AZIENDA_UPDATE',
  'AZIENDA_LOGO',
  'AZIENDA_DEACTIVATE',
  'AZIENDA_REACTIVATE',
  'AZIENDA_SEZIONI',
  'AZIENDA_SCHIZZI_ON',
  'AZIENDA_SCHIZZI_OFF',
  'AZIENDA_DATI',
  'AZIENDA_CARTELLO',
  'AZIENDA_RUOLI',
  'AZIENDA_EXPORT',
  'AZIENDA_DELETE',
  // Старите записи от времето с една фирма на човек — само за показ, нови не се пишат.
  'USER_AZIENDA',
  'MEMBERSHIP_ADD',
  'MEMBERSHIP_REMOVE',
  'ACCESS_REQUEST',
  'ACCESS_REQUEST_UPDATE',
  'ACCESS_REQUEST_ACCEPT',
  'ACCESS_REQUEST_REJECT',
  'ACCESS_REQUEST_DELETE',
  // Условията за услугата (ADMIN за фирмата) и правилата за ползване (всеки) — src/legale/.
  'CONDIZIONI_ACCETTATE',
  'REGOLE_ACCETTATE',
  // Конзолата на MASTER (src/master/): договорът поискан наново, съобщенията до фирмите, проверката на
  // документ по кода или файла.
  'CONDIZIONI_RICHIESTE',
  'COMUNICAZIONE_CREATE',
  'COMUNICAZIONE_STOP',
  'PROVA_VERIFICA',
  // Смяната на доставчика (Data Act; src/aziende/cambio.ts) и регистърът на нарушенията (чл. 33(5) GDPR).
  'AZIENDA_CAMBIO_RICHIESTO',
  'AZIENDA_CAMBIO_PROROGATO',
  'AZIENDA_CAMBIO_ANNULLATO',
  'AZIENDA_CAMBIO_ESITO',
  'AZIENDA_CAMBIO_CONCLUSO',
  'VIOLAZIONE_CREATE',
  'VIOLAZIONE_UPDATE',
  'CONDIZIONI_ANNUNCIATE',
  // Информацията по чл. 13 на страницата на подписа (legale/informativa.ts).
  'AZIENDA_INFORMATIVA',
  // Двете копия на подписания протокол по имейл до подписалия (routes/firma-copia.ts).
  'VERBALE_EMAIL',
  // Одобрението на картите (schede/approvazione.ts), адресникът на доставчиците и поръчките (ordini/invio.ts).
  'SCHEDA_INVIATA',
  'SCHEDA_APPROVATA',
  'SCHEDA_RESPINTA',
  'AZIENDA_APPROVAZIONE',
  'FORNITORE_CREATE',
  'FORNITORE_DELETE',
  'ORDINE_INVIATO',
  'ORDINE_STATO',
  // Картата по имейл от страницата ѝ (src/schede/invio.ts): кой и коя карта — без адреса.
  'SCHEDA_EMAIL',
  // „Buono di lavoro“ (src/buoni/): листът, подписите му (броят, без щрихите), писмото, кодът и клаузата.
  'BUONO_CREATE',
  'BUONO_UPDATE',
  'BUONO_FIRME',
  'BUONO_DELETE',
  'BUONO_EMAIL',
  'AZIENDA_BUONO',
  // Офертите (src/preventivi/): офертата (без сумите и клиента), състоянието, писмото (без адреса),
  // ценоразписът (броят), включването от MASTER и условията на фирмата (без текста).
  'PREVENTIVO_CREATE',
  'PREVENTIVO_UPDATE',
  'PREVENTIVO_STATO',
  'PREVENTIVO_DELETE',
  'PREVENTIVO_EMAIL',
  'LISTINO_UPDATE',
  'AZIENDA_PREVENTIVI',
  'AZIENDA_PREVENTIVI_CONDIZIONI',
  // Регистърът на клиентите на фирмата (src/clienti/): само действието — никога името или данните на клиента.
  'CLIENTE_CREATE',
  'CLIENTE_UPDATE',
  'CLIENTE_DELETE',
  // Анотациите върху снимка на картата (src/allegati/annotazioni.ts): само броят на елементите.
  'ALLEGATO_ANNOTAZIONI',
  // Съобщенията на /stato (src/stato/avvisi.ts): видът, ново ли е, затворено ли е — без текста.
  'STATO_AVVISO',
  // Ключовете за API (src/api/chiavi.ts): кой ред — без ключа.
  'API_CHIAVE_CREATA',
  'API_CHIAVE_REVOCATA',
  // Адресът на гестионала на фирмата (src/aziende/gestionale.ts): само хостът.
  'AZIENDA_GESTIONALE',
  'AZIENDA_GESTIONALE_CHIAVE',
  // Входът с доставчика на самоличност (D1): свързването и откачането (доставчикът, без самоличността)
  // и настройката на фирмата (включено ли е — без директорията и домейна).
  'ACCESSO_ESTERNO_COLLEGATO',
  'ACCESSO_ESTERNO_SCOLLEGATO',
  'AZIENDA_ACCESSO_ESTERNO',
  // Пощата на портала от конзолата на MASTER (src/mail/posta.ts): порт и нов ли е ключът — без ключа,
  // логина и сървъра; пробното писмо — само изходът.
  'POSTA_IMPOSTATA',
  'POSTA_DISATTIVATA',
  'POSTA_PROVA',
  // Абонаментът на фирмата (src/abbonamenti/): нивото и денят (на ръка от MASTER или от плащане), без суми.
  'AZIENDA_ABBONAMENTO',
  // Плащанията (src/pagamenti/): настройката (без ключове), плановете (нивото, срокът, цената), плащането
  // (започнато, завършено, неуспешно — сумата в центове, без данни на картата).
  'PAGAMENTI_IMPOSTATI',
  'PIANO_CREATO',
  'PIANO_MODIFICATO',
  'PAGAMENTO_AVVIATO',
  'PAGAMENTO_COMPLETATO',
  'PAGAMENTO_FALLITO',
  'PAGAMENTO_DA_VERIFICARE',
  'PAGAMENTO_RIMBORSATO',
  'PAGAMENTO_FATTURATO',
  'NOTA_CREDITO_EMESSA',
  // Връщането през Revolut (src/pagamenti/rimborso-revolut.ts): наредено (сумата, на колко поръчки) и неуспешно
  // (кодът); спорът за плащане (chargeback) — само състоянието.
  'PAGAMENTO_RIMBORSO_AVVIATO',
  'PAGAMENTO_RIMBORSO_FALLITO',
  'PAGAMENTO_CONTESTATO',
  // Изборът на MASTER за изгубен спор: кредитно известие (разваляне) или никакво (неплащане) — без сумата.
  'CONTESTAZIONE_DECISA',
  // Алармите към Discord (src/allarmi/): включени ли са и нов ли е адресът — без адреса; пробата — само изходът.
  'ALLARMI_IMPOSTATI',
  'ALLARMI_PROVA',
  // Сигналите за незаконно съдържание (src/segnalazioni/; чл. 16–18 Рег. (ЕС) 2022/2065): получен, решен
  // (изходът), преглед — без текста, без името и имейла на подателя.
  'SEGNALAZIONE_RICEVUTA',
  'SEGNALAZIONE_DECISA',
  'SEGNALAZIONE_RIESAME',
] as const;

export type AuditAction = (typeof AUDIT_ACTIONS)[number];

export interface AuditEntry {
  actorId: string | null;
  action: AuditAction;
  /**
   * Фирмата, за която е събитието — нейният администратор вижда само тези записи. null (или липса)
   * — събитие на самия портал, видимо само за MASTER.
   */
  aziendaId: string | null;
  targetType?:
    | 'user'
    | 'invite'
    | 'scheda'
    | 'azienda'
    | 'request'
    | 'intervento'
    | 'cartello'
    | 'calcolo'
    | 'verbale'
    | 'presa'
    | 'comunicazione'
    | 'violazione'
    | 'fornitore'
    | 'ordine'
    | 'buono'
    | 'preventivo'
    | 'cliente'
    | 'avviso'
    | 'posta'
    | 'pagamento'
    | 'allarmi'
    | 'segnalazione'
    | 'piano';
  targetId?: string;
  /** Малки неличностни подробности (роля, брой). Никога пароли, токени, имейли или текст от схема. */
  meta?: Prisma.InputJsonObject;
}

/** `db` — транзакцията на действието: записът и одитът му влизат заедно или никак. */
export async function writeAudit(
  entry: AuditEntry,
  db: Prisma.TransactionClient = prisma,
): Promise<void> {
  await db.auditLog.create({
    data: {
      actorId: entry.actorId,
      action: entry.action,
      aziendaId: entry.aziendaId,
      targetType: entry.targetType ?? null,
      targetId: entry.targetId ?? null,
      ...(entry.meta ? { meta: entry.meta } : {}),
    },
  });
}

/**
 * Събитие за човек (вход, парола, достъп, данни на акаунта): по един запис за всяка негова фирма —
 * администраторът на всяка вижда своето. Човек без фирма (MASTER) — запис на портала.
 */
export async function writeUserAudit(
  entry: Omit<AuditEntry, 'aziendaId'>,
  userId: string,
  db: Prisma.TransactionClient = prisma,
): Promise<void> {
  const rows = await db.membership.findMany({ where: { userId }, select: { aziendaId: true } });
  const aziende = rows.length > 0 ? rows.map((row) => row.aziendaId) : [null];
  for (const aziendaId of aziende) await writeAudit({ ...entry, aziendaId }, db);
}
