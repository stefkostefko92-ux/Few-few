// Поръчки към доставчици (docs/spec/ordini-fornitore.md) — ЧИСТО: преходите,
// предложението за поръчка, получаването и тоталът в центове.

import { z } from "zod";

export const STATI_ORDINE_FORNITORE = [
  "BOZZA",
  "INVIATO",
  "PARZIALE",
  "RICEVUTO",
  "ANNULLATO",
  "CHIUSO",
] as const;
export type StatoOrdineFornitore = (typeof STATI_ORDINE_FORNITORE)[number];

/** Етикетите на екрана — PARZIALE тук е „получено отчасти“, не „платено“. */
export const ETICHETTA_STATO_ORDINE_FORNITORE: Record<
  StatoOrdineFornitore,
  string
> = {
  BOZZA: "Bozza",
  INVIATO: "Inviato",
  PARZIALE: "Ricevuto in parte",
  RICEVUTO: "Ricevuto",
  ANNULLATO: "Annullato",
  CHIUSO: "Chiuso a saldo",
};

/**
 * Т. 1: на ръка — само изпращане и анулиране. `PARZIALE` и `RICEVUTO` се
 * влизат САМО през получаване: иначе състоянието казва „получено", а складът
 * не е мръднал.
 */
const MANUALI: Record<StatoOrdineFornitore, readonly StatoOrdineFornitore[]> = {
  BOZZA: ["INVIATO", "ANNULLATO"],
  INVIATO: ["ANNULLATO"],
  // Доставчикът няма да довърши: остатъкът се отписва с причина, складът не
  // мърда. Без този изход неполученото „чака“ завинаги и потиска предложението.
  PARZIALE: ["CHIUSO"],
  RICEVUTO: [],
  ANNULLATO: [],
  CHIUSO: [],
};

/** Причината при „Chiudi a saldo“ — задължителна, за одита и за човека след нас. */
export const MIN_MOTIVO_CHIUSURA = 5;

export function transizioneManualeAmmessa(
  da: StatoOrdineFornitore,
  a: StatoOrdineFornitore,
): boolean {
  return MANUALI[da].includes(a);
}

/** Т. 2: редовете се менят само в чернова. */
export function righeModificabili(stato: StatoOrdineFornitore): boolean {
  return stato === "BOZZA";
}

/** Получаване е възможно само за изпратена или частично получена поръчка. */
export function ricevibile(stato: StatoOrdineFornitore): boolean {
  return stato === "INVIATO" || stato === "PARZIALE";
}

export const SENZA_FORNITORE = null;

/** Таван на реда: и количество, и цена — правдоподобни за склад. */
export const QUANTITA_MASSIMA_RIGA = 1_000_000;

/**
 * Т. 3: под минимума, по `2 × минимум − наличност`, без вече поръчаното и
 * неполученото — артикулът не се поръчва два пъти. По доставчик, „без
 * доставчик" накрая; вътре — по реда на входа.
 */
export function propostaRiordino(
  articoli: readonly {
    id: string;
    quantita: number;
    sogliaMinima: number;
    fornitoreId: string | null;
  }[],
  inOrdine: ReadonlyMap<string, number>,
): {
  fornitoreId: string | null;
  righe: { articoloId: string; quantita: number }[];
}[] {
  const gruppi = new Map<
    string | null,
    { articoloId: string; quantita: number }[]
  >();
  for (const a of articoli) {
    if (a.quantita >= a.sogliaMinima) continue;
    const q = Math.min(
      2 * a.sogliaMinima - a.quantita - (inOrdine.get(a.id) ?? 0),
      QUANTITA_MASSIMA_RIGA,
    );
    if (q < 1) continue;
    const l = gruppi.get(a.fornitoreId) ?? [];
    l.push({ articoloId: a.id, quantita: q });
    gruppi.set(a.fornitoreId, l);
  }
  return [...gruppi.entries()]
    .sort(([a], [b]) => (a === null ? 1 : b === null ? -1 : 0))
    .map(([fornitoreId, righe]) => ({ fornitoreId, righe }));
}

/** Т. 4: до остатъка на реда; грешките — по ред, не тиха корекция. */
export function erroriRicevimento(
  righe: readonly { id: string; quantita: number; quantitaRicevuta: number }[],
  ricevute: readonly { rigaId: string; quantita: number }[],
): { rigaId: string; messaggio: string }[] {
  if (!ricevute.some((r) => r.quantita > 0))
    return [{ rigaId: "", messaggio: "Indicare almeno una quantità ricevuta" }];
  const perId = new Map(righe.map((r) => [r.id, r]));
  const visti = new Set<string>();
  const errori: { rigaId: string; messaggio: string }[] = [];
  for (const r of ricevute) {
    const riga = perId.get(r.rigaId);
    if (!riga) {
      errori.push({ rigaId: r.rigaId, messaggio: "Riga non dell'ordine" });
      continue;
    }
    if (visti.has(r.rigaId)) {
      errori.push({ rigaId: r.rigaId, messaggio: "Riga indicata due volte" });
      continue;
    }
    visti.add(r.rigaId);
    const residuo = riga.quantita - riga.quantitaRicevuta;
    if (!Number.isInteger(r.quantita) || r.quantita < 0)
      errori.push({ rigaId: r.rigaId, messaggio: "Quantità non valida" });
    else if (r.quantita > residuo)
      errori.push({
        rigaId: r.rigaId,
        messaggio: `Oltre l'ordinato: restano ${residuo}`,
      });
  }
  return errori;
}

/** Т. 5. */
export function statoDopoRicevimento(
  righe: readonly { quantita: number; quantitaRicevuta: number }[],
): "RICEVUTO" | "PARZIALE" {
  return righe.every((r) => r.quantitaRicevuta >= r.quantita)
    ? "RICEVUTO"
    : "PARZIALE";
}

/**
 * Цената от доставчик идва с до 4 десетични (винт по 0,0045 €): закръгляне
 * на ЦЕНАТА до цент преди умножението дава 1000 винта за 0,00 €. Затова
 * цената се пази в десетохилядни, а до цент се закръглява само РЕДЪТ.
 */
export const RE_PREZZO_FORNITORE = /^\d{1,8}(?:[.,]\d{1,4})?$/;

function decimillesimi(prezzo: string): number {
  const [i, f = ""] = prezzo.trim().replace(",", ".").split(".");
  return Number(i) * 10_000 + Number(f.padEnd(4, "0"));
}

/** Ред: количество × цена, half-up до цент. */
export function totaleRigaCents(quantita: number, prezzo: string): number {
  return Math.floor((quantita * decimillesimi(prezzo) + 50) / 100);
}

/** Тоталът — сума от редовете, всеки half-up до цент. */
export function totaleOrdineCents(
  righe: readonly { quantita: number; prezzoUnitario: string }[],
): number {
  return righe.reduce(
    (n, r) => n + totaleRigaCents(r.quantita, r.prezzoUnitario),
    0,
  );
}

export const rigaOrdineSchema = z.object({
  articoloId: z.string().uuid().nullish(),
  descrizione: z.string().trim().min(1).max(300),
  quantita: z.number().int().min(1).max(QUANTITA_MASSIMA_RIGA),
  prezzoUnitario: z
    .string()
    .trim()
    .regex(RE_PREZZO_FORNITORE, "Prezzo non valido (max 4 decimali)"),
});

/** Редове на поръчка — таванът е един и за ръчната, и за „Crea bozze“. */
export const MASSIMO_RIGHE_ORDINE = 200;

/** Тавaнът на колоната `totale` (Decimal(12,2)) в центове. */
export const TOTALE_MASSIMO_CENTS = 999_999_999_999;

export const righeOrdineSchema = z
  .array(rigaOrdineSchema)
  .min(1)
  .max(MASSIMO_RIGHE_ORDINE)
  .refine((r) => totaleOrdineCents(r) <= TOTALE_MASSIMO_CENTS, {
    message: "Totale dell'ordine oltre il massimo",
  });

/** Носи го всяка поръчка на хартия: цената е без ДДС, документът не е фискален. */
export const AVVERTENZA_ORDINE_FORNITORE =
  "Prezzi unitari IVA esclusa. Il presente ordine non costituisce documento fiscale: fa fede la fattura del fornitore.";
