import {
  funeDi,
  limitatoreDi,
  verificaFune,
  type SceltaFune,
  type SceltaLimitatore,
  type VerificaFune,
} from './fune.js';
import {
  ammissione,
  annoDiConfine,
  contattoElettrico,
  limitiDiIntervento,
  normaDelCollaudo,
  type Ammissione,
  type LimitiIntervento,
  type Norma,
  type TipoParacadute,
} from './norme.js';

/**
 * Изчислението за ограничителя (собственикът, 30 ноември 2026 — наново от листа „Limitatore“ на RT-E 1.36 и
 * бележката „Paracadute e intervento limitatore in base al collaudo“): нормата по годината на колаудото, допустим
 * ли е парашутът, между кои стойности се настройва V1 (norme.ts) и — с ограничителя и въжето му — проверките на
 * въжето (fune.ts). Без база.
 */

export interface DatiLimitatore {
  /** Годината на колаудото („Dati Generali“ H39). */
  anno: number;
  /** Номиналната скорост (G78); при D.P.R. 1497/1963 — скоростта на експлоатация. */
  vn: number;
  tipo: TipoParacadute;
  /** Ограничителят и въжето — двете заедно или нито едното (dati.ts). */
  limitatore: SceltaLimitatore | null;
  fune: SceltaFune | null;
}

export interface RisultatoLimitatore {
  /** null — колаудо след 1999 (UNI 10411-11, извън листа). */
  norma: Norma | null;
  /** Годината е гранична — листът е взел по-старата норма. */
  confine: boolean;
  ammissione: Ammissione | null;
  /** Само при допустим парашут. */
  limiti: LimitiIntervento | null;
  contatto: 'prima' | 'alPiuTardi';
  /** D.P.R. 1497/1963, моментален над 0,50 m/s: при montalettighe кат. A — само прогресивен (art. 32.3). */
  montalettighe: boolean;
  fune: VerificaFune | null;
}

export function calcolaLimitatore(d: DatiLimitatore): RisultatoLimitatore {
  const norma = normaDelCollaudo(d.anno);
  const ammesso = norma ? ammissione(norma, d.vn, d.tipo) : null;
  const limitatore = d.limitatore ? limitatoreDi(d.limitatore) : null;
  const fune = d.fune ? funeDi(d.fune) : null;
  return {
    norma,
    confine: norma !== null && annoDiConfine(d.anno),
    ammissione: ammesso,
    limiti: norma && ammesso === 'ammesso' ? limitiDiIntervento(norma, d.vn, d.tipo) : null,
    contatto: contattoElettrico(d.vn),
    montalettighe: norma === 'dpr-1497-1963' && d.tipo !== 'progressivo' && d.vn > 0.5,
    fune: limitatore && fune ? verificaFune(limitatore, fune) : null,
  };
}
