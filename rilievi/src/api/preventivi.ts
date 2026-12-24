import type { Prisma } from '@prisma/client';
import { prisma } from '../db.js';
import { righeSalvate } from '../preventivi/dati.js';
import { pageOf } from '../schede/list.js';
import { queryTokens } from '../schede/search.js';
import { dayFromDate } from '../time.js';

/**
 * Офертите в API-то (ERP Ascensori, етап 2 — договорът: `erp-ascensori/docs/spec/rilievi.md`). Само на фирмата на
 * ключа и само при включени оферти или архив (иначе — нищо, като за хората ѝ). **Без черновите** (решение на
 * собственика, 2 декември 2026 — внасят се изпратените и приетите; отказаната се вижда, за да разбере
 * гестионалът, че е отказана). Сумите — както са записани: цели числа (центове, хилядни, стотни от процента);
 * редовете се четат с недоверие (`righeSalvate`), сборовете — колоните, смятани само от сървъра.
 */

const VISIBILI = { not: 'BOZZA' } as const satisfies Prisma.EnumStatoPreventivoFilter;

const conOfferte = (aziendaId: string): Prisma.PreventivoWhereInput => ({
  aziendaId,
  stato: VISIBILI,
  azienda: { OR: [{ preventiviAttivi: true }, { preventiviArchivio: true }] },
});

/** Фирмата на ключа има ли оферти (включени или архив) — без тях API-то ги няма (404). */
export async function offerteAttive(aziendaId: string): Promise<boolean> {
  const a = await prisma.azienda.findUnique({
    where: { id: aziendaId },
    select: { preventiviAttivi: true, preventiviArchivio: true },
  });
  return !!a && (a.preventiviAttivi || a.preventiviArchivio);
}

export const PER_PAGINA = 100;

/** Списъкът: най-новите отгоре; `q` — търсенето на портала; `scheda` — офертите на една карта. */
export async function elencoPreventiviApi(
  aziendaId: string,
  options: { query?: unknown; page?: unknown; scheda?: unknown },
) {
  const page = pageOf(options.page);
  const tokens = queryTokens(typeof options.query === 'string' ? options.query : '');
  const scheda = typeof options.scheda === 'string' ? options.scheda.slice(0, 40) : null;
  // Картата в кошчето не се показва никъде в API-то (като в детайла): нито като картата на офертата, нито като
  // филтър — иначе списъкът издава id, а гестионалът предлага връзка към карта, която я няма (прегледът на #570).
  const where: Prisma.PreventivoWhereInput = {
    ...conOfferte(aziendaId),
    ...(scheda ? { schedaId: scheda, scheda: { deletedAt: null } } : {}),
    AND: tokens.map((token) => ({ searchText: { contains: token } })),
  };
  const [totale, righe] = await prisma.$transaction([
    prisma.preventivo.count({ where }),
    prisma.preventivo.findMany({
      where,
      select: {
        id: true,
        numero: true,
        data: true,
        cliente: true,
        oggetto: true,
        totale: true,
        stato: true,
        statoAt: true,
        scheda: { select: { id: true, deletedAt: true } },
        updatedAt: true,
      },
      orderBy: [{ data: 'desc' }, { numero: 'desc' }, { id: 'desc' }],
      skip: (page - 1) * PER_PAGINA,
      take: PER_PAGINA,
    }),
  ]);
  return {
    totale,
    pagina: page,
    pagine: Math.max(1, Math.ceil(totale / PER_PAGINA)),
    preventivi: righe.map((r) => ({
      id: r.id,
      numero: r.numero,
      data: dayFromDate(r.data),
      cliente: r.cliente,
      oggetto: r.oggetto,
      totale: r.totale,
      stato: r.stato,
      statoIl: r.statoAt?.toISOString() ?? null,
      scheda: r.scheda && !r.scheda.deletedAt ? r.scheda.id : null,
      aggiornatoIl: r.updatedAt.toISOString(),
    })),
  };
}

/** Една оферта с редовете ѝ; чернова, чужда, изтрита или фирма без оферти — null (404). */
export async function preventivoApi(aziendaId: string, id: string) {
  if (!/^[a-z0-9]{20,40}$/.test(id)) return null;
  const p = await prisma.preventivo.findFirst({
    where: { id, ...conOfferte(aziendaId) },
    include: { scheda: { select: { id: true, matricola: true, deletedAt: true } } },
  });
  if (!p) return null;
  return {
    id: p.id,
    numero: p.numero,
    data: dayFromDate(p.data),
    validitaGiorni: p.validitaGiorni,
    stato: p.stato,
    statoIl: p.statoAt?.toISOString() ?? null,
    aggiornatoIl: p.updatedAt.toISOString(),
    cliente: {
      nome: p.cliente,
      indirizzo: p.clienteIndirizzo,
      piva: p.clientePiva,
      email: p.clienteEmail,
    },
    oggetto: p.oggetto,
    impianto: p.impianto,
    // Картата в кошчето не се показва никъде другаде в API-то — и тук не.
    scheda:
      p.scheda && !p.scheda.deletedAt ? { id: p.scheda.id, matricola: p.scheda.matricola } : null,
    righe: righeSalvate(p.righe),
    note: p.note,
    condizioni: p.condizioni,
    imponibile: p.imponibile,
    imposta: p.imposta,
    totale: p.totale,
  };
}
