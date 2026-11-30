/**
 * Скоростта на сработване на ограничителя по нормата при колаудото (собственикът, 30 ноември 2026 — изчислението
 * е направено наново от двата му файла: листът „Limitatore“ на „RT-E MOD 10411-1“ vers. 1.36 и бележката
 * „Paracadute e intervento limitatore in base al collaudo“). Без база — tests/limitatore-rt-e.test.ts (клетките на
 * листа) и tests/limitatore-norme.test.ts.
 *
 * Обхватът е този на RT-E (решението на собственика): уредби с колаудо до 1999 — UNI 10411-1:2024, т. 18 (новият
 * ограничител задейства парашута в границите на нормата при монтажа; `../norme-ascensori/uni-10411-1-2024.md:365`).
 * След 1999 листът пише да се ползва RT за UNI 10411-11 — тук също нищо не се смята.
 *
 * - Нормата по годината („Dati Generali“ F39, O45:O47): ≤ 1963 — D.Lgt. 600/1945; ≤ 1987 — D.P.R. 1497/1963;
 *   ≤ 1999 — D.M. 587/1987. В граничните години листът взима по-старата; страницата казва да се провери денят.
 * - Горната граница (H90): D.Lgt. 600/1945, art. 25 (по листа — стойността не е в бележките на Асансьорчика):
 *   Vn + 40 %; D.P.R. 1497/1963, art. 32.2 (`anacam-quaderno-dpr1497-en8120-parte1.md:258`–`:261`): V ≤ 0,60 m/s
 *   — под 0,85 m/s, до 1,50 — +40 %, до 2,50 — +33 %, над — +25 % (включено); D.M. 587/1987, all. I, B 9.9.1
 *   (`uni-10411-1-2008.md:820`): преди 0,80 (клинове), 1 (ролки), 1,5 (амортизиран, прогресивен до 1 m/s), а за
 *   прогресивния над 1 m/s — **1,25·(v + 0,25)/v**, изключено: формулата от снимката на собственика (30 ноември
 *   2026 — „Използвай тази формула, тази от нормативите е грешна“; избрана изрично след сметката, че над ~1,3 m/s
 *   няма стойност между 115 % от Vn и нея, а между 1,00 и 1,05 m/s дава повече от 1,25·v + 0,25/v на бележките).
 *   Листът смята 1,25·(v + 0,25/v) (S96), бележките на Асансьорчика — 1,25·v + 0,25/v.
 * - Долната граница (H87, S98): само D.M. 587/1987 — 115 % от Vn (включено, B 9.9.1); D.P.R. 1497/1963 няма
 *   (`:262`), D.Lgt. 600/1945 — също няма в листа.
 * - Допустимият парашут — таблиците на бележката (листът не го проверява): D.P.R. 1497/1963 — над 0,85 m/s само
 *   прогресивен (art. 32.3, `:238`); D.M. 587/1987 — моментален до 0,63, с амортизиран ефект до 1,00, над това
 *   прогресивен (B 9.8.2.1, `uni-10411-1-2008.md:799`); D.Lgt. 600/1945 — нищо.
 * - Стойностите за настройка — с 2 знака, никога извън границата: долната нагоре, горната включена надолу, а
 *   изключената — последната стойност под нея (листът пише „< 0,85“ като 0,84 — V109). Числото — с 15 значещи
 *   цифри, като електронната таблица.
 */

export const NORME = ['dlgt-600-1945', 'dpr-1497-1963', 'dm-587-1987'] as const;
export type Norma = (typeof NORME)[number];

/** „Dati Generali“ O45:O47 — последната година на всяка норма. */
export const ULTIMO_ANNO: Readonly<Record<Norma, number>> = {
  'dlgt-600-1945': 1963,
  'dpr-1497-1963': 1987,
  'dm-587-1987': 1999,
};

/** Годините, в които се срещат две норми — листът взима по-старата. */
const CONFINI = new Set(Object.values(ULTIMO_ANNO));

/** Нормата при колаудото; null — след 1999 (CE: UNI 10411-11, извън този лист). */
export function normaDelCollaudo(anno: number): Norma | null {
  return NORME.find((n) => anno <= ULTIMO_ANNO[n]) ?? null;
}

export const annoDiConfine = (anno: number): boolean => CONFINI.has(anno);

/** Видът на парашута на кабината (TABELLE B66:B69; „с амортизиран ефект“ — S95 и бележката). */
export const TIPI_PARACADUTE = ['cunei', 'rulli', 'ammortizzato', 'progressivo'] as const;
export type TipoParacadute = (typeof TIPI_PARACADUTE)[number];

export type Ammissione = 'ammesso' | 'serveAmmortizzato' | 'serveProgressivo';

/** Допустим ли е парашутът при тази скорост (таблиците на бележката). */
export function ammissione(norma: Norma, vn: number, tipo: TipoParacadute): Ammissione {
  if (tipo === 'progressivo' || norma === 'dlgt-600-1945') return 'ammesso';
  if (norma === 'dpr-1497-1963') return vn <= 0.85 ? 'ammesso' : 'serveProgressivo';
  if (tipo === 'ammortizzato') return vn <= 1 ? 'ammesso' : 'serveProgressivo';
  return vn <= 0.63 ? 'ammesso' : vn <= 1 ? 'serveAmmortizzato' : 'serveProgressivo';
}

/** Числото с 15 значещи цифри — колкото пази електронната таблица. */
const quindici = (x: number): number => Number(x.toPrecision(15));

/** `ROUND(x; n)` — половината встрани от нулата. */
export function arrotonda(x: number, n: number): number {
  const f = 10 ** n;
  return (Math.sign(x) * Math.round(quindici(Math.abs(x) * f))) / f;
}

/** `ROUNDUP(x; n)` — встрани от нулата. */
export function arrotondaSu(x: number, n: number): number {
  const f = 10 ** n;
  return (Math.sign(x) * Math.ceil(quindici(Math.abs(x) * f))) / f;
}

/** `ROUNDDOWN(x; n)` — към нулата. */
export function arrotondaGiu(x: number, n: number): number {
  const f = 10 ** n;
  return (Math.sign(x) * Math.floor(quindici(Math.abs(x) * f))) / f;
}

export interface Soglia {
  valore: number;
  incluso: boolean;
}

export interface LimitiIntervento {
  /** Долната граница (D.M. 587/1987 — 115 % от Vn, включена); другите норми нямат. */
  min: Soglia | null;
  max: Soglia;
  /** Горната е Vn + този процент (D.Lgt. 600/1945, D.P.R. 1497/1963 над 0,60 m/s). */
  aumento: number | null;
  /** Горната е 1,25·(v + 0,25)/v (прогресивен над 1 m/s, D.M. 587/1987 — формулата на собственика). */
  formula: boolean;
  /** Първата стойност с 2 знака не под долната. */
  min2: number | null;
  /** Последната стойност с 2 знака в горната граница. */
  max2: number;
  /** Има стойност между двете (B27 — „VELOCITÀ NON VERIFICATA“, когато няма). */
  verificata: boolean;
}

interface Massimo {
  max: Soglia;
  aumento: number | null;
  formula: boolean;
}

const fisso = (valore: number): Massimo => ({
  max: { valore, incluso: false },
  aumento: null,
  formula: false,
});

const piu = (vn: number, aumento: number): Massimo => ({
  max: { valore: vn * (1 + aumento / 100), incluso: true },
  aumento,
  formula: false,
});

function massimo(norma: Norma, vn: number, tipo: TipoParacadute): Massimo {
  if (norma === 'dlgt-600-1945') return piu(vn, 40);
  if (norma === 'dpr-1497-1963') {
    if (vn <= 0.6) return fisso(0.85);
    return piu(vn, vn <= 1.5 ? 40 : vn <= 2.5 ? 33 : 25);
  }
  if (tipo === 'cunei') return fisso(0.8);
  if (tipo === 'rulli') return fisso(1);
  if (tipo === 'progressivo' && vn > 1)
    return {
      max: { valore: (1.25 * (vn + 0.25)) / vn, incluso: false },
      aumento: null,
      formula: true,
    };
  return fisso(1.5);
}

/** Границите на V1 по нормата и вида (без проверката дали видът е допустим — `ammissione`). */
export function limitiDiIntervento(
  norma: Norma,
  vn: number,
  tipo: TipoParacadute,
): LimitiIntervento {
  const { max, aumento, formula } = massimo(norma, vn, tipo);
  const min: Soglia | null = norma === 'dm-587-1987' ? { valore: vn * 1.15, incluso: true } : null;
  const netto = arrotonda(max.valore, 10);
  const max2 = max.incluso ? arrotondaGiu(netto, 2) : arrotonda(arrotondaSu(netto, 2) - 0.01, 2);
  const min2 = min ? arrotondaSu(arrotonda(min.valore, 10), 2) : null;
  return { min, max, aumento, formula, min2, max2, verificata: min2 === null || min2 <= max2 };
}

/**
 * Контактът за свръхскорост на новия ограничител (UNI EN 81-20:2020, 5.6.2.2.1.6 a) — листът, D55–D62): преди
 * V1, а до 1 m/s — най-късно при V1.
 */
export const contattoElettrico = (vn: number): 'prima' | 'alPiuTardi' =>
  vn > 1 ? 'prima' : 'alPiuTardi';
