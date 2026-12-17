import type { Prisma, PrismaClient, SdiAccount } from '@prisma/client';
import type { Logger } from 'pino';
import type { AppConfig } from '../config.js';
import { SDI_INBOX_MONTHS } from '../contract/retention.js';
import { vatCode } from '../domain/sdi.js';
import { activeAccounts, clientOf } from './account.js';
import {
  RECEIVE_PAGE_SIZE,
  SdiNetworkError,
  SdiResponseError,
  listReceived,
  type ReceivedItem,
} from './invoicetronic.js';

/**
 * Пасивният цикъл (SPEC инв. 106): списъкът на получените фактури без съдържанието, филтриран по ДДС номера на
 * фирмата още в заявката. Ключът може да е на счетоводител с много фирми — запис с друг `committente` се
 * изхвърля преди всякакъв запис, лог или одит. Файлът не се пази; данните от списъка — SDI_INBOX_MONTHS.
 */

interface InboxDeps {
  db: PrismaClient;
  config: AppConfig;
  logger: Logger;
}

const MAX_PAGES = 10;
const OVERLAP_MS = 15 * 60_000;
const FIRST_DAYS = 90;
const MAX_DOCS = 20;

const dateOf = (raw: string | null): Date | null => {
  const d = raw ? new Date(raw) : null;
  return d && !Number.isNaN(d.getTime()) ? d : null;
};

/** Получаването + SDI_INBOX_MONTHS (Приложение A, чл. 3). */
export function inboxPurgeAt(received: Date): Date {
  const d = new Date(received.getTime());
  d.setUTCMonth(d.getUTCMonth() + SDI_INBOX_MONTHS);
  return d;
}

function rowOf(a: SdiAccount, item: ReceivedItem, now: Date): Prisma.SdiInboxCreateManyInput {
  const dateSent = dateOf(item.date_sent);
  return {
    companyId: a.companyId,
    mode: a.mode,
    remoteId: item.id,
    identifier: item.identifier,
    fileName: item.file_name,
    supplierVat: item.prestatore,
    supplierName: item.nome_prestatore,
    documents: (item.documents ?? []).slice(0, MAX_DOCS).map((d) => ({
      number: d.number,
      date: d.date,
    })),
    dateSent,
    purgeAt: inboxPurgeAt(dateSent ?? now),
  };
}

async function syncAccount(deps: InboxDeps, a: SdiAccount, now: Date): Promise<number> {
  const company = await deps.db.company.findUnique({
    where: { id: a.companyId },
    select: { vatNumber: true },
  });
  const code = company?.vatNumber ? vatCode(company.vatNumber) : '';
  if (!code) return 0;
  const c = clientOf(deps.config, a);
  if (!c) return 0;
  const from = a.inboxSyncedTo
    ? new Date(a.inboxSyncedTo.getTime() - OVERLAP_MS)
    : new Date(now.getTime() - FIRST_DAYS * 86_400_000);
  let stored = 0;
  // Списъкът е по `last_update`: пълни 10 страници → следващото четене тръгва от последния прочетен, не от „сега“
  // (иначе записите след 1000-ния се губят — ревюто на Кодаджията).
  let syncedTo = now;
  for (let page = 1; page <= MAX_PAGES; page++) {
    const items = await listReceived(c, { committente: code, from, page });
    const own = items.filter((i) => vatCode(i.committente ?? '') === code);
    if (own.length) {
      const made = await deps.db.sdiInbox.createMany({
        data: own.map((i) => rowOf(a, i, now)),
        skipDuplicates: true,
      });
      stored += made.count;
    }
    if (items.length < RECEIVE_PAGE_SIZE) break;
    if (page === MAX_PAGES) syncedTo = dateOf(items.at(-1)?.last_update ?? null) ?? now;
  }
  await deps.db.sdiAccount.updateMany({
    where: { companyId: a.companyId, keyEnc: a.keyEnc },
    data: { inboxSyncedTo: syncedTo },
  });
  return stored;
}

/** Един такт за всички фирми с включен модул и ключ; грешка на една не спира другите. */
export async function syncSdiInbox(deps: InboxDeps, now: Date = new Date()): Promise<number> {
  let stored = 0;
  for (const a of await activeAccounts(deps.db)) {
    try {
      stored += await syncAccount(deps, a, now);
    } catch (e) {
      const error =
        e instanceof SdiResponseError
          ? `HTTP_${e.status}`
          : e instanceof SdiNetworkError
            ? 'NETWORK'
            : 'INTERNAL';
      deps.logger.warn({ company: a.companyId, error }, 'sdi: получените не се прочетоха');
    }
  }
  return stored;
}

/** Триенето след срока (SPEC инв. 106; Приложение A, чл. 3). */
export async function purgeSdiInbox(db: PrismaClient, now: Date = new Date()): Promise<number> {
  const gone = await db.sdiInbox.deleteMany({ where: { purgeAt: { lte: now } } });
  return gone.count;
}
