// Анализ на рисковете по метода UNI EN 81-80 → оферта за модернизация
// (docs/spec/analisi-rischi.md). ЧИСТО.
//
// Каталогът носи САМО номерата на опасностите (от таблиците на публичния акт
// D.M. 23/07/2009) и кратки имена и мерки С НАШИ ДУМИ — текстът на нормата не
// влиза в продукта (авторско право). Приоритетите A/B/C са ориентир, не
// законов срок: DM вероятно е отменен от TAR Lazio (Асансьорчика, 2026-12-01).

import { z } from "zod";

export const GRUPPI_RISCHI = [
  "Vano di corsa e fossa",
  "Locale macchine e pulegge",
  "Porte di piano",
  "Cabina",
  "Sospensione e dispositivi di sicurezza",
  "Impianto elettrico e manovra",
  "Generale",
] as const;
export type GruppoRischio = (typeof GRUPPI_RISCHI)[number];

export type PrioritaRischio = "A" | "B" | "C";

export const ETICHETTA_PRIORITA: Record<PrioritaRischio, string> = {
  A: "Alta",
  B: "Media",
  C: "In caso di ammodernamento",
};

export interface Rischio {
  codice: string;
  gruppo: GruppoRischio;
  titolo: string;
  misura: string;
  priorita: PrioritaRischio;
}

/** Номерата 1–74, които таблиците на публичния акт НЕ съдържат. */
export const CODICI_ASSENTI = [2, 4, 5, 16, 17, 39, 57, 61, 65];

const r = (
  codice: string,
  gruppo: GruppoRischio,
  priorita: PrioritaRischio,
  titolo: string,
  misura: string,
): Rischio => ({ codice, gruppo, priorita, titolo, misura });

const V: GruppoRischio = "Vano di corsa e fossa";
const M: GruppoRischio = "Locale macchine e pulegge";
const P: GruppoRischio = "Porte di piano";
const K: GruppoRischio = "Cabina";
const S: GruppoRischio = "Sospensione e dispositivi di sicurezza";
const E: GruppoRischio = "Impianto elettrico e manovra";
const G: GruppoRischio = "Generale";

export const CATALOGO_RISCHI: readonly Rischio[] = [
  r("1", G, "C", "Presenza di amianto", "Bonifica dei materiali"),
  r(
    "3",
    K,
    "A",
    "Precisione di arresto al piano",
    "Nuovo quadro o inverter con rilivellamento",
  ),
  r(
    "6",
    V,
    "B",
    "Chiusura del vano di corsa",
    "Completamento della chiusura del vano",
  ),
  r(
    "7",
    V,
    "B",
    "Chiusura del vano di corsa (altezza)",
    "Innalzamento della protezione del vano",
  ),
  r(
    "8",
    V,
    "B",
    "Porte di ispezione e di accesso alla fossa",
    "Serratura con contatto elettrico",
  ),
  r(
    "9",
    V,
    "C",
    "Parete del vano sotto le soglie",
    "Lamiera di raccordo liscia",
  ),
  r(
    "10",
    V,
    "C",
    "Spazi accessibili sotto cabina o contrappeso",
    "Pilastro di sostegno o paracadute sul contrappeso",
  ),
  r("11", V, "C", "Protezione del contrappeso", "Schermatura del contrappeso"),
  r("12", V, "C", "Separazione in fossa tra impianti", "Divisorio in fossa"),
  r(
    "13",
    V,
    "B",
    "Separazione tra impianti nello stesso vano",
    "Divisorio tra gli impianti",
  ),
  r(
    "14",
    V,
    "B",
    "Spazi liberi in testata e in fossa",
    "Spazi di rifugio o dispositivi di limitazione",
  ),
  r(
    "15",
    V,
    "B",
    "Accesso sicuro alla fossa",
    "Scala e interruttore di arresto in fossa",
  ),
  r(
    "18",
    V,
    "A",
    "Allarme per persone nel vano o in fossa",
    "Dispositivo di allarme raggiungibile",
  ),
  r("19", M, "C", "Accesso al locale macchine", "Scala e porta sicure"),
  r("20", M, "C", "Pavimento del locale macchine", "Pavimento antiscivolo"),
  r(
    "21",
    M,
    "C",
    "Spazi di lavoro nel locale macchine",
    "Riorganizzazione degli spazi",
  ),
  r("22", M, "B", "Dislivelli e nicchie nel locale macchine", "Parapetto"),
  r("23", M, "C", "Illuminazione del locale macchine", "Nuova illuminazione"),
  r("24", M, "C", "Punti di sollevamento", "Gancio di sollevamento"),
  r(
    "25",
    P,
    "B",
    "Porte di piano non a pannello pieno",
    "Porte a pannello pieno",
  ),
  r(
    "26",
    P,
    "B",
    "Resistenza meccanica delle porte di piano",
    "Rinforzo dei fissaggi",
  ),
  r("27", P, "C", "Porte di piano con vetro", "Vetro stratificato"),
  r(
    "28",
    P,
    "C",
    "Trascinamento delle mani (porte vetrate)",
    "Misure contro il trascinamento",
  ),
  r("29", P, "C", "Illuminazione ai piani", "Illuminazione davanti alle porte"),
  r(
    "30",
    P,
    "A",
    "Protezione in chiusura delle porte automatiche",
    "Barriera fotoelettrica",
  ),
  r(
    "31",
    P,
    "A",
    "Serrature delle porte di piano",
    "Nuove serrature con contatto di controllo",
  ),
  r(
    "32",
    P,
    "B",
    "Sblocco di emergenza delle porte di piano",
    "Sblocco con chiave triangolare",
  ),
  r(
    "33",
    P,
    "C",
    "Serrature raggiungibili dall'esterno",
    "Schermatura delle serrature",
  ),
  r(
    "34",
    P,
    "A",
    "Autochiusura delle porte di piano scorrevoli",
    "Dispositivo di autochiusura",
  ),
  r(
    "35",
    P,
    "C",
    "Porte di piano a più ante",
    "Collegamento meccanico tra le ante",
  ),
  r(
    "36",
    P,
    "C",
    "Resistenza al fuoco delle porte di piano",
    "Porte resistenti al fuoco",
  ),
  r(
    "37",
    K,
    "C",
    "Porta di cabina con porte di piano a battente",
    "Interblocco",
  ),
  r(
    "38",
    K,
    "A",
    "Superficie della cabina rispetto alla portata",
    "Riduzione della portata nominale",
  ),
  r("40", K, "A", "Cabina senza porte", "Installazione delle porte di cabina"),
  r("41", K, "C", "Botola di emergenza", "Serratura con contatto"),
  r("42", K, "C", "Resistenza del tetto di cabina e della botola", "Rinforzo"),
  r(
    "43",
    K,
    "B",
    "Caduta dal tetto di cabina",
    "Parapetto sul tetto di cabina",
  ),
  r("44", K, "C", "Ventilazione della cabina", "Aperture di ventilazione"),
  r("45", K, "B", "Illuminazione della cabina", "Nuova illuminazione"),
  r(
    "46",
    K,
    "B",
    "Illuminazione di emergenza in cabina",
    "Illuminazione con batteria tampone",
  ),
  r("47", M, "C", "Lesioni da pulegge e ruote", "Protezioni delle pulegge"),
  r("48", M, "C", "Scarrucolamento delle funi", "Ritegni delle funi"),
  r("49", M, "C", "Corpi estranei tra funi e pulegge", "Protezioni"),
  r(
    "50a",
    S,
    "B",
    "Paracadute e limitatore di velocità",
    "Installazione di paracadute e limitatore",
  ),
  r(
    "50b",
    S,
    "C",
    "Paracadute e limitatore di velocità (altri casi)",
    "Verifica e adeguamento",
  ),
  r(
    "51",
    S,
    "C",
    "Tenditore del limitatore di velocità",
    "Contatto elettrico sul tenditore",
  ),
  r(
    "52",
    S,
    "B",
    "Velocità eccessiva in salita",
    "Freno sulla puleggia o paracadute bidirezionale",
  ),
  r(
    "53",
    S,
    "B",
    "Movimento incontrollato della cabina",
    "Dispositivo contro il movimento incontrollato",
  ),
  r(
    "54a",
    S,
    "C",
    "Impianti idraulici: discesa incontrollata",
    "Valvola di blocco",
  ),
  r("55", S, "C", "Guide", "Adeguamento delle guide"),
  r("56", S, "B", "Ammortizzatori", "Nuovi ammortizzatori"),
  r(
    "58",
    V,
    "C",
    "Distanza tra parete del vano e soglia di cabina",
    "Grembiule o tamponamento",
  ),
  r(
    "59",
    K,
    "C",
    "Distanza tra porta di cabina e porta di piano",
    "Riduzione della distanza",
  ),
  r(
    "60a",
    E,
    "B",
    "Manovra di emergenza",
    "Dispositivo per la manovra di emergenza",
  ),
  r("62", E, "B", "Interruzione della potenza", "Due contattori indipendenti"),
  r("63", S, "B", "Allentamento delle funi", "Contatto di fune allentata"),
  r(
    "64",
    E,
    "C",
    "Tempo di funzionamento del motore",
    "Limitatore del tempo di corsa",
  ),
  r("66", E, "B", "Contatti elettrici diretti", "Protezioni IP2X"),
  r("67", E, "C", "Protezione del motore", "Protezione termica"),
  r(
    "68",
    M,
    "C",
    "Interruttori generali",
    "Interruttori bloccabili con lucchetto",
  ),
  r("69", E, "C", "Inversione delle fasi", "Relè di sequenza delle fasi"),
  r(
    "70",
    K,
    "A",
    "Comandi di ispezione sul tetto di cabina",
    "Nuova pulsantiera di ispezione",
  ),
  r(
    "71",
    K,
    "A",
    "Allarme in cabina",
    "Dispositivo di comunicazione bidirezionale",
  ),
  r("72", M, "C", "Comunicazione tra locale macchine e cabina", "Interfono"),
  r("73", K, "C", "Controllo del carico in cabina", "Dispositivo di pesatura"),
  r(
    "74",
    G,
    "C",
    "Istruzioni per l'uso e la manutenzione",
    "Manuale aggiornato",
  ),
];

const PER_CODICE = new Map(CATALOGO_RISCHI.map((x) => [x.codice, x]));

export const ESITI_RISCHIO = [
  "CONFORME",
  "NON_CONFORME",
  "NON_APPLICABILE",
  "DA_VERIFICARE",
] as const;
export type EsitoRischio = (typeof ESITI_RISCHIO)[number];

export const ETICHETTA_ESITO_RISCHIO: Record<EsitoRischio, string> = {
  CONFORME: "Conforme",
  NON_CONFORME: "Non conforme",
  NON_APPLICABILE: "Non applicabile",
  DA_VERIFICARE: "Da verificare",
};

/** Т. 2: само познати кодове и изходи; бележката — до 500 знака. */
export const vociAnalisiSchema = z
  .record(
    z.string(),
    z.object({
      esito: z.enum(ESITI_RISCHIO),
      nota: z.string().trim().max(500).nullish(),
    }),
  )
  .superRefine((v, ctx) => {
    for (const k of Object.keys(v))
      if (!PER_CODICE.has(k))
        ctx.addIssue({
          code: "custom",
          path: [k],
          message: `Rischio n. ${k} non presente nel catalogo`,
        });
  });
export type VociAnalisi = z.infer<typeof vociAnalisiSchema>;

const esitoDi = (v: VociAnalisi, codice: string): EsitoRischio =>
  v[codice]?.esito ?? "DA_VERIFICARE";

/** Т. 3. */
export function riepilogoAnalisi(v: VociAnalisi): {
  nonConformi: Record<PrioritaRischio, number>;
  totale: number;
  esaminati: number;
  daVerificare: number;
  percentuale: number;
} {
  const nonConformi = { A: 0, B: 0, C: 0 };
  let daVerificare = 0;
  for (const x of CATALOGO_RISCHI) {
    const e = esitoDi(v, x.codice);
    if (e === "DA_VERIFICARE") daVerificare++;
    if (e === "NON_CONFORME") nonConformi[x.priorita]++;
  }
  const totale = CATALOGO_RISCHI.length;
  const esaminati = totale - daVerificare;
  return {
    nonConformi,
    totale,
    esaminati,
    daVerificare,
    percentuale: Math.round((esaminati / totale) * 100),
  };
}

const confrontaCodici = new Intl.Collator("it", { numeric: true }).compare;

/** Т. 4: един ред на несъответствие, A преди B преди C, после по кода. */
export function righePreventivoAnalisi(v: VociAnalisi): {
  codice: string;
  descrizione: string;
  quantita: number;
  prezzoUnitario: number;
}[] {
  return CATALOGO_RISCHI.filter((x) => esitoDi(v, x.codice) === "NON_CONFORME")
    .sort(
      (a, b) =>
        a.priorita.localeCompare(b.priorita) ||
        confrontaCodici(a.codice, b.codice),
    )
    .map((x) => {
      const nota = v[x.codice]?.nota?.trim();
      return {
        codice: x.codice,
        descrizione: `Rischio n. ${x.codice} — ${x.titolo}: ${x.misura}${nota ? ` (${nota})` : ""}`,
        quantita: 1,
        prezzoUnitario: 0,
      };
    });
}

export function oggettoPreventivoAnalisi(
  matricola: string,
  data: Date,
): string {
  const giorno = new Intl.DateTimeFormat("it-IT", {
    timeZone: "Europe/Rome",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  }).format(data);
  return `Ammodernamento impianto ${matricola} — analisi dei rischi del ${giorno}`;
}

export const NOTA_PREVENTIVO_ANALISI =
  "Bozza generata dall'analisi dei rischi (metodo UNI EN 81-80): inserire i prezzi e verificare le aliquote IVA prima dell'invio. Le priorità sono indicative.";
