import { z } from 'zod';
import { numeriDi } from '../ordini/collegati.js';
import type { Valori } from '../ordini/valori.js';
import type { DatiLimitatore } from './calcolo.js';
import { FUNI, LIMITATORI, type SceltaFune, type SceltaLimitatore } from './fune.js';
import { ULTIMO_ANNO, TIPI_PARACADUTE } from './norme.js';

/**
 * Входът на изчислението за ограничителя (RT-E 1.36): годината на колаудото, Vn и парашутът — задължителни;
 * ограничителят и въжето — по избор, но двете заедно (проверката на въжето иска и двете), от таблиците или на
 * ръка („altro“: силата и ролката; диаметърът и разрушителното усилие — задължителни, нишките и формацията — не).
 * Колаудо след 1999 е грешка на полето — уредбата е CE, изчислението ѝ е по UNI 10411-11 (листът — I39). Формата
 * праща низове: „1,6“ = „1.6“, цели числа и с точка за хилядите („25.400“). Пази се JSON-ът от `datiSchema`, чете се
 * с недоверие — записът на старото изчисление (vn, tipo, norma, intervento) не е това изчисление.
 */

export const ANNO_ULTIMO = ULTIMO_ANNO['dm-587-1987'];

export const LIMITI = {
  anno: [1850, 2100],
  vn: [0.01, 20],
  limForza: [1, 100_000],
  limPuleggia: [10, 2000],
  funeDiametro: [1, 40],
  funeCarico: [1, 1_000_000],
  funeTrefoli: [1, 50],
} as const satisfies Record<string, readonly [number, number]>;

export const MAX_TESTO = 60;

/**
 * Управляващите и невидимите знаци — C0, DEL, C1, нулевите ширини и посоката (bidi: RLO и пр. обръщат на
 * страницата и в PDF-а реда на целия ред с Fad и D; ревюто на Кодаджията). Формата ги маха, записът с тях не се чете.
 */
const INVISIBILI =
  /[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2060-\u2064\u2066-\u2069\ufeff]/;
const INVISIBILI_TUTTI = new RegExp(INVISIBILI.source, 'g');
const testoPulito = z
  .string()
  .min(1)
  .max(MAX_TESTO)
  .refine((x) => !INVISIBILI.test(x));

const IDS_LIMITATORI = new Set(LIMITATORI.map((l) => l.id));
const IDS_FUNI = new Set(FUNI.map((f) => f.id));

const tra = (k: keyof typeof LIMITI) => z.number().finite().min(LIMITI[k][0]).max(LIMITI[k][1]);

const limitatoreSchema = z.union([
  z.object({ id: z.string().refine((id) => IDS_LIMITATORI.has(id)) }),
  z.object({
    altro: z.object({
      nome: testoPulito.nullable(),
      forza: tra('limForza').int(),
      puleggia: tra('limPuleggia'),
    }),
  }),
]);

const funeSchema = z.union([
  z.object({ id: z.string().refine((id) => IDS_FUNI.has(id)) }),
  z.object({
    altro: z.object({
      diametro: tra('funeDiametro'),
      carico: tra('funeCarico').int(),
      trefoli: tra('funeTrefoli').int().nullable(),
      formazione: testoPulito.nullable(),
    }),
  }),
]);

export const datiSchema = z
  .object({
    anno: z.number().int().min(LIMITI.anno[0]).max(ANNO_ULTIMO),
    vn: tra('vn'),
    tipo: z.enum(TIPI_PARACADUTE),
    limitatore: limitatoreSchema.nullable().default(null),
    fune: funeSchema.nullable().default(null),
  })
  .refine((d) => (d.limitatore === null) === (d.fune === null));

/** Записаното изчисление — каквото и да е в базата, или валидно, или нищо. */
export function datiSalvati(json: unknown): DatiLimitatore | null {
  const parsed = datiSchema.safeParse(json);
  return parsed.success ? parsed.data : null;
}

export type ErroreCampo =
  'required' | 'decimal' | 'intero' | 'range' | 'option' | 'dopo1999' | 'coppia' | 'tooLong';

export const CAMPI = [
  'anno',
  'vn',
  'tipo',
  'limitatore',
  'limNome',
  'limForza',
  'limPuleggia',
  'fune',
  'funeDiametro',
  'funeCarico',
  'funeTrefoli',
  'funeFormazione',
] as const;
export type Campo = (typeof CAMPI)[number];
export type ErroriLimitatore = Partial<Record<Campo, ErroreCampo>>;
export type ValoriForm = Record<string, string>;

const stringa = (raw: unknown): string | null => (typeof raw === 'string' ? raw.trim() : null);

/** Десетично число: празно → null, „1,6“ = „1.6“, до 4 знака след запетаята. */
function leggiDecimale(raw: unknown): number | null | 'decimal' {
  if (raw === undefined || raw === null) return null;
  const s = stringa(raw);
  if (s === null) return 'decimal';
  if (s === '') return null;
  const n = s.replace(',', '.');
  return /^\d{1,7}(\.\d{1,4})?$/.test(n) ? Number(n) : 'decimal';
}

/** Цяло число: празно → null; „25400“, „25.400“, „25 400“. */
function leggiIntero(raw: unknown): number | null | 'intero' {
  if (raw === undefined || raw === null) return null;
  const s = stringa(raw);
  if (s === null) return 'intero';
  if (s === '') return null;
  if (/^\d{1,9}$/.test(s)) return Number(s);
  return /^\d{1,3}([. ]\d{3}){1,2}$/.test(s) ? Number(s.replace(/[. ]/g, '')) : 'intero';
}

/** Текст по избор: празно → null, без управляващи знаци. */
function leggiTesto(raw: unknown): string | null | 'tooLong' {
  const s = stringa(raw)?.replace(INVISIBILI_TUTTI, '').trim() ?? '';
  if (s === '') return null;
  return s.length > MAX_TESTO ? 'tooLong' : s;
}

type Lettore = typeof leggiDecimale | typeof leggiIntero;

/** Числото на полето в границите му; грешката — в `errori`. */
function numero(
  body: Record<string, unknown>,
  campo: keyof typeof LIMITI & Campo,
  leggi: Lettore,
  errori: ErroriLimitatore,
  obbligatorio = true,
): number | null {
  const v = leggi(body[campo]);
  if (v === null) {
    if (obbligatorio) errori[campo] = 'required';
    return null;
  }
  if (typeof v === 'string') {
    errori[campo] = v;
    return null;
  }
  const [min, max] = LIMITI[campo];
  if (v < min || v > max) {
    errori[campo] = 'range';
    return null;
  }
  return v;
}

function testo(body: Record<string, unknown>, campo: Campo, errori: ErroriLimitatore) {
  const v = leggiTesto(body[campo]);
  if (v === 'tooLong') {
    errori[campo] = 'tooLong';
    return null;
  }
  return v;
}

/** Изборът от падащ списък: празно → null, непознато → грешка. */
function scelta(raw: unknown, ammessi: Set<string>): string | null | 'option' {
  if (raw === undefined || raw === null || raw === '') return null;
  return typeof raw === 'string' && (raw === 'altro' || ammessi.has(raw)) ? raw : 'option';
}

function leggiLimitatore(
  body: Record<string, unknown>,
  errori: ErroriLimitatore,
): SceltaLimitatore | null | 'option' {
  const id = scelta(body.limitatore, IDS_LIMITATORI);
  if (id !== 'altro') return id === null || id === 'option' ? id : { id };
  const nome = testo(body, 'limNome', errori);
  const forza = numero(body, 'limForza', leggiIntero, errori);
  const puleggia = numero(body, 'limPuleggia', leggiDecimale, errori);
  return forza !== null && puleggia !== null ? { altro: { nome, forza, puleggia } } : null;
}

function leggiFune(
  body: Record<string, unknown>,
  errori: ErroriLimitatore,
): SceltaFune | null | 'option' {
  const id = scelta(body.fune, IDS_FUNI);
  if (id !== 'altro') return id === null || id === 'option' ? id : { id };
  const diametro = numero(body, 'funeDiametro', leggiDecimale, errori);
  const carico = numero(body, 'funeCarico', leggiIntero, errori);
  const trefoli = numero(body, 'funeTrefoli', leggiIntero, errori, false);
  const formazione = testo(body, 'funeFormazione', errori);
  return diametro !== null && carico !== null
    ? { altro: { diametro, carico, trefoli, formazione } }
    : null;
}

/** Формата → входът на изчислението и грешките по поле. */
export function parseDatiLimitatore(body: Record<string, unknown>): {
  dati: DatiLimitatore | null;
  errori: ErroriLimitatore;
} {
  const errori: ErroriLimitatore = {};
  // След 1999 — винаги „dopo1999“ (и над горната граница на полето: иначе подканата би водила към 2000–2100).
  const grezzo = leggiIntero(body.anno);
  const anno =
    typeof grezzo === 'number' && grezzo > ANNO_ULTIMO
      ? ((errori.anno = 'dopo1999'), null)
      : numero(body, 'anno', leggiIntero, errori);
  const vn = numero(body, 'vn', leggiDecimale, errori);
  const tipo = TIPI_PARACADUTE.find((t) => t === body.tipo);
  if (!tipo) errori.tipo = body.tipo === undefined || body.tipo === '' ? 'required' : 'option';
  const limitatore = leggiLimitatore(body, errori);
  const fune = leggiFune(body, errori);
  if (limitatore === 'option') errori.limitatore = 'option';
  if (fune === 'option') errori.fune = 'option';
  // Двете заедно: избран ограничител без въже (или обратното) е грешка на липсващото.
  const sceltoLimitatore = body.limitatore !== undefined && body.limitatore !== '';
  const sceltaFune = body.fune !== undefined && body.fune !== '';
  if (sceltoLimitatore && !sceltaFune) errori.fune = 'coppia';
  if (sceltaFune && !sceltoLimitatore) errori.limitatore = 'coppia';
  if (
    Object.keys(errori).length > 0 ||
    anno === null ||
    vn === null ||
    !tipo ||
    limitatore === 'option' ||
    fune === 'option'
  )
    return { dati: null, errori };
  return { dati: { anno, vn, tipo, limitatore, fune }, errori };
}

const virgola = (n: number) => String(n).replace('.', ',');

/** Записаното изчисление като стойности на формата (десетичните — със запетая). */
export function formDaDati(d: DatiLimitatore): ValoriForm {
  const v: ValoriForm = { anno: String(d.anno), vn: virgola(d.vn), tipo: d.tipo };
  if (d.limitatore && 'id' in d.limitatore) v.limitatore = d.limitatore.id;
  else if (d.limitatore) {
    const a = d.limitatore.altro;
    Object.assign(v, {
      limitatore: 'altro',
      limNome: a.nome ?? '',
      limForza: String(a.forza),
      limPuleggia: virgola(a.puleggia),
    });
  }
  if (d.fune && 'id' in d.fune) v.fune = d.fune.id;
  else if (d.fune) {
    const a = d.fune.altro;
    Object.assign(v, {
      fune: 'altro',
      funeDiametro: virgola(a.diametro),
      funeCarico: String(a.carico),
      funeTrefoli: a.trefoli === null ? '' : String(a.trefoli),
      funeFormazione: a.formazione ?? '',
    });
  }
  return v;
}

/**
 * Първото отваряне от картата: годината — „Anno di installazione“ на картата (след 1999 маршрутът казва още при
 * отварянето защо не се смята), Vn — скоростта от „Modulo rilievi dati argani“; парашутът, ограничителят и въжето се избират.
 */
export function prefillLimitatore(
  scheda: { annoInstallazione: number | null },
  argano: Valori | null,
): ValoriForm {
  const v: ValoriForm = {};
  const anno = scheda.annoInstallazione;
  if (anno !== null && Number.isInteger(anno) && anno >= LIMITI.anno[0] && anno <= LIMITI.anno[1])
    v.anno = String(anno);
  const velocita = argano?.velocita;
  const [vn] = typeof velocita === 'string' ? numeriDi(velocita) : [];
  if (vn !== undefined && vn >= LIMITI.vn[0] && vn <= LIMITI.vn[1]) v.vn = virgola(vn);
  return v;
}
