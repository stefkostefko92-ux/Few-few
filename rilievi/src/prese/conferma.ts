import { writeAudit } from '../audit.js';
import { aziendaWhere, type Scope } from '../auth/scope.js';
import { prisma } from '../db.js';
import {
  chiaveSigillo,
  firmeGiaUsate,
  LOCK_FIRME,
  parseDueFirme,
  valoriDueFirme,
  type ErroreFirma,
} from '../interventi/conferma.js';
import type { Firma } from '../interventi/firma.js';
import { improntaFirma } from '../interventi/sigillo.js';
import { logger } from '../logger.js';
import { improntaPresa, sigilloPresa, sigilloPresaValido } from './sigillo.js';

/**
 * „Firma e conferma“ на поемането — като протокола (verbali/conferma.ts): техникът и собственикът или
 * администраторът подписват с пръст на страницата, която показва окончателния лист само за четене и отпечатъка
 * му. Формата връща версията (`base`) и отпечатъка; различни — „conflict“, нищо не се пише. Без изход листът не
 * се подписва („incompleto“). Подписите, имената, отпечатъкът, печатът и потвърждението влизат с ЕДИН UPDATE.
 * Отговорният техник на фирмата и референтът подписват, ако трябва, на ръка върху PDF-а — не тук.
 */

export const CAMPI_FIRMA = ['firmaTecnico', 'firmaCliente'] as const;
export type CampoFirmaPresa =
  'firmaTecnico' | 'firmaTecnicoNome' | 'firmaCliente' | 'firmaClienteNome';
export type ErroriFirmaPresa = Partial<Record<CampoFirmaPresa, ErroreFirma>>;

export interface DatiFirmaPresa {
  firmaTecnico: Firma;
  firmaTecnicoNome: string;
  firmaCliente: Firma;
  firmaClienteNome: string;
}

export function parseFirmePresa(
  body: unknown,
): { ok: true; data: DatiFirmaPresa } | { ok: false; errors: ErroriFirmaPresa } {
  const parsed = parseDueFirme(body, CAMPI_FIRMA);
  if (!parsed.ok) return { ok: false, errors: parsed.errors as ErroriFirmaPresa };
  const { firme, nomi } = parsed.data;
  return {
    ok: true,
    data: {
      firmaTecnico: firme[0],
      firmaTecnicoNome: nomi[0],
      firmaCliente: firme[1],
      firmaClienteNome: nomi[1],
    },
  };
}

export const valoriFirmePresa = (body: unknown): Record<CampoFirmaPresa, string> =>
  valoriDueFirme(body, CAMPI_FIRMA) as Record<CampoFirmaPresa, string>;

export type EsitoConfermaPresa =
  | 'ok'
  | 'conflict'
  | 'chiusa'
  | 'missing'
  | 'incompleto'
  | { ripetute: Array<'firmaTecnico' | 'firmaCliente'> };

export async function confermaPresa(
  scope: Scope,
  id: string,
  vista: { base: string; impronta: string },
  dati: DatiFirmaPresa,
  actorId: string,
): Promise<EsitoConfermaPresa> {
  const baseDate = new Date(vista.base);
  return prisma.$transaction(async (tx) => {
    const current = await tx.presaImpianto.findFirst({ where: { id, ...aziendaWhere(scope) } });
    if (!current) return 'missing';
    if (current.confermatoAt) return 'chiusa';
    if (Number.isNaN(baseDate.getTime()) || current.updatedAt.getTime() !== baseDate.getTime())
      return 'conflict';
    const impronta = improntaPresa(current);
    if (impronta !== vista.impronta) return 'conflict';
    if (current.esito === null) return 'incompleto';
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(${LOCK_FIRME})`;
    const firmaTecnicoHash = improntaFirma(dati.firmaTecnico);
    const firmaClienteHash = improntaFirma(dati.firmaCliente);
    const hashes = [firmaTecnicoHash, firmaClienteHash];
    const giaUsati = await firmeGiaUsate(tx, hashes);
    const ripetute = CAMPI_FIRMA.filter((_, i) => giaUsati.has(hashes[i]!));
    if (ripetute.length) return { ripetute };
    const confermatoAt = new Date();
    const firme = { ...dati, confermatoAt, confermatoById: actorId };
    const sigillo = sigilloPresa(chiaveSigillo(), impronta, firme);
    const updated = await tx.presaImpianto.updateMany({
      where: { id, aziendaId: current.aziendaId, confermatoAt: null, updatedAt: baseDate },
      data: { ...firme, impronta, sigillo, firmaTecnicoHash, firmaClienteHash },
    });
    if (updated.count === 0) return 'conflict';
    await writeAudit(
      {
        actorId,
        action: 'PRESA_CONFIRM',
        aziendaId: current.aziendaId,
        targetType: 'presa',
        targetId: id,
        meta: { impronta },
      },
      tx,
    );
    return 'ok';
  });
}

/** Печатът на потвърден лист — преди всяко показване, PDF и имейл; несъвпадение — събитие в лога. */
export function sigilloPresaIntatto(row: Parameters<typeof sigilloPresaValido>[1]): boolean {
  const ok = sigilloPresaValido(chiaveSigillo(), row);
  if (!ok) logger.warn({ event: 'presa.sigillo', presaId: row.id }, 'seal check failed');
  return ok;
}
