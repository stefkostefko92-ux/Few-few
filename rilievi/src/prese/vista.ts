import type { ViewHelpers } from '../http/view.js';
import type { Translator } from '../i18n.js';
import { dateFromDay } from '../time.js';
import { SEZIONI, type Campo, type Scala } from './campi.js';
import { anomalieSalvate, datiSalvati, type Anomalia, type DatiPresa } from './dati.js';

/**
 * Листът само за четене — общото на страницата (`_foglio.ejs`) и на PDF-а (pdf.ts): разделите в реда на списъка,
 * във всеки — само попълненото (полето с надписа и стойността си с думи, редът за контрол с избора и бележката,
 * редовете на аномалиите). Без база; `dati` и `anomalie` — прочетени с недоверие. Разделът без нищо попълнено
 * остава с празен списък: страницата го казва, PDF-ът го прескача.
 */

export interface VoceFoglio {
  k: string;
  etichetta: string;
  valore: string;
  /** Бележка — цял ред, текстът с новите редове. */
  lungo: boolean;
}

export interface ControlloFoglio {
  k: string;
  etichetta: string;
  esito: string | null;
  nota: string | null;
}

export interface GruppoFoglio {
  k: string;
  titolo: string | null;
  scala: Scala;
  voci: VoceFoglio[];
  controlli: ControlloFoglio[];
  anomalie: Anomalia[] | null;
}

export interface SezioneFoglio {
  k: string;
  titolo: string;
  gruppi: GruppoFoglio[];
}

export interface RigaPresa {
  data: Date;
  cliente: string | null;
  indirizzo: string | null;
  matricola: string | null;
  numeroImpianto: string | null;
  esito: string | null;
  dati: unknown;
  anomalie: unknown;
}

type Valori = Record<string, string | string[] | undefined>;

/** Колоните и `dati` в един речник: ключът на полето → записаното (без редовете за контрол). */
function valoriDi(row: RigaPresa, dati: DatiPresa, fmt: ViewHelpers): Valori {
  const out: Valori = {
    data: fmt.day(row.data),
    cliente: row.cliente ?? undefined,
    indirizzo: row.indirizzo ?? undefined,
    matricola: row.matricola ?? undefined,
    numeroImpianto: row.numeroImpianto ?? undefined,
    esito: row.esito ?? undefined,
  };
  for (const [k, v] of Object.entries(dati))
    if (typeof v === 'string' || Array.isArray(v)) out[k] = v;
  return out;
}

function testoDi(campo: Campo, value: string | string[], t: Translator, fmt: ViewHelpers): string {
  const opzione = (o: string) => t(`prese.opzione.${campo.k}.${o}`);
  switch (campo.tipo) {
    case 'scelta':
      return typeof value === 'string' ? opzione(value) : '';
    case 'spunte':
      return (Array.isArray(value) ? value : [value]).map(opzione).join(', ');
    case 'data':
      // `data` идва вече форматирана (колоната); другите дати са `YYYY-MM-DD` в `dati`.
      return campo.k === 'data' || typeof value !== 'string'
        ? String(value)
        : fmt.day(dateFromDay(value));
    default:
      return typeof value === 'string' ? value : value.join(', ');
  }
}

export function foglioPresa(row: RigaPresa, t: Translator, fmt: ViewHelpers): SezioneFoglio[] {
  const dati = datiSalvati(row.dati);
  const valori = valoriDi(row, dati, fmt);
  const anomalie = anomalieSalvate(row.anomalie);
  return SEZIONI.map((sezione) => ({
    k: sezione.k,
    titolo: t(`prese.sezione.${sezione.k}`),
    gruppi: sezione.gruppi
      .map((gruppo): GruppoFoglio => {
        const voci: VoceFoglio[] = [];
        for (const campo of gruppo.campi ?? []) {
          const value = valori[campo.k];
          if (value === undefined || value === '' || (Array.isArray(value) && !value.length))
            continue;
          const valore = testoDi(campo, value, t, fmt);
          if (valore)
            voci.push({
              k: campo.k,
              etichetta: t(`prese.campo.${campo.k}`),
              valore,
              lungo: campo.tipo === 'nota',
            });
        }
        const controlli: ControlloFoglio[] = [];
        for (const k of gruppo.controlli ?? []) {
          const value = dati[k];
          if (!value || typeof value !== 'object' || Array.isArray(value)) continue;
          controlli.push({
            k,
            etichetta: t(`prese.controllo.${k}`),
            esito: value.e ? t(`prese.scala.${value.e}`) : null,
            nota: value.n ?? null,
          });
        }
        return {
          k: gruppo.k,
          titolo: gruppo.titolo === false ? null : t(`prese.gruppo.${gruppo.k}`),
          scala: gruppo.scala ?? 'esito',
          voci,
          controlli,
          anomalie: gruppo.anomalie ? anomalie : null,
        };
      })
      .filter((g) => g.voci.length || g.controlli.length || (g.anomalie && g.anomalie.length)),
  }));
}
