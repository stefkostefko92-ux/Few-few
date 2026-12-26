import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { firmaSalvata, type Firma } from '../interventi/firma.js';
import { dayFromDate } from '../time.js';
import { anomalieSalvate, datiSalvati } from './dati.js';

/**
 * Отпечатъкът и печатът на поемането — както на протокола (verbali/sigillo.ts), със свой етикет. Отпечатъкът
 * (`impronta`) е SHA-256 на всичко, което листът казва: фирмата, денят, колоните, попълнените познати полета на
 * `dati` (прочетени с недоверие, подредени по ключ) и редовете на аномалиите в реда им. Само попълненото и
 * подредено по ключ: ново поле в списъка не мени отпечатъка на стар лист — затова ключ не се маха, не се
 * преименува и таванът му не се смалява. Връзката с картата не е в отпечатъка (окончателно изтритата карта я
 * маха). Печатът (`sigillo`) е HMAC-SHA256 с INTERVENTI_SEAL_KEY над отпечатъка, двата подписа, имената, часа и
 * кой е потвърдил. Канонът е част от формата — тестът с еталона пада първи.
 */

export interface ContenutoPresa {
  id: string;
  aziendaId: string;
  data: Date;
  cliente: string | null;
  indirizzo: string | null;
  matricola: string | null;
  numeroImpianto: string | null;
  esito: string | null;
  dati: unknown;
  anomalie: unknown;
}

export interface FirmePresa {
  firmaTecnico: Firma;
  firmaTecnicoNome: string;
  firmaCliente: Firma;
  firmaClienteNome: string;
  confermatoAt: Date;
  confermatoById: string;
}

export function improntaPresa(row: ContenutoPresa): string {
  const dati = datiSalvati(row.dati);
  const canon = [
    'rilievi/presa/v1',
    row.id,
    row.aziendaId,
    dayFromDate(row.data),
    row.cliente,
    row.indirizzo,
    row.matricola,
    row.numeroImpianto,
    row.esito,
    Object.keys(dati)
      .sort()
      .map((k) => {
        const value = dati[k]!;
        return [
          k,
          typeof value === 'string' || Array.isArray(value)
            ? value
            : [value.e ?? null, value.n ?? null],
        ];
      }),
    anomalieSalvate(row.anomalie).map((r) => [
      r.zona ?? null,
      r.anomalia,
      r.priorita ?? null,
      r.azione ?? null,
      r.termine ?? null,
    ]),
  ];
  return createHash('sha256').update(JSON.stringify(canon)).digest('hex');
}

export function sigilloPresa(key: Buffer, impronta: string, firme: FirmePresa): string {
  const canon = [
    'rilievi/presa/sigillo/v1',
    impronta,
    firme.firmaTecnico.s,
    firme.firmaTecnicoNome,
    firme.firmaCliente.s,
    firme.firmaClienteNome,
    firme.confermatoAt.toISOString(),
    firme.confermatoById,
  ];
  return createHmac('sha256', key).update(JSON.stringify(canon)).digest('hex');
}

/** Потвърденият лист отговаря ли на печата си; липсващото е „не“ — навън излиза само проверено. */
export function sigilloPresaValido(
  key: Buffer,
  row: ContenutoPresa & {
    firmaTecnico: unknown;
    firmaTecnicoNome: string | null;
    firmaCliente: unknown;
    firmaClienteNome: string | null;
    confermatoAt: Date | null;
    confermatoById: string | null;
    impronta: string | null;
    sigillo: string | null;
  },
): boolean {
  const firmaTecnico = firmaSalvata(row.firmaTecnico);
  const firmaCliente = firmaSalvata(row.firmaCliente);
  if (!row.confermatoAt || !row.confermatoById || !row.impronta || !row.sigillo) return false;
  if (!firmaTecnico || !firmaCliente || !row.firmaTecnicoNome || !row.firmaClienteNome)
    return false;
  if (improntaPresa(row) !== row.impronta) return false;
  const expected = Buffer.from(
    sigilloPresa(key, row.impronta, {
      firmaTecnico,
      firmaTecnicoNome: row.firmaTecnicoNome,
      firmaCliente,
      firmaClienteNome: row.firmaClienteNome,
      confermatoAt: row.confermatoAt,
      confermatoById: row.confermatoById,
    }),
    'hex',
  );
  const actual = Buffer.from(row.sigillo, 'hex');
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}
