/**
 * Ограничителят и въжето му (листът „Limitatore“ на RT-E 1.36, редове 65–81 и резултатите AO4:AU10): таблиците
 * на листа (S64:W70 — ограничителите PFB; S79:X85 — въжетата De Biase и Donati) или стойности на ръка („altro“), и
 * четирите проверки — диаметър ≥ 6 mm (AU4), коефициент на сигурност FRm/Fad ≥ 8 (AU6), D/d ≥ 30 (AU8 и AU10 —
 * едно и също). Плюс силата на опъване ≥ 300 N — листът я пише до стойността (J73), правилото е D.M. 587/1987, all.
 * I, B 9.9.4 (`../norme-ascensori/uni-10411-1-2008.md:830`) и UNI EN 81-20:2020, 5.6.2.2.1.1 d)
 * (`uni-en-81-20-2020.md:683`); двойната сила на парашута не е известна — проверява я техникът.
 *
 * Fad е силата, която ограничителят дава на въжето при сработване („Forza az.“ — H73); силата на сцеплението
 * („Forza ad.“) листът не ползва в нито една формула и тук я няма. Въжето De Biase 8 mm е без разрушително усилие в
 * таблицата (U81 празно → x = 0, „NO“) — не се предлага. При „altro“ листът чете D и d от таблицата (H81 = 0 или
 * #VALUE!, AU10 — винаги „NO“); тук важат написаните. Правилата за въжето са B 9.9.6.2–4 (`:834`–`:837`).
 */

export interface DatiLimitatoreTabella {
  id: string;
  nome: string;
  /** Fad — силата на опъване на въжето при сработване (N). */
  forza: number;
  /** D — диаметърът на ролката (mm). */
  puleggia: number;
}

export interface DatiFuneTabella {
  id: string;
  marca: string;
  /** d — номиналният диаметър (mm). */
  diametro: number;
  /** FRm — разрушителното усилие (N). */
  carico: number;
  trefoli: number;
  formazione: string;
}

export const LIMITATORI: readonly DatiLimitatoreTabella[] = [
  { id: 'pfb-r1', nome: 'PFB R1', forza: 1292, puleggia: 300 },
  { id: 'pfb-r3', nome: 'PFB R3', forza: 300, puleggia: 255 },
  { id: 'pfb-r5', nome: 'PFB R5', forza: 550, puleggia: 200 },
  { id: 'pfb-lk-200', nome: 'PFB LK-200', forza: 1233, puleggia: 200 },
  { id: 'pfb-lk-250', nome: 'PFB LK-250', forza: 1766, puleggia: 250 },
  { id: 'pfb-lk-300', nome: 'PFB LK-300', forza: 1668, puleggia: 300 },
];

/** „6 * ( 9 + 9 + 1 ) + AT = 114 fili“ на листа, със знака за умножение. */
const SEALE = '6 × (9 + 9 + 1) + AT = 114 fili';

export const FUNI: readonly DatiFuneTabella[] = [
  {
    id: 'debiase-6',
    marca: 'De Biase',
    diametro: 6,
    carico: 21100,
    trefoli: 6,
    formazione: SEALE,
  },
  {
    id: 'debiase-7',
    marca: 'De Biase',
    diametro: 7,
    carico: 29420,
    trefoli: 6,
    formazione: SEALE,
  },
  { id: 'donati-6', marca: 'Donati', diametro: 6, carico: 18700, trefoli: 6, formazione: SEALE },
  { id: 'donati-7', marca: 'Donati', diametro: 7, carico: 25400, trefoli: 6, formazione: SEALE },
  { id: 'donati-8', marca: 'Donati', diametro: 8, carico: 33200, trefoli: 6, formazione: SEALE },
];

export type SceltaLimitatore =
  { id: string } | { altro: { nome: string | null; forza: number; puleggia: number } };

export type SceltaFune =
  | { id: string }
  | {
      altro: {
        diametro: number;
        carico: number;
        trefoli: number | null;
        formazione: string | null;
      };
    };

/** Ограничителят за проверката: от таблицата или написаният; `nome` — null при „altro“ без име. */
export interface LimitatoreScelto {
  nome: string | null;
  forza: number;
  puleggia: number;
  tabella: boolean;
}

export interface FuneScelta {
  marca: string | null;
  diametro: number;
  carico: number;
  trefoli: number | null;
  formazione: string | null;
  /** Въжетата на таблицата са „Preformata“ (H71); на написаното — не се знае. */
  preformata: boolean;
}

export function limitatoreDi(scelta: SceltaLimitatore): LimitatoreScelto | null {
  if ('altro' in scelta) return { ...scelta.altro, tabella: false };
  const l = LIMITATORI.find((x) => x.id === scelta.id);
  return l ? { nome: l.nome, forza: l.forza, puleggia: l.puleggia, tabella: true } : null;
}

export function funeDi(scelta: SceltaFune): FuneScelta | null {
  if ('altro' in scelta) return { ...scelta.altro, marca: null, preformata: false };
  const f = FUNI.find((x) => x.id === scelta.id);
  return f ? { ...f, preformata: true } : null;
}

export const DIAMETRO_MIN = 6;
export const COEFFICIENTE_MIN = 8;
export const RAPPORTO_MIN = 30;
export const FORZA_MIN = 300;

export interface VerificaFune {
  limitatore: LimitatoreScelto;
  fune: FuneScelta;
  diametroOk: boolean;
  forzaOk: boolean;
  /** x = FRm / Fad (H77). */
  coefficiente: number;
  coefficienteOk: boolean;
  /** Dmin = 30 · d (H79). */
  dMin: number;
  /** D / d (H81). */
  rapporto: number;
  rapportoOk: boolean;
}

/** Числото без опашката на плаващата запетая (30 · 6,5 = 195, не 194,99999…). */
const netto = (x: number) => Number(x.toPrecision(12));

export function verificaFune(limitatore: LimitatoreScelto, fune: FuneScelta): VerificaFune {
  const dMin = netto(RAPPORTO_MIN * fune.diametro);
  const coefficiente = fune.carico / limitatore.forza;
  return {
    limitatore,
    fune,
    diametroOk: fune.diametro >= DIAMETRO_MIN,
    forzaOk: limitatore.forza >= FORZA_MIN,
    coefficiente,
    coefficienteOk: coefficiente >= COEFFICIENTE_MIN,
    dMin,
    rapporto: limitatore.puleggia / fune.diametro,
    rapportoOk: limitatore.puleggia >= dMin,
  };
}
