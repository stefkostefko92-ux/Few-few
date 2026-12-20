import type { Prisma } from '@prisma/client';
import { writeAudit } from '../audit.js';
import { aziendaWhere, type Scope } from '../auth/scope.js';
import { prisma } from '../db.js';
import { PAGE_SIZE, pageOf } from '../schede/list.js';
import type { PresaData } from './form.js';

/**
 * Листовете „Scheda presa impianto“ в базата — като протокола (verbali/service.ts): нов (от картата — проверена
 * пак в транзакцията — или без карта), запис на черновата само върху отворената версия, списък по фирма и
 * листовете на една карта. Черновата не носи подписи: те влизат само с потвърждението (conferma.ts), след което
 * листът не се пипа. Одитът е в същата транзакция; съдържанието на листа в него не влиза.
 */

const INCLUDE = {
  azienda: {
    select: {
      id: true,
      name: true,
      logoType: true,
      logoWidth: true,
      logoHeight: true,
      logoUpdatedAt: true,
    },
  },
  scheda: {
    select: { id: true, matricola: true, numeroImpianto: true, deletedAt: true },
  },
  createdBy: { select: { name: true } },
  updatedBy: { select: { name: true } },
  confermatoBy: { select: { name: true } },
} satisfies Prisma.PresaImpiantoInclude;

export type PresaFull = Prisma.PresaImpiantoGetPayload<{ include: typeof INCLUDE }>;

/** Потвърдените листове на фирмата — само id и ден (износът ги прави един по един). */
export function preseConfermateDi(aziendaId: string) {
  return prisma.presaImpianto.findMany({
    where: { aziendaId, confermatoAt: { not: null } },
    orderBy: { createdAt: 'asc' },
    select: { id: true, data: true },
  });
}

/** Целият лист по id — без обхват: само за износа на вече избраната фирма. */
export function presaPerId(id: string): Promise<PresaFull | null> {
  return prisma.presaImpianto.findUnique({ where: { id }, include: INCLUDE });
}

const LIST_SELECT = {
  id: true,
  data: true,
  cliente: true,
  indirizzo: true,
  matricola: true,
  esito: true,
  confermatoAt: true,
  aziendaId: true,
  azienda: { select: { name: true } },
} satisfies Prisma.PresaImpiantoSelect;

export type PresaRow = Prisma.PresaImpiantoGetPayload<{ select: typeof LIST_SELECT }>;

function persisted(data: PresaData) {
  return {
    data: data.data,
    cliente: data.cliente,
    indirizzo: data.indirizzo,
    matricola: data.matricola,
    numeroImpianto: data.numeroImpianto,
    esito: data.esito,
    dati: data.dati as Prisma.InputJsonObject,
    anomalie: data.anomalie as unknown as Prisma.InputJsonArray,
  };
}

/**
 * Нов лист; `schedaId` — картата, от която е попълнен (маршрутът я е проверил в обхвата). Тук се проверява пак в
 * транзакцията: същата фирма и не в кошчето, иначе нищо не се записва (null).
 */
export async function createPresa(
  data: PresaData,
  actorId: string,
  aziendaId: string,
  schedaId: string | null,
): Promise<{ id: string } | null> {
  return prisma.$transaction(async (tx) => {
    if (schedaId) {
      const scheda = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT "id" FROM "Scheda"
        WHERE "id" = ${schedaId} AND "aziendaId" = ${aziendaId} AND "deletedAt" IS NULL
        FOR SHARE`;
      if (scheda.length === 0) return null;
    }
    const row = await tx.presaImpianto.create({
      data: {
        ...persisted(data),
        aziendaId,
        schedaId,
        createdById: actorId,
        updatedById: actorId,
      },
      select: { id: true },
    });
    await writeAudit(
      { actorId, action: 'PRESA_CREATE', aziendaId, targetType: 'presa', targetId: row.id },
      tx,
    );
    return row;
  });
}

/** Листът в обхвата, или null — няма го или е на друга фирма. */
export function getPresa(scope: Scope, id: string): Promise<PresaFull | null> {
  return prisma.presaImpianto.findFirst({
    where: { id, ...aziendaWhere(scope) },
    include: INCLUDE,
  });
}

export type EsitoModifica = 'ok' | 'conflict' | 'chiusa' | 'missing';

/** Черновата се записва само ако е същата, която човекът е отворил (`base` = updatedAt тогава). */
export async function updatePresa(
  scope: Scope,
  id: string,
  base: string,
  data: PresaData,
  actorId: string,
): Promise<EsitoModifica> {
  const baseDate = new Date(base);
  return prisma.$transaction(async (tx) => {
    const current = await tx.presaImpianto.findFirst({
      where: { id, ...aziendaWhere(scope) },
      select: { aziendaId: true, confermatoAt: true },
    });
    if (!current) return 'missing';
    if (current.confermatoAt) return 'chiusa';
    if (Number.isNaN(baseDate.getTime())) return 'conflict';
    const updated = await tx.presaImpianto.updateMany({
      where: { id, aziendaId: current.aziendaId, confermatoAt: null, updatedAt: baseDate },
      data: { ...persisted(data), updatedById: actorId },
    });
    if (updated.count === 0) {
      const stillOpen = await tx.presaImpianto.count({ where: { id, confermatoAt: null } });
      return stillOpen ? 'conflict' : 'chiusa';
    }
    await writeAudit(
      {
        actorId,
        action: 'PRESA_UPDATE',
        aziendaId: current.aziendaId,
        targetType: 'presa',
        targetId: id,
      },
      tx,
    );
    return 'ok';
  });
}

export interface PresePage {
  rows: PresaRow[];
  total: number;
  page: number;
  pages: number;
}

/** Списъкът в обхвата — най-новите отгоре. */
export async function listPrese(options: {
  scope: Scope;
  azienda?: string | null;
  page?: unknown;
}): Promise<PresePage> {
  const page = pageOf(options.page);
  const where = aziendaWhere(options.scope, options.azienda);
  const [total, rows] = await prisma.$transaction([
    prisma.presaImpianto.count({ where }),
    prisma.presaImpianto.findMany({
      where,
      select: LIST_SELECT,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      skip: (page - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
    }),
  ]);
  return { rows, total, page, pages: Math.max(1, Math.ceil(total / PAGE_SIZE)) };
}

/** Листовете на картата (най-новите отгоре) в обхвата на човека — за страницата на картата. */
export function preseDellaScheda(scope: Scope, schedaId: string) {
  return prisma.presaImpianto.findMany({
    where: { schedaId, ...aziendaWhere(scope) },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    select: { id: true, data: true, esito: true, confermatoAt: true },
    take: 20,
  });
}
