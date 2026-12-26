// Предписанията от проверката на органа — чистите правила
// (docs/spec/prescrizioni.md). Без база и без часовник по подразбиране:
// моментът се подава отвън, иначе границата „15 дни" не може да се провери.

export type EsitoVerifica = "POSITIVO" | "CON_PRESCRIZIONI" | "NEGATIVO";

/** Последните дни преди срока: приоритетът става URGENTE, тръгва писмо. */
export const GIORNI_PREAVVISO = 15;

export const MIN_TESTO_PRESCRIZIONI = 5;

const ROMA = "Europe/Rome";

/** „ГГГГ-ММ-ДД" на деня в Рим — календарният ден, в който живее фирмата. */
function giornoRoma(t: Date): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: ROMA,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(t);
}

function dataRoma(t: Date): string {
  const [a, m, g] = giornoRoma(t).split("-");
  return `${g}/${m}/${a}`;
}

/**
 * Т. 1. Връща нарушенията като пътища към полетата — `entities.ts` ги
 * превръща в 400 с обяснение, интерфейсът ги показва до полето.
 */
export function erroriPrescrizioni(v: {
  esito: EsitoVerifica;
  data: Date;
  prescrizioni?: string | null;
  scadenzaPrescrizioni?: Date | null;
}): { path: "prescrizioni" | "scadenzaPrescrizioni"; message: string }[] {
  const errori: {
    path: "prescrizioni" | "scadenzaPrescrizioni";
    message: string;
  }[] = [];
  if (v.esito === "CON_PRESCRIZIONI") {
    if ((v.prescrizioni ?? "").trim().length < MIN_TESTO_PRESCRIZIONI)
      errori.push({
        path: "prescrizioni",
        message: "Indicare le prescrizioni dell'organismo",
      });
    if (!v.scadenzaPrescrizioni)
      errori.push({
        path: "scadenzaPrescrizioni",
        message: "Indicare il termine per le prescrizioni",
      });
  }
  if (
    v.scadenzaPrescrizioni &&
    giornoRoma(v.scadenzaPrescrizioni) < giornoRoma(v.data)
  )
    errori.push({
      path: "scadenzaPrescrizioni",
      message: "Il termine non può precedere la data della verifica",
    });
  return errori;
}

/**
 * Полунощ на днешния ден в Рим, като момент. Срок преди него е просрочен —
 * същото правило като `statoPrescrizioni`, но изразимо в заявка към базата.
 */
export function mezzanotteRoma(oggi: Date): Date {
  const giorno = giornoRoma(oggi);
  const [a, m, g] = giorno.split("-").map(Number);
  // Рим е UTC+1 или UTC+2: полунощ е 23:00 или 22:00 UTC предишния ден.
  for (const ore of [1, 2]) {
    const t = new Date(Date.UTC(a, m - 1, g) - ore * 3_600_000);
    if (
      giornoRoma(t) === giorno &&
      giornoRoma(new Date(t.getTime() - 1)) !== giorno
    )
      return t;
  }
  /* c8 ignore next -- Рим няма друго отместване. */
  throw new Error("fuso orario di Roma inatteso");
}

/** Т. 2: има ли какво да се изпълни. При „positivo" текстът е бележка. */
export function generaOrdinePrescrizioni(
  esito: EsitoVerifica,
  prescrizioni: string | null | undefined,
): boolean {
  return esito !== "POSITIVO" && Boolean(prescrizioni?.trim());
}

/** Календарни дни от днес до срока, по Рим. 0 = днес е последният ден. */
export function giorniAllaScadenza(scadenza: Date, oggi: Date): number {
  const utc = (s: string) => {
    const [a, m, g] = s.split("-").map(Number);
    return Date.UTC(a, m - 1, g);
  };
  return Math.round(
    (utc(giornoRoma(scadenza)) - utc(giornoRoma(oggi))) / 86_400_000,
  );
}

/** Т. 2: спряна уредба или срок до 15 дни (или минал) → URGENTE. */
export function prioritaOrdinePrescrizioni(
  esito: EsitoVerifica,
  scadenza: Date | null,
  oggi: Date,
): "URGENTE" | "ORDINARIA" {
  if (esito === "NEGATIVO") return "URGENTE";
  if (scadenza && giorniAllaScadenza(scadenza, oggi) <= GIORNI_PREAVVISO)
    return "URGENTE";
  return "ORDINARIA";
}

export function oggettoOrdinePrescrizioni(
  data: Date,
  numeroVerbale: string | null | undefined,
): string {
  const verbale = numeroVerbale?.trim();
  return `Prescrizioni verifica del ${dataRoma(data)}${verbale ? ` — verbale ${verbale}` : ""}`;
}

export function descrizioneOrdinePrescrizioni(
  testo: string,
  scadenza: Date | null,
): string {
  const t = testo.trim();
  return scadenza
    ? `${t}\n\nTermine indicato dall'organismo: ${dataRoma(scadenza)}`
    : t;
}

/** Т. 4: нов ордин — само при отворени предписания без жив ордин. */
export function puoNuovoOrdine(v: {
  risolte: boolean;
  statoOrdine: string | null;
}): boolean {
  if (v.risolte) return false;
  return v.statoOrdine === null || v.statoOrdine === "ANNULLATO";
}

/** Т. 3: ордин в тези състояния = предписанията са изпълнени. */
export function ordineEsegueLePrescrizioni(statoOrdine: string): boolean {
  return statoOrdine === "COMPLETATO" || statoOrdine === "CHIUSO";
}

const ETICHETTA_STATO_ORDINE: Record<string, string> = {
  COMPLETATO: "Completato",
  CHIUSO: "Chiuso",
};

export function esitoDaOrdine(numero: string, statoOrdine: string): string {
  return `Ordine ${numero}: ${ETICHETTA_STATO_ORDINE[statoOrdine] ?? statoOrdine}`;
}

/** Т. 6: причината, с която новата проверка приключва по-старите. */
export function esitoSuperate(dataNuovaVerifica: Date): string {
  return `Superate dalla verifica del ${dataRoma(dataNuovaVerifica)}`;
}

export type StatoPrescrizioni =
  | "RISOLTE"
  | "SCADUTE"
  | "IN_SCADENZA"
  | "APERTE";

export const ETICHETTA_STATO_PRESCRIZIONI: Record<StatoPrescrizioni, string> = {
  RISOLTE: "Eseguite",
  SCADUTE: "Scadute",
  IN_SCADENZA: "In scadenza",
  APERTE: "Aperte",
};

/** Т. 7. */
export function statoPrescrizioni(
  v: { scadenza: Date | null; risolteAt: Date | null },
  oggi: Date,
): StatoPrescrizioni {
  if (v.risolteAt) return "RISOLTE";
  if (!v.scadenza) return "APERTE";
  const g = giorniAllaScadenza(v.scadenza, oggi);
  if (g < 0) return "SCADUTE";
  return g <= GIORNI_PREAVVISO ? "IN_SCADENZA" : "APERTE";
}

/**
 * Т. 8: кой праг е днес. Един — при вече изтекъл срок писмото „остават 15
 * дни" би било лъжа, затова се праща само „изтекъл".
 */
export function sogliaAvvisoPrescrizioni(
  scadenza: Date,
  oggi: Date,
): "15" | "scadute" | null {
  const g = giorniAllaScadenza(scadenza, oggi);
  if (g < 0) return "scadute";
  return g <= GIORNI_PREAVVISO ? "15" : null;
}
