import { SEZIONI_CHIUSURA } from './campi-chiusura.js';
import { SEZIONI_GENERALI } from './campi-generali.js';
import { SEZIONI_TECNICHE } from './campi-tecniche.js';
import { SCALE, type Campo, type Scala, type Sezione } from './campi-tipi.js';

export {
  CAMPI_ANOMALIA,
  ESITI,
  ESITI_CON_SINTESI,
  MAX_ANOMALIE,
  PRIORITA,
  SCALE,
  type Campo,
  type Esito,
  type Gruppo,
  type Priorita,
  type Scala,
  type Sezione,
} from './campi-tipi.js';

/**
 * ЕДИНСТВЕНИЯТ списък на „Scheda presa impianto“ (собственикът, 20 декември 2026 — професионалният лист „B“ и три
 * неща от „A“): разделите, групите, полетата и редовете за контрол в реда на листа. Оттук се строят формата,
 * страницата, PDF-ът, отпечатъкът и четенето на базата. Надписите — `locales/it/prese.json`
 * (`prese.sezione.*`, `prese.gruppo.*`, `prese.campo.*`, `prese.opzione.<поле>.<опция>`, `prese.controllo.*`,
 * `prese.aiuto.*`); тестът хваща липсващите. Нов ред — само добавяне: ключ не се маха и не се преименува.
 */
export const SEZIONI: readonly Sezione[] = [
  ...SEZIONI_GENERALI,
  ...SEZIONI_TECNICHE,
  ...SEZIONI_CHIUSURA,
];

/** Полетата с колона в базата (списъкът, търсенето); другите са в `dati`. */
export const COLONNE = [
  'data',
  'cliente',
  'indirizzo',
  'matricola',
  'numeroImpianto',
  'esito',
] as const;
export type Colonna = (typeof COLONNE)[number];

export interface Controllo {
  k: string;
  scala: Scala;
  aiuto: boolean;
}

/** Полетата с подсказка под себе си (`prese.campoAiuto.<ключ>`); групите — `prese.gruppoAiuto.<ключ>`. */
export const AIUTO_CAMPI: ReadonlySet<string> = new Set([
  'sintesi',
  'motivazione',
  'mancantiPrecedente',
  'differenze',
]);
export const AIUTO_GRUPPI: ReadonlySet<string> = new Set([
  'subentro',
  'precedente',
  'comunicazioni',
  'allegati',
]);

/** Бележката до ред за контрол. */
export const MAX_NOTA_CONTROLLO = 300;

export const CAMPI: readonly Campo[] = SEZIONI.flatMap((s) =>
  s.gruppi.flatMap((g) => g.campi ?? []),
);

export const CONTROLLI: readonly Controllo[] = SEZIONI.flatMap((s) =>
  s.gruppi.flatMap((g) =>
    (g.controlli ?? []).map((k) => ({ k, scala: g.scala ?? 'esito', aiuto: g.aiuto === true })),
  ),
);

const COLONNE_SET: ReadonlySet<string> = new Set(COLONNE);
export const isColonna = (k: string): k is Colonna => COLONNE_SET.has(k);

/** Полетата в `dati` (без колоните), в реда на листа. */
export const CAMPI_DATI: readonly Campo[] = CAMPI.filter((c) => !isColonna(c.k));

export const campoDi = new Map(CAMPI.map((c) => [c.k, c]));
export const controlloDi = new Map(CONTROLLI.map((c) => [c.k, c]));

/** Стойностите на скалата на ред за контрол. */
export const valoriScala = (scala: Scala): readonly string[] => SCALE[scala];

// Грешка в списъка е грешка в кода: два еднакви ключа биха смесили два отговора в един — процесът не тръгва.
{
  const visti = new Set<string>();
  for (const k of [...CAMPI.map((c) => c.k), ...CONTROLLI.map((c) => c.k)]) {
    if (visti.has(k)) throw new Error(`prese: ключът ${k} е два пъти в списъка`);
    visti.add(k);
  }
  for (const k of COLONNE) if (!campoDi.has(k)) throw new Error(`prese: колоната ${k} не е поле`);
}
