// Ранно предупреждение за чести повреди (docs/spec/guasti-ricorrenti.md) —
// чистите правила: кое е повреда, прозорецът, нивото, подредбата, думите.
// Моментът се подава отвън, за да се проверят границите.

export const GIORNI_FINESTRA = 90;
export const SOGLIA_ATTENZIONE = 3;
export const SOGLIA_CRITICO = 5;
export const SOGLIA_PERSONE_CRITICO = 2;

const TIPI_CHIAMATA_GUASTO: ReadonlySet<string> = new Set([
  "PERSONA_BLOCCATA",
  "GUASTO_FERMO",
  "GUASTO_IN_SERVIZIO",
]);

const TIPI_INTERVENTO_GUASTO: ReadonlySet<string> = new Set([
  "RIPARAZIONE",
  "EMERGENZA",
  "SOCCORSO",
]);

export interface EventoGuasto {
  impiantoId: string;
  quando: Date;
  tipo: string;
  personaBloccata: boolean;
  /** Номерът на повикването или на ордина — за човека, не за машината. */
  riferimento: string;
}

/** Повикванията за повреда; `ALTRO` и анулираните не са повреди. */
export function eventiDaChiamate(
  chiamate: readonly {
    impiantoId: string | null;
    ricevutaAt: Date;
    tipo: string;
    stato: string;
    numero: string;
  }[],
): EventoGuasto[] {
  const out: EventoGuasto[] = [];
  for (const c of chiamate) {
    if (!c.impiantoId || c.stato === "ANNULLATA") continue;
    if (!TIPI_CHIAMATA_GUASTO.has(c.tipo)) continue;
    out.push({
      impiantoId: c.impiantoId,
      quando: c.ricevutaAt,
      tipo: c.tipo,
      personaBloccata: c.tipo === "PERSONA_BLOCCATA",
      riferimento: c.numero,
    });
  }
  return out;
}

/**
 * Ордините без повикване, по които има рапорт за ремонт, спешност или
 * освобождаване — по едно събитие на ордин, в момента на първия такъв рапорт.
 * Ордин, роден от повикване, е вече броен през повикването.
 */
export function eventiDaRapportini(
  rapportini: readonly {
    impiantoId: string | null;
    dataOra: Date;
    tipoIntervento: string;
    ordineLavoroId: string;
    numeroOrdine: string;
  }[],
  ordiniDaChiamata: ReadonlySet<string>,
): EventoGuasto[] {
  const perOrdine = new Map<string, EventoGuasto>();
  for (const r of rapportini) {
    if (!r.impiantoId || ordiniDaChiamata.has(r.ordineLavoroId)) continue;
    if (!TIPI_INTERVENTO_GUASTO.has(r.tipoIntervento)) continue;
    const prima = perOrdine.get(r.ordineLavoroId);
    if (prima && prima.quando <= r.dataOra) continue;
    perOrdine.set(r.ordineLavoroId, {
      impiantoId: r.impiantoId,
      quando: r.dataOra,
      tipo: r.tipoIntervento,
      personaBloccata: r.tipoIntervento === "SOCCORSO",
      riferimento: r.numeroOrdine,
    });
  }
  return [...perOrdine.values()];
}

export type LivelloGuasti = "CRITICO" | "ATTENZIONE";

export const ETICHETTA_LIVELLO: Record<LivelloGuasti, string> = {
  CRITICO: "Critico",
  ATTENZIONE: "Attenzione",
};

/** Т. 2 от спецификацията. */
export function livelloGuasti(
  guasti: number,
  persone: number,
): LivelloGuasti | null {
  if (guasti >= SOGLIA_CRITICO || persone >= SOGLIA_PERSONE_CRITICO)
    return "CRITICO";
  return guasti >= SOGLIA_ATTENZIONE ? "ATTENZIONE" : null;
}

export interface SegnaleGuasti {
  impiantoId: string;
  livello: LivelloGuasti;
  guasti: number;
  persone: number;
  ultimo: Date;
  /** В прозореца, най-новото първо. */
  eventi: EventoGuasto[];
}

/** Т. 1–3: прозорецът, нивото и подредбата. Без ниво — без сигнал. */
export function analizzaGuasti(
  eventi: readonly EventoGuasto[],
  oggi: Date,
): SegnaleGuasti[] {
  const da = oggi.getTime() - GIORNI_FINESTRA * 86_400_000;
  const perImpianto = new Map<string, EventoGuasto[]>();
  for (const e of eventi) {
    if (e.quando.getTime() < da) continue;
    const l = perImpianto.get(e.impiantoId) ?? [];
    l.push(e);
    perImpianto.set(e.impiantoId, l);
  }
  const segnali: SegnaleGuasti[] = [];
  for (const [impiantoId, l] of perImpianto) {
    const persone = l.filter((e) => e.personaBloccata).length;
    const livello = livelloGuasti(l.length, persone);
    if (!livello) continue;
    l.sort((a, b) => b.quando.getTime() - a.quando.getTime());
    segnali.push({
      impiantoId,
      livello,
      guasti: l.length,
      persone,
      ultimo: l[0].quando,
      eventi: l,
    });
  }
  return segnali.sort(
    (a, b) =>
      Number(b.livello === "CRITICO") - Number(a.livello === "CRITICO") ||
      b.guasti - a.guasti ||
      b.ultimo.getTime() - a.ultimo.getTime(),
  );
}

function dataRoma(t: Date): string {
  return new Intl.DateTimeFormat("it-IT", {
    timeZone: "Europe/Rome",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  }).format(t);
}

/** Т. 4: числата, от които идва нивото. */
export function spiegazioneGuasti(s: SegnaleGuasti): string {
  const persone = s.persone > 0 ? `, ${s.persone} con persone bloccate` : "";
  return `${s.guasti} guasti in ${GIORNI_FINESTRA} giorni${persone}; ultimo il ${dataRoma(s.ultimo)}`;
}
