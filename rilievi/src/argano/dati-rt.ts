import { z } from 'zod';
import { angoloDaQuote } from './avvolgimento.js';
import { se, type Lettore, type Limiti } from './lettura.js';

/**
 * Данните от листа на клиента „Dati per RT“ (собственикът, 19 декември 2026 — „ti allego il file per la
 * raccolta dei dati utili per la Rt suddivisi in dati rilevabili da libretto e dati rilevabili
 * sull'impianto“) и котите за ъгъла на обхват на новото аргано. Всичко е по избор: празното не влиза в
 * записа, затова изчисление отпреди тях се чете и смята както е. В изчислението влизат само котите (през
 * ъгъла) и D2 (D/d на rinvio); другото е описание на заварената уредба за релацията. Без база.
 */

export const MANI = ['dx', 'sx'] as const;
export const MOTORI = ['1V', '2V', 'VVVF'] as const;

export const LIMITI_RT: Limiti = {
  annoCollaudo: [1850, 2100, true],
  piani: [2, 300, true],
  capienza: [1, 100, true],
  funiNumeroLibretto: [1, 20, true],
  funiDiametroLibretto: [3, 40],
  funiTrefoliLibretto: [3, 12, true],
  angoloGolaDichiarato: [10, 120],
  diametroPuleggiaRilevato: [50, 2_000],
  rapportoRilevatoB: [1, 200],
  gole: [1, 20, true],
  funiDiametro: [3, 40],
  avvolgimentoRilevato: [90, 360],
  potenzaInverter: [0.1, 1_000],
  potenzaKw: [0.1, 1_000],
  potenzaCv: [0.1, 1_500],
  giriRilevati: [1, 10_000],
  poli: [2, 48, true],
  tensioneFreno: [1, 1_000],
  diametroRinvio: [50, 2_000],
  avvolgimentoA: [1, 20_000],
  avvolgimentoCalata: [1, 20_000],
  avvolgimentoD2: [50, 2_000],
};

/** Числата на листа по избор, в реда на листа; границите са същите като във формата. */
const NUMERI = [
  'annoCollaudo',
  'piani',
  'capienza',
  'funiNumeroLibretto',
  'funiDiametroLibretto',
  'funiTrefoliLibretto',
  'angoloGolaDichiarato',
  'diametroPuleggiaRilevato',
  'gole',
  'funiDiametro',
  'avvolgimentoRilevato',
  'potenzaInverter',
  'potenzaKw',
  'potenzaCv',
  'giriRilevati',
  'poli',
  'tensioneFreno',
  'diametroRinvio',
] as const;
type CampoNumero = (typeof NUMERI)[number];

const limite = (campo: string) => {
  const [min, max, intero] = LIMITI_RT[campo]!;
  const n = z.number().finite().min(min).max(max);
  return intero ? n.int() : n;
};

const numeriSchema = Object.fromEntries(NUMERI.map((c) => [c, limite(c).optional()])) as Record<
  CampoNumero,
  z.ZodOptional<z.ZodNumber>
>;

export const quoteSchema = z
  .object({
    a: limite('avvolgimentoA'),
    calata: limite('avvolgimentoCalata'),
    d2: limite('avvolgimentoD2'),
  })
  .strict();

export type QuoteSalvate = z.output<typeof quoteSchema>;

export const datiRtShape = {
  ...numeriSchema,
  marca: z.string().min(1).max(40).optional(),
  mano: z.enum(MANI).optional(),
  rapportoRilevatoA: z.union([z.literal(1), z.literal(2)]).optional(),
  rapportoRilevatoB: limite('rapportoRilevatoB').optional(),
  motoreRilevato: z.enum(MOTORI).optional(),
  /** Котите на ъгъла на обхват (машина горе): A, калатата и D2 — D1 е ролката на новото аргано. */
  avvolgimento: quoteSchema.optional(),
};

interface DatiRtCoerenza {
  rapportoRilevatoA?: 1 | 2;
  rapportoRilevatoB?: number;
  avvolgimento?: QuoteSalvate;
  macchina: 'alto' | 'basso';
  diametroPuleggia: number;
  angoloAvvolgimento: number;
}

/** Записаното се приема само цяло: предавателното число с двете страни, ъгълът — точно този на котите. */
export function datiRtCoerenti(d: DatiRtCoerenza): boolean {
  if ((d.rapportoRilevatoA === undefined) !== (d.rapportoRilevatoB === undefined)) return false;
  if (d.avvolgimento === undefined) return true;
  return (
    d.macchina === 'alto' &&
    angoloDaQuote({ ...d.avvolgimento, d1: d.diametroPuleggia }) === d.angoloAvvolgimento
  );
}

/** Полетата на листа от формата; празното — нищо. */
export function parseDatiRt(l: Lettore) {
  const numeri: Partial<Record<CampoNumero, number>> = {};
  for (const campo of NUMERI) Object.assign(numeri, se(campo, l.num(campo, false)));
  // Предавателното число на заварената машина — „1 : 50“; без знаменател изборът 1/2 не казва нищо.
  const rapportoB = l.num('rapportoRilevatoB', false);
  const rapportoA = rapportoB === null ? null : l.tra('rapportoRilevatoA', [1, 2] as const);
  return {
    ...numeri,
    ...se('marca', l.testo('marca', 40)),
    ...se('mano', l.optVuoto('mano', MANI)),
    ...se('rapportoRilevatoA', rapportoA),
    ...se('rapportoRilevatoB', rapportoB),
    ...se('motoreRilevato', l.optVuoto('motoreRilevato', MOTORI)),
  };
}

/**
 * Ъгълът от котите. null — котите не се четат и ъгълът е написаният на ръка: машината е долу (изчисленията
 * са само за машина горе) или A и калатата са празни (D2 идва попълнен от rinvio-то на огледа и сам не
 * казва нищо). Иначе трите са задължителни, а ъгълът, написан на ръка, не се чете; коти без допирателна или
 * с ъгъл извън 90–360° — грешка `geometria` на A.
 */
export function leggiAvvolgimento(
  l: Lettore,
  macchina: 'alto' | 'basso' | null,
  d1: number | null,
): { quote: QuoteSalvate | null; angolo: number | null } | null {
  if (macchina !== 'alto' || (l.vuoto('avvolgimentoA') && l.vuoto('avvolgimentoCalata')))
    return null;
  const a = l.num('avvolgimentoA', true);
  const calata = l.num('avvolgimentoCalata', true);
  const d2 = l.num('avvolgimentoD2', true);
  if (a === null || calata === null || d2 === null || d1 === null)
    return { quote: null, angolo: null };
  const angolo = angoloDaQuote({ a, calata, d1, d2 });
  if (angolo === null || angolo < 90 || angolo > 360) {
    l.segna('avvolgimentoA', 'geometria');
    return { quote: null, angolo: null };
  }
  return { quote: { a, calata, d2 }, angolo };
}
