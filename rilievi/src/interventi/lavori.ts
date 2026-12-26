import { z } from 'zod';

/**
 * „Rapporto di intervento“ (собственикът, 30 ноември 2026 — „Искам да преработиш напълно изгледа и текстовете на
 * bolla di intervento … за да нямат нищо общо с това, което са сега, за да нямаме проблеми с copyright“; изборът
 * му: „Rapporto per parti“). Без списък с номерирани точки: техникът пише какво е направил, ред по ред — частта на
 * уредбата (разделите на нашата карта), действието, описание с негови думи и количество. Отгоре — поводът и в
 * какво състояние е заварил уредбата, отдолу — в какво я оставя. Всички думи са наши. Без база.
 */

/** Поводът на посещението. */
export const MOTIVI = [
  'guasto',
  'bloccati',
  'programmata',
  'verifica',
  'allarme',
  'altro',
] as const;
export type Motivo = (typeof MOTIVI)[number];

/** В какво състояние е заварена уредбата. */
export const TROVATO = ['servizio', 'anomalie', 'fermo'] as const;
export type Trovato = (typeof TROVATO)[number];

/** В какво състояние се оставя. */
export const ESITI = ['servizio', 'ricontrollo', 'ricambi', 'sicurezza'] as const;
export type Esito = (typeof ESITI)[number];

/** Частите на уредбата — по разделите на нашата карта (schede/fields.ts). */
export const PARTI = [
  'quadro',
  'argano',
  'centralina',
  'funi',
  'limitatore',
  'portePiano',
  'porteCabina',
  'cabina',
  'bottoniere',
  'vano',
  'fossa',
  'locale',
  'allarme',
  'luci',
  'elettrico',
  'altro',
] as const;
export type Parte = (typeof PARTI)[number];

/** Какво е направено с частта. */
export const AZIONI = [
  'controllo',
  'regolazione',
  'pulizia',
  'riparazione',
  'sostituzione',
  'montaggio',
  'ripristino',
] as const;
export type Azione = (typeof AZIONI)[number];

export interface Lavoro {
  parte: Parte;
  azione: Azione;
  descrizione: string;
  quantita: string;
}

/** Най-много редове на един лист (листът е една страница A4); формата показва записаните и `RIGHE_VUOTE` празни. */
export const MAX_LAVORI = 20;
export const RIGHE_VUOTE = 3;
/** Индексите на редовете във формата, които сървърът чете (празните между тях не броят). */
export const MAX_INDICE = 40;
export const MAX = { descrizione: 160, quantita: 20 } as const;

/** Без управляващи знаци, интервалите събрани — редът е на един ред. */
const riga = (value: string): string =>
  value
    .replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();

const lavoroSchema = z.object({
  parte: z.enum(PARTI),
  azione: z.enum(AZIONI),
  descrizione: z.string().max(MAX.descrizione),
  quantita: z.string().max(MAX.quantita),
});

/** Записаното в базата — само валидните редове, в реда им, до `MAX_LAVORI`; другото отпада. */
export function lavoriSalvati(raw: unknown): Lavoro[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .flatMap((item) => {
      const parsed = lavoroSchema.safeParse(item);
      return parsed.success
        ? [
            {
              ...parsed.data,
              descrizione: riga(parsed.data.descrizione),
              quantita: riga(parsed.data.quantita),
            },
          ]
        : [];
    })
    .slice(0, MAX_LAVORI);
}

export type ErroreLavoro = 'required' | 'option' | 'tooLong' | 'troppi';

/**
 * Редовете от формата: `l-<i>-parte`, `l-<i>-azione`, `l-<i>-descrizione`, `l-<i>-quantita`. Празният ред (нищо
 * написано и избрано) отпада; започнат ред иска частта и действието. Грешките — по поле; над `MAX_LAVORI` — `troppi`.
 */
export function lavoriDalForm(
  body: Record<string, unknown>,
): { ok: true; lavori: Lavoro[] } | { ok: false; errors: Record<string, ErroreLavoro> } {
  const errors: Record<string, ErroreLavoro> = {};
  const lavori: Lavoro[] = [];
  for (let i = 0; i < MAX_INDICE; i += 1) {
    const testo = (campo: string) => {
      const value = body[`l-${i}-${campo}`];
      return typeof value === 'string' ? value : '';
    };
    const parte = testo('parte');
    const azione = testo('azione');
    const descrizione = riga(testo('descrizione'));
    const quantita = riga(testo('quantita'));
    if (!parte && !azione && !descrizione && !quantita) continue;
    const key = (campo: string) => `l-${i}-${campo}`;
    if (!parte) errors[key('parte')] = 'required';
    else if (!PARTI.some((p) => p === parte)) errors[key('parte')] = 'option';
    if (!azione) errors[key('azione')] = 'required';
    else if (!AZIONI.some((a) => a === azione)) errors[key('azione')] = 'option';
    if (descrizione.length > MAX.descrizione) errors[key('descrizione')] = 'tooLong';
    if (quantita.length > MAX.quantita) errors[key('quantita')] = 'tooLong';
    lavori.push({ parte: parte as Parte, azione: azione as Azione, descrizione, quantita });
  }
  if (lavori.length > MAX_LAVORI) errors.lavori = 'troppi';
  return Object.keys(errors).length ? { ok: false, errors } : { ok: true, lavori };
}

/** Редовете във вида на формата (за „Modifica“ и за върнатата форма). */
export function lavoriInForm(lavori: readonly Lavoro[]): Record<string, string> {
  const out: Record<string, string> = {};
  lavori.forEach((l, i) => {
    out[`l-${i}-parte`] = l.parte;
    out[`l-${i}-azione`] = l.azione;
    out[`l-${i}-descrizione`] = l.descrizione;
    out[`l-${i}-quantita`] = l.quantita;
  });
  return out;
}

/** Колко реда да покаже формата: записаните (или пратените) и още `RIGHE_VUOTE`, най-много `MAX_INDICE`. */
export function righeForm(values: Record<string, unknown>): number {
  let ultimo = -1;
  for (let i = 0; i < MAX_INDICE; i += 1)
    if (
      ['parte', 'azione', 'descrizione', 'quantita'].some((c) => {
        const v = values[`l-${i}-${c}`];
        return typeof v === 'string' && v.trim() !== '';
      })
    )
      ultimo = i;
  return Math.min(MAX_INDICE, Math.max(ultimo + 1 + RIGHE_VUOTE, RIGHE_VUOTE + 1));
}
