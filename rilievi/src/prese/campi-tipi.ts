/**
 * Видовете на списъка на „Scheda presa impianto“ (campi.ts) — без база. Полето е текст (до тавана си), бележка,
 * дата, един избор или отметки; редът за контрол е „OK / ANOM. / N.D. / N.A.“ с бележка (скала `esito`) или
 * „Sì“ с бележка (скала `presenza` — приложенията). Ключът е формата на записа и на отпечатъка: не се маха и не се
 * преименува (подписаните документи биха загубили печата си); ново поле не мени отпечатъка на старите.
 */
export type Campo =
  | { k: string; tipo: 'testo'; max: number }
  | { k: string; tipo: 'nota'; max: number }
  | { k: string; tipo: 'data' }
  | { k: string; tipo: 'scelta'; opzioni: readonly string[] }
  | { k: string; tipo: 'spunte'; opzioni: readonly string[] };

export const SCALE = { esito: ['ok', 'anom', 'nd', 'na'], presenza: ['si'] } as const;
export type Scala = keyof typeof SCALE;

export interface Gruppo {
  k: string;
  /** false — групата няма заглавие (бележката в края на раздела). */
  titolo?: false;
  campi?: readonly Campo[];
  controlli?: readonly string[];
  scala?: Scala;
  /** Редовете за контрол имат втори ред с обяснение (`prese.aiuto.<ключ>`). */
  aiuto?: true;
  /** Регистърът на аномалиите (anomalie в базата, не в `dati`). */
  anomalie?: true;
}

export interface Sezione {
  k: string;
  gruppi: readonly Gruppo[];
}

/** Изходът на поемането (колоната `esito`); „nonPresa“ — от втория лист на собственика. */
export const ESITI = ['completata', 'documentiMancanti', 'riserve', 'sospesa', 'nonPresa'] as const;
export type Esito = (typeof ESITI)[number];
/** Изходите, които казват какво не е наред — искат „Sintesi finale“. */
export const ESITI_CON_SINTESI: readonly Esito[] = ['riserve', 'sospesa', 'nonPresa'];

export const PRIORITA = ['p0', 'p1', 'p2', 'p3'] as const;
export type Priorita = (typeof PRIORITA)[number];
export const MAX_ANOMALIE = 20;
/** Полетата на ред от регистъра на аномалиите и таваните им. */
export const CAMPI_ANOMALIA = { zona: 80, anomalia: 300, azione: 160, termine: 80 } as const;

export const testo = (k: string, max = 120): Campo => ({ k, tipo: 'testo', max });
export const nota = (k: string, max = 2000): Campo => ({ k, tipo: 'nota', max });
export const data = (k: string): Campo => ({ k, tipo: 'data' });
export const scelta = (k: string, opzioni: readonly string[]): Campo => ({
  k,
  tipo: 'scelta',
  opzioni,
});
export const spunte = (k: string, opzioni: readonly string[]): Campo => ({
  k,
  tipo: 'spunte',
  opzioni,
});
