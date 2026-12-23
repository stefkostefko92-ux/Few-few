import { z } from 'zod';
import {
  datiRtCoerenti,
  datiRtShape,
  LIMITI_RT,
  leggiAvvolgimento,
  MOTORI,
  parseDatiRt,
} from './dati-rt.js';
import { CLASSE, CORDATURE } from './fune.js';
import { lettore, se, type ErroreCampo, type ErroriArgano, type Limiti } from './lettura.js';
import { CATENE, funeDi, FUNI_COMPENSAZIONE } from './tabelle.js';

export type { ErroreCampo, ErroriArgano };

/**
 * Входът на изчислението за аргано („RT-E MOD 10411-1“, листовете „Dati Generali“, „Macchina“ и „Funi“):
 * уредбата (товар, маси, скорост, ход, окачване, място на машината), новото аргано (задвижване, обороти
 * или скорост при VVVF, предавателно число, ролка, канал, обхват) и въжетата с компенсацията. Формата
 * праща низове („6,5“ и „6.5“ — едно и също); пази се JSON-ът от `datiSchema`, чете се с недоверие.
 * Добавеното после (2 ноември 2026) е по избор и липсва, когато е празно — записаното преди него се
 * чете както е: „cordatura“, нишките, формацията и класът на въже на ръка, компенсация на ръка; данните
 * от листа „Dati per RT“ и котите на ъгъла на обхват (19 декември 2026, `dati-rt.ts`); броят на
 * кабелите и теглото на един от тях на метър (23 декември 2026).
 */

export const SOSPENSIONI = ['1:1', '1:2', '1:4'] as const;
export const AZIONAMENTI = MOTORI;
export const GOLE = ['cuneo', 'semicircolare', 'semicircolare-intaglio'] as const;
export const COMPENSAZIONI = ['nessuna', 'catene', 'funi'] as const;

const numero = (min: number, max: number) => z.number().finite().min(min).max(max);

export const datiSchema = z
  .object({
    portata: numero(1, 20_000),
    massaCabina: numero(1, 30_000),
    massaContrappeso: numero(1, 40_000),
    /** Кабелите на кабината: колко са и kg/m на един — само за статичния товар; липсват — `caviDi`. */
    numeroCavi: z.number().int().min(1).max(10).optional(),
    massaCavo: numero(0.05, 20).optional(),
    velocita: numero(0.05, 10),
    corsa: numero(0, 500),
    sospensione: z.enum(SOSPENSIONI),
    macchina: z.enum(['alto', 'basso']),
    azionamento: z.enum(AZIONAMENTI),
    giriMotore: numero(1, 10_000).nullable(),
    velocitaVvvf: numero(0.05, 10).nullable(),
    motoreVvvf: z.union([z.literal(1000), z.literal(1500)]),
    rapportoA: z.union([z.literal(1), z.literal(2)]),
    rapportoB: numero(1, 200),
    diametroPuleggia: numero(50, 2_000),
    gola: z.enum(GOLE),
    angoloGola: numero(10, 120),
    angoloAvvolgimento: numero(90, 360),
    funiSostituzione: z.boolean(),
    funiNumero: z.number().int().min(1).max(20),
    fune: z.string().max(40),
    funeCordatura: z.enum(CORDATURE).optional(),
    funeAltro: z
      .object({
        d: numero(3, 40),
        sezione: numero(1, 2_000),
        rottura: numero(100, 2_000_000),
        massa: numero(0.01, 20),
        trefoli: z.number().int().min(3).max(12).optional(),
        formazione: z.string().min(1).max(40).optional(),
        classe: z.string().regex(CLASSE).optional(),
      })
      .nullable(),
    compensazione: z.enum(COMPENSAZIONI),
    compNumero: z.number().int().min(0).max(20),
    compMisura: numero(0, 40),
    /** Верига или въже за компенсация извън таблиците: мярката и линейната маса на ръка. */
    compAltro: z.object({ d: numero(3, 40), massa: numero(0.05, 20) }).optional(),
    compMetaCorsa: z.boolean(),
    massaTenditore: numero(0, 5_000),
    diametroTenditore: numero(0, 2_000),
    decelerazioneRidotta: z.boolean(),
    ...datiRtShape,
  })
  .strict()
  .refine((d) => (d.azionamento === 'VVVF' ? d.velocitaVvvf !== null : d.giriMotore !== null))
  .refine((d) => (d.fune === 'altro' ? d.funeAltro !== null : funeDi(d.fune) !== undefined))
  .refine(
    (d) =>
      d.compensazione === 'nessuna' ||
      d.compAltro !== undefined ||
      misuraCompensazione(d.compensazione, d.compMisura) !== undefined,
  )
  .refine(datiRtCoerenti);

export type DatiArgano = z.output<typeof datiSchema>;

export function misuraCompensazione(tipo: 'catene' | 'funi', d: number) {
  return (tipo === 'catene' ? CATENE : FUNI_COMPENSAZIONE).find((m) => m.d === d);
}

/** Записаното изчисление — каквото и да е в базата, или валидно, или нищо. */
export function datiSalvati(json: unknown): DatiArgano | null {
  const parsed = datiSchema.safeParse(json);
  return parsed.success ? parsed.data : null;
}

const LIMITI: Limiti = {
  portata: [1, 20_000],
  massaCabina: [1, 30_000],
  massaContrappeso: [1, 40_000],
  numeroCavi: [1, 10, true],
  massaCavo: [0.05, 20],
  velocita: [0.05, 10],
  corsa: [0, 500],
  giriMotore: [1, 10_000],
  velocitaVvvf: [0.05, 10],
  rapportoB: [1, 200],
  diametroPuleggia: [50, 2_000],
  angoloGola: [10, 120],
  angoloAvvolgimento: [90, 360],
  funiNumero: [1, 20, true],
  compNumero: [0, 20, true],
  compMisura: [0, 40],
  massaTenditore: [0, 5_000],
  diametroTenditore: [0, 2_000],
  altroD: [3, 40],
  altroSezione: [1, 2_000],
  altroRottura: [100, 2_000_000],
  altroMassa: [0.01, 20],
  altroTrefoli: [3, 12, true],
  compAltroD: [3, 40],
  compAltroMassa: [0.05, 20],
  ...LIMITI_RT,
};

export const limiteDi = (campo: string): [number, number] => {
  const [min, max] = LIMITI[campo]!;
  return [min, max];
};

/** Формата → входът на изчислението и грешките по поле (името на полето във формата). */
export function parseDatiArgano(body: Record<string, unknown>): {
  dati: DatiArgano | null;
  errori: ErroriArgano;
} {
  const errori: ErroriArgano = {};
  const l = lettore(body, errori, LIMITI);
  const { num, opt, tra, testo, classe } = l;
  const funeCordatura =
    body.funeCordatura === undefined || body.funeCordatura === ''
      ? null
      : opt('funeCordatura', CORDATURE);
  const azionamento = opt('azionamento', AZIONAMENTI);
  const fune =
    typeof body.fune === 'string' && (body.fune === 'altro' || funeDi(body.fune))
      ? body.fune
      : null;
  if (fune === null) errori.fune = 'option';
  const compensazione = opt('compensazione', COMPENSAZIONI);
  const conComp = compensazione !== null && compensazione !== 'nessuna';
  // „altro“ в мерките — верига или въже извън таблиците: мярката и масата на ръка.
  const misuraAltra = conComp && body.compMisura === 'altro';
  const compMisura = conComp && !misuraAltra ? num('compMisura', true) : 0;
  if (
    conComp &&
    !misuraAltra &&
    compMisura !== null &&
    !misuraCompensazione(compensazione, compMisura)
  )
    errori.compMisura = 'option';
  const macchina = opt('macchina', ['alto', 'basso'] as const);
  const diametroPuleggia = num('diametroPuleggia', true);
  // Котите на обхвата дават ъгъла (машина горе); без тях — ъгълът, написан на ръка.
  const avvolgimento = leggiAvvolgimento(l, macchina, diametroPuleggia);
  const candidato = {
    portata: num('portata', true),
    massaCabina: num('massaCabina', true),
    massaContrappeso: num('massaContrappeso', true),
    ...se('numeroCavi', num('numeroCavi', false)),
    ...se('massaCavo', num('massaCavo', false)),
    velocita: num('velocita', true),
    corsa: num('corsa', true),
    sospensione: opt('sospensione', SOSPENSIONI),
    macchina,
    azionamento,
    giriMotore: num('giriMotore', azionamento !== 'VVVF'),
    velocitaVvvf: num('velocitaVvvf', azionamento === 'VVVF'),
    // Мотор 1000/1500 rpm трябва само при инвертор (честотата); иначе не се гледа.
    motoreVvvf:
      azionamento === 'VVVF' || body.motoreVvvf ? tra('motoreVvvf', [1000, 1500] as const) : 1500,
    rapportoA: tra('rapportoA', [1, 2] as const),
    rapportoB: num('rapportoB', true),
    diametroPuleggia,
    gola: opt('gola', GOLE),
    angoloGola: num('angoloGola', true),
    angoloAvvolgimento: avvolgimento ? avvolgimento.angolo : num('angoloAvvolgimento', true),
    funiSostituzione: body.funiSostituzione === 'si',
    funiNumero: num('funiNumero', true),
    fune,
    ...se('funeCordatura', funeCordatura),
    funeAltro:
      fune === 'altro'
        ? {
            d: num('altroD', true),
            sezione: num('altroSezione', true),
            rottura: num('altroRottura', true),
            massa: num('altroMassa', true),
            ...se('trefoli', num('altroTrefoli', false)),
            ...se('formazione', testo('altroFormazione', 40)),
            ...se('classe', classe('altroClasse')),
          }
        : null,
    compensazione,
    compNumero: conComp ? num('compNumero', true) : 0,
    compMisura,
    ...(misuraAltra
      ? { compAltro: { d: num('compAltroD', true), massa: num('compAltroMassa', true) } }
      : {}),
    compMetaCorsa: body.compMetaCorsa === 'si',
    massaTenditore: num('massaTenditore', false) ?? 0,
    diametroTenditore: num('diametroTenditore', false) ?? 0,
    decelerazioneRidotta: body.decelerazioneRidotta === 'si',
    ...parseDatiRt(l),
    ...se('avvolgimento', avvolgimento?.quote ?? null),
  };
  if (Object.keys(errori).length) return { dati: null, errori };
  // Каквото мина проверките по поле, минава и схемата; иначе формата е подправена.
  const parsed = datiSchema.safeParse(candidato);
  return parsed.success ? { dati: parsed.data, errori } : { dati: null, errori: { _: 'option' } };
}
