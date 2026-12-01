// „Importa dati“ (docs/spec/importazione.md) — ЧИСТО. Колоните, шаблонът,
// преобразуването на стойностите и естественият ключ живеят ТУК, на едно
// място: шаблонът за сваляне, прегледът и записът не могат да се разминат.
// Валидацията на полетата остава в `schemaCreate` на анагрификата (същата
// като на формата) — тук е само мостът от клетка на таблица към нея.

import { TIPO_IMPIANTO_LABEL } from "@/lib/normativa/impianti";

export const ENTITA_IMPORTABILI = [
  "amministratori",
  "condomini",
  "impianti",
  "articoli_magazzino",
  "dipendenti",
  "fornitori",
] as const;
export type EntitaImport = (typeof ENTITA_IMPORTABILI)[number];

export const MASSIMO_RIGHE_IMPORT = 2000;
export const DIMENSIONE_MASSIMA_IMPORT = 2_000_000;

export type TipoCampo =
  | { tipo: "testo" }
  | { tipo: "intero" }
  | { tipo: "decimale" }
  | { tipo: "data" }
  | { tipo: "booleano" }
  | { tipo: "lista" }
  | { tipo: "enum"; valori: Record<string, string> };

export type Riferimento = "condominio" | "amministratore" | "fornitore";

export interface Colonna {
  campo: string;
  etichetta: string;
  alias?: string[];
  tipo: TipoCampo;
  obbligatorio?: boolean;
  esempio: string;
  /** Връзка по име/номер — решава се в базата, не е поле на записа. */
  riferimento?: Riferimento;
  /** Не е поле на записа, а действие след него (начална наличност). */
  extra?: boolean;
  /**
   * Само цифри, по-къс → водещи нули: Excel пази „01234567890“ и „00184“
   * като числа и ги губи (P. IVA е 11 цифри, CAP, ABI и CAB — по 5).
   */
  cifre?: number;
}

export interface ModelloImport {
  etichetta: string;
  colonne: Colonna[];
}

const T = { tipo: "testo" } as const;
const I = { tipo: "intero" } as const;
const D = { tipo: "data" } as const;
const PIVA = ["P.IVA", "PIVA", "Partita IVA", "P IVA", "VAT"];
const CF = ["CF", "Cod. fiscale", "Codice fiscale", "C.F."];
const SDI = ["Codice destinatario", "Codice SDI", "SDI"];

export const MODELLI_IMPORT: Record<EntitaImport, ModelloImport> = {
  amministratori: {
    etichetta: "Amministratori",
    colonne: [
      {
        campo: "tipo",
        etichetta: "Tipo",
        tipo: {
          tipo: "enum",
          valori: { PERSONA_FISICA: "Persona fisica", SOCIETA: "Società" },
        },
        esempio: "Società",
      },
      {
        campo: "nome",
        etichetta: "Nome",
        tipo: T,
        obbligatorio: true,
        esempio: "Mario",
      },
      { campo: "cognome", etichetta: "Cognome", tipo: T, esempio: "Bianchi" },
      {
        campo: "ragioneSociale",
        etichetta: "Ragione sociale",
        alias: ["Denominazione", "Studio"],
        tipo: T,
        esempio: "Studio Bianchi S.r.l.",
      },
      {
        campo: "partitaIva",
        cifre: 11,
        etichetta: "Partita IVA",
        alias: PIVA,
        tipo: T,
        esempio: "01234567890",
      },
      {
        campo: "codiceFiscale",
        cifre: 11,
        etichetta: "Codice fiscale",
        alias: CF,
        tipo: T,
        esempio: "01234567890",
      },
      { campo: "pec", etichetta: "PEC", tipo: T, esempio: "studio@pec.it" },
      {
        campo: "codiceSdi",
        etichetta: "Codice SDI",
        alias: SDI,
        tipo: T,
        esempio: "M5UXCR1",
      },
      {
        campo: "email",
        etichetta: "Email",
        alias: ["E-mail", "Posta"],
        tipo: T,
        esempio: "info@studio.it",
      },
      {
        campo: "telefono",
        etichetta: "Telefono",
        alias: ["Tel"],
        tipo: T,
        esempio: "02 1234567",
      },
      {
        campo: "indirizzo",
        etichetta: "Indirizzo",
        tipo: T,
        esempio: "Via Roma 1",
      },
      { campo: "cap", cifre: 5, etichetta: "CAP", tipo: T, esempio: "20121" },
      {
        campo: "citta",
        etichetta: "Città",
        alias: ["Comune"],
        tipo: T,
        esempio: "Milano",
      },
      {
        campo: "provincia",
        etichetta: "Provincia",
        alias: ["Prov"],
        tipo: T,
        esempio: "MI",
      },
      { campo: "note", etichetta: "Note", tipo: T, esempio: "" },
    ],
  },
  condomini: {
    etichetta: "Condomìni",
    colonne: [
      {
        campo: "nome",
        etichetta: "Nome",
        alias: ["Condominio", "Denominazione"],
        tipo: T,
        obbligatorio: true,
        esempio: "Condominio Aurora",
      },
      {
        campo: "indirizzo",
        etichetta: "Indirizzo",
        tipo: T,
        obbligatorio: true,
        esempio: "Via Verdi 3",
      },
      {
        campo: "citta",
        etichetta: "Città",
        alias: ["Comune"],
        tipo: T,
        obbligatorio: true,
        esempio: "Milano",
      },
      { campo: "cap", cifre: 5, etichetta: "CAP", tipo: T, esempio: "20122" },
      {
        campo: "provincia",
        etichetta: "Provincia",
        alias: ["Prov"],
        tipo: T,
        esempio: "MI",
      },
      {
        campo: "codiceFiscale",
        cifre: 11,
        etichetta: "Codice fiscale",
        alias: CF,
        tipo: T,
        esempio: "97012345678",
      },
      { campo: "pec", etichetta: "PEC", tipo: T, esempio: "" },
      {
        campo: "codiceSdi",
        etichetta: "Codice SDI",
        alias: SDI,
        tipo: T,
        esempio: "",
      },
      {
        campo: "unitaImmobiliari",
        etichetta: "Unità immobiliari",
        alias: ["Unità"],
        tipo: I,
        esempio: "24",
      },
      {
        campo: "abiAppoggio",
        cifre: 5,
        etichetta: "ABI",
        tipo: T,
        esempio: "03069",
      },
      {
        campo: "cabAppoggio",
        cifre: 5,
        etichetta: "CAB",
        tipo: T,
        esempio: "09400",
      },
      {
        campo: "amministratore",
        etichetta: "Amministratore",
        alias: ["P.IVA amministratore", "Studio"],
        tipo: T,
        esempio: "01234567890",
        riferimento: "amministratore",
      },
      { campo: "note", etichetta: "Note", tipo: T, esempio: "" },
    ],
  },
  impianti: {
    etichetta: "Impianti",
    colonne: [
      {
        campo: "matricola",
        etichetta: "Matricola",
        tipo: T,
        obbligatorio: true,
        esempio: "MI-2019-0042",
      },
      {
        campo: "matricolaComune",
        etichetta: "Matricola comunale",
        tipo: T,
        esempio: "",
      },
      { campo: "comune", etichetta: "Comune", tipo: T, esempio: "Milano" },
      {
        campo: "tipo",
        etichetta: "Tipo",
        tipo: { tipo: "enum", valori: TIPO_IMPIANTO_LABEL },
        esempio: "Ascensore",
      },
      {
        campo: "regime",
        etichetta: "Regime",
        alias: ["Direttiva"],
        tipo: {
          tipo: "enum",
          // В шаблона — кратките имена; приема се и пълният етикет, и кодът.
          valori: {
            PREESISTENTE: "Preesistente",
            DIRETTIVA_95_16: "95/16/CE",
            DIRETTIVA_2014_33: "2014/33/UE",
          },
        },
        esempio: "95/16/CE",
      },
      {
        campo: "marca",
        etichetta: "Marca",
        tipo: T,
        obbligatorio: true,
        esempio: "Otis",
      },
      {
        campo: "modello",
        etichetta: "Modello",
        tipo: T,
        obbligatorio: true,
        esempio: "Gen2",
      },
      { campo: "anno", etichetta: "Anno", tipo: I, esempio: "2019" },
      {
        campo: "portata",
        etichetta: "Portata (kg)",
        alias: ["Portata"],
        tipo: I,
        esempio: "630",
      },
      { campo: "persone", etichetta: "Persone", tipo: I, esempio: "8" },
      {
        campo: "velocita",
        etichetta: "Velocità (m/s)",
        alias: ["Velocità"],
        tipo: { tipo: "decimale" },
        esempio: "1,0",
      },
      { campo: "fermate", etichetta: "Fermate", tipo: I, esempio: "6" },
      {
        campo: "indirizzo",
        etichetta: "Indirizzo",
        tipo: T,
        esempio: "Via Verdi 3",
      },
      {
        campo: "dataInstallazione",
        etichetta: "Data installazione",
        tipo: D,
        esempio: "15/03/2019",
      },
      {
        campo: "ultimaRevisione",
        etichetta: "Ultima verifica",
        alias: ["Ultima revisione"],
        tipo: D,
        esempio: "10/01/2025",
      },
      {
        campo: "prossimaRevisione",
        etichetta: "Prossima verifica",
        alias: ["Prossima revisione"],
        tipo: D,
        esempio: "10/01/2027",
      },
      {
        campo: "condominio",
        etichetta: "Condominio",
        alias: ["CF condominio"],
        tipo: T,
        esempio: "Condominio Aurora",
        riferimento: "condominio",
      },
      { campo: "note", etichetta: "Note", tipo: T, esempio: "" },
    ],
  },
  articoli_magazzino: {
    etichetta: "Articoli di magazzino",
    colonne: [
      {
        campo: "codice",
        etichetta: "Codice",
        alias: ["Cod. articolo", "Articolo"],
        tipo: T,
        obbligatorio: true,
        esempio: "FUN-D10",
      },
      {
        campo: "barcode",
        etichetta: "Codice a barre",
        alias: ["Barcode", "EAN"],
        tipo: T,
        esempio: "8001234567890",
      },
      {
        campo: "nome",
        etichetta: "Nome",
        alias: ["Descrizione breve"],
        tipo: T,
        obbligatorio: true,
        esempio: "Fune d'acciaio Ø10 mm",
      },
      { campo: "descrizione", etichetta: "Descrizione", tipo: T, esempio: "" },
      {
        campo: "tipo",
        etichetta: "Tipo",
        tipo: {
          tipo: "enum",
          valori: { COMPONENTI: "Componenti", VENDITA: "Vendita" },
        },
        esempio: "Componenti",
      },
      { campo: "categoria", etichetta: "Categoria", tipo: T, esempio: "Funi" },
      {
        campo: "ubicazione",
        etichetta: "Ubicazione",
        alias: ["Scaffale"],
        tipo: T,
        esempio: "A-3",
      },
      {
        campo: "sogliaMinima",
        etichetta: "Scorta minima",
        alias: ["Soglia minima", "Minimo"],
        tipo: I,
        esempio: "20",
      },
      {
        campo: "prezzoAcquisto",
        etichetta: "Prezzo acquisto",
        alias: ["Costo"],
        tipo: { tipo: "decimale" },
        esempio: "4,20",
      },
      {
        campo: "prezzoVendita",
        etichetta: "Prezzo vendita",
        alias: ["Prezzo"],
        tipo: { tipo: "decimale" },
        esempio: "7,90",
      },
      {
        campo: "aliquotaIva",
        etichetta: "Aliquota IVA",
        alias: ["IVA"],
        tipo: { tipo: "decimale" },
        esempio: "22",
      },
      {
        campo: "fornitore",
        etichetta: "Fornitore",
        alias: ["P.IVA fornitore"],
        tipo: T,
        esempio: "",
        riferimento: "fornitore",
      },
      {
        campo: "giacenzaIniziale",
        etichetta: "Giacenza iniziale",
        alias: ["Giacenza", "Quantità"],
        tipo: I,
        esempio: "120",
        extra: true,
      },
      { campo: "note", etichetta: "Note", tipo: T, esempio: "" },
    ],
  },
  dipendenti: {
    etichetta: "Dipendenti",
    colonne: [
      {
        campo: "nome",
        etichetta: "Nome",
        tipo: T,
        obbligatorio: true,
        esempio: "Giuseppe",
      },
      {
        campo: "cognome",
        etichetta: "Cognome",
        tipo: T,
        obbligatorio: true,
        esempio: "Esposito",
      },
      {
        campo: "tipo",
        etichetta: "Mansione",
        alias: ["Tipo", "Ruolo"],
        tipo: {
          tipo: "enum",
          valori: {
            TECNICO: "Tecnico",
            AMMINISTRATIVO: "Amministrativo",
            COMMERCIALE: "Commerciale",
            MAGAZZINIERE: "Magazziniere",
          },
        },
        esempio: "Tecnico",
      },
      {
        campo: "codiceFiscale",
        cifre: 11,
        etichetta: "Codice fiscale",
        alias: CF,
        tipo: T,
        esempio: "",
      },
      {
        campo: "dataAssunzione",
        etichetta: "Data assunzione",
        tipo: D,
        esempio: "01/03/2019",
      },
      {
        campo: "costoOrario",
        etichetta: "Costo orario",
        tipo: { tipo: "decimale" },
        esempio: "28,50",
      },
      { campo: "patente", etichetta: "Patente", tipo: T, esempio: "B" },
      {
        campo: "specializzazioni",
        etichetta: "Specializzazioni",
        tipo: { tipo: "lista" },
        esempio: "Otis, KONE",
      },
      {
        campo: "email",
        etichetta: "Email",
        alias: ["E-mail"],
        tipo: T,
        esempio: "",
      },
      {
        campo: "telefono",
        etichetta: "Telefono",
        alias: ["Tel", "Cellulare"],
        tipo: T,
        esempio: "",
      },
      { campo: "note", etichetta: "Note", tipo: T, esempio: "" },
    ],
  },
  fornitori: {
    etichetta: "Fornitori",
    colonne: [
      {
        campo: "ragioneSociale",
        etichetta: "Ragione sociale",
        alias: ["Denominazione", "Fornitore"],
        tipo: T,
        obbligatorio: true,
        esempio: "Ricambi Nord S.r.l.",
      },
      {
        campo: "partitaIva",
        cifre: 11,
        etichetta: "Partita IVA",
        alias: PIVA,
        tipo: T,
        esempio: "09876543210",
      },
      {
        campo: "email",
        etichetta: "Email",
        alias: ["E-mail"],
        tipo: T,
        esempio: "ordini@ricambinord.it",
      },
      { campo: "pec", etichetta: "PEC", tipo: T, esempio: "" },
      {
        campo: "telefono",
        etichetta: "Telefono",
        alias: ["Tel"],
        tipo: T,
        esempio: "",
      },
      { campo: "indirizzo", etichetta: "Indirizzo", tipo: T, esempio: "" },
      { campo: "note", etichetta: "Note", tipo: T, esempio: "" },
    ],
  },
};

/** Заглавие → сравнима форма: без регистър, ударения, интервали и знаци. */
export function normalizzaIntestazione(v: string): string {
  return v
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
}

export interface MappaColonne {
  /** поле → индекс на колоната във файла */
  indici: Record<string, number>;
  /** заглавия, които не са разпознати (казват се, пропускат се) */
  ignorate: string[];
  /** етикетите на задължителните колони, които липсват */
  mancanti: string[];
}

export function mappaColonne(
  intestazioni: readonly string[],
  modello: ModelloImport,
): MappaColonne {
  const per = new Map<string, string>();
  for (const c of modello.colonne)
    for (const n of [c.campo, c.etichetta, ...(c.alias ?? [])]) {
      const k = normalizzaIntestazione(n);
      if (!per.has(k)) per.set(k, c.campo);
    }
  const indici: Record<string, number> = {};
  const ignorate: string[] = [];
  intestazioni.forEach((h, i) => {
    const campo = per.get(normalizzaIntestazione(h));
    if (campo && !(campo in indici)) indici[campo] = i;
    else if (h.trim()) ignorate.push(h.trim());
  });
  const mancanti = modello.colonne
    .filter((c) => c.obbligatorio && !(c.campo in indici))
    .map((c) => c.etichetta);
  return { indici, ignorate, mancanti };
}

export type Valore =
  | { valore: string | number | boolean | string[] | null }
  | { errore: string };

const SI = new Set(["si", "sì", "s", "vero", "true", "1", "x", "yes", "y"]);
const NO = new Set(["no", "n", "falso", "false", "0"]);

function dataIso(a: number, m: number, g: number): string | null {
  const d = new Date(Date.UTC(a, m - 1, g));
  return d.getUTCFullYear() === a &&
    d.getUTCMonth() === m - 1 &&
    d.getUTCDate() === g &&
    a >= 1900 &&
    a <= 2100
    ? d.toISOString().slice(0, 10)
    : null;
}

/** Клетка (текст) → стойност за полето; празно → `null`. */
export function convertiValore(t: TipoCampo, grezzo: string): Valore {
  const v = grezzo.trim();
  if (v === "") return { valore: null };
  switch (t.tipo) {
    case "testo":
      return { valore: v };
    case "intero": {
      // Точката е разделител на хилядите САМО по шаблона „1.200(.000)“: в
      // .xlsx числото е с десетична точка и „12.5“ иначе ставаше 125.
      const s0 = v.replace(/\s/g, "");
      const s = /^-?\d{1,3}(\.\d{3})+$/.test(s0) ? s0.replace(/\./g, "") : s0;
      return /^-?\d{1,9}$/.test(s)
        ? { valore: Number(s) }
        : { errore: "numero intero non valido" };
    }
    case "decimale": {
      // „1.234,56“ → „1234.56“; „4.20“ остава.
      const s = v.includes(",") ? v.replace(/\./g, "").replace(",", ".") : v;
      return /^-?\d{1,12}(\.\d{1,4})?$/.test(s)
        ? { valore: s }
        : { errore: "numero non valido" };
    }
    case "data": {
      let m = /^(\d{4})-(\d{2})-(\d{2})(?:[T ].*)?$/.exec(v);
      let iso: string | null = null;
      if (m) iso = dataIso(+m[1], +m[2], +m[3]);
      else if ((m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(v)))
        iso = dataIso(+m[3], +m[2], +m[1]);
      // Серийно число — само с 5 цифри (от 1927 г.): „1998“ е година, не
      // дата, и иначе ставаше 1905-06-20.
      else if (/^\d{5}(\.\d+)?$/.test(v)) {
        // Серийното число на Excel (системата 1900): 25569 = 1970-01-01.
        const ms = (Math.floor(Number(v)) - 25569) * 86_400_000;
        const d = new Date(ms);
        iso = dataIso(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate());
      }
      return iso ? { valore: iso } : { errore: "data non valida" };
    }
    case "booleano": {
      const s = v.toLowerCase();
      if (SI.has(s)) return { valore: true };
      if (NO.has(s)) return { valore: false };
      return { errore: "valore sì/no non valido" };
    }
    case "lista":
      return {
        valore: v
          .split(/[,;|]/)
          .map((x) => x.trim())
          .filter(Boolean),
      };
    case "enum": {
      const n = normalizzaIntestazione(v);
      for (const [codice, etichetta] of Object.entries(t.valori))
        if (
          normalizzaIntestazione(codice) === n ||
          normalizzaIntestazione(etichetta) === n
        )
          return { valore: codice };
      return {
        errore: `valore non previsto (${Object.values(t.valori).join(", ")})`,
      };
    }
  }
}

export interface RigaImport {
  /** Полетата на записа, както влизат в `schemaCreate`. */
  dati: Record<string, unknown>;
  /** Връзки по име/номер — решават се в базата. */
  riferimenti: Partial<Record<Riferimento, string>>;
  /** Действия след записа (начална наличност). */
  extra: Record<string, number>;
  errori: string[];
}

export function rigaDaCelle(
  modello: ModelloImport,
  mappa: MappaColonne,
  celle: readonly string[],
): RigaImport {
  const r: RigaImport = { dati: {}, riferimenti: {}, extra: {}, errori: [] };
  for (const c of modello.colonne) {
    const i = mappa.indici[c.campo];
    const grezzo = i === undefined ? "" : (celle[i] ?? "");
    const v = convertiValore(c.tipo, grezzo);
    if ("errore" in v) {
      r.errori.push(`${c.etichetta}: ${v.errore}`);
      continue;
    }
    if (v.valore === null) {
      if (c.obbligatorio) r.errori.push(`${c.etichetta}: campo obbligatorio`);
      continue;
    }
    if (
      c.cifre &&
      typeof v.valore === "string" &&
      /^\d+$/.test(v.valore) &&
      v.valore.length < c.cifre
    )
      v.valore = v.valore.padStart(c.cifre, "0");
    if (c.riferimento) r.riferimenti[c.riferimento] = String(v.valore);
    else if (c.extra) r.extra[c.campo] = v.valore as number;
    else r.dati[c.campo] = v.valore;
  }
  return r;
}

const k = (v: unknown) =>
  typeof v === "string" && v.trim()
    ? v.trim().toLowerCase().replace(/\s+/g, " ")
    : null;

/**
 * Естественият ключ на записа — за дубликатите в базата и във файла; `null`,
 * когато няма по какво да се сравни (тогава редът не е дубликат).
 */
export function chiaveNaturale(
  entita: EntitaImport,
  d: Record<string, unknown>,
): string | null {
  const piva = k(d.partitaIva);
  const cf = k(d.codiceFiscale);
  switch (entita) {
    case "amministratori":
      return piva
        ? `piva:${piva}`
        : cf
          ? `cf:${cf}`
          : k(d.email)
            ? `email:${k(d.email)}`
            : null;
    case "condomini":
      return cf
        ? `cf:${cf}`
        : k(d.nome) && k(d.indirizzo)
          ? `nome:${k(d.nome)}|${k(d.indirizzo)}`
          : null;
    case "impianti":
      return k(d.matricola) ? `matricola:${k(d.matricola)}` : null;
    case "articoli_magazzino":
      return k(d.codice) ? `codice:${k(d.codice)}` : null;
    case "dipendenti":
      return cf
        ? `cf:${cf}`
        : k(d.nome) && k(d.cognome)
          ? `nome:${k(d.nome)}|${k(d.cognome)}|${k(d.email) ?? ""}`
          : null;
    case "fornitori":
      return piva
        ? `piva:${piva}`
        : k(d.ragioneSociale)
          ? `nome:${k(d.ragioneSociale)}`
          : null;
  }
}

/**
 * ВСИЧКИ идентификатори на записа (P. IVA, данъчен номер, имейл…): дубликат
 * е съвпадение по който и да е — нов ред само с данъчен номер иначе минава
 * покрай съществуващ запис, който има и P. IVA.
 */
export function chiaviNaturali(
  entita: EntitaImport,
  d: Record<string, unknown>,
): string[] {
  const piva = k(d.partitaIva);
  const cf = k(d.codiceFiscale);
  const out: (string | null)[] = [];
  switch (entita) {
    case "amministratori":
      out.push(
        piva && `piva:${piva}`,
        cf && `cf:${cf}`,
        k(d.email) && `email:${k(d.email)}`,
      );
      break;
    case "condomini":
      out.push(
        cf && `cf:${cf}`,
        k(d.nome) && k(d.indirizzo)
          ? `nome:${k(d.nome)}|${k(d.indirizzo)}`
          : null,
      );
      break;
    case "dipendenti":
      out.push(
        cf && `cf:${cf}`,
        k(d.nome) && k(d.cognome)
          ? `nome:${k(d.nome)}|${k(d.cognome)}|${k(d.email) ?? ""}`
          : null,
      );
      break;
    case "fornitori":
      out.push(
        piva && `piva:${piva}`,
        k(d.ragioneSociale) && `nome:${k(d.ragioneSociale)}`,
      );
      break;
    default:
      out.push(chiaveNaturale(entita, d));
  }
  return out.filter((x): x is string => !!x);
}

const cellaCsv = (v: string) =>
  /[;"\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;

/** Шаблонът: BOM + `;` + заглавен ред + ред пример (италианският Excel). */
export function csvModello(entita: EntitaImport): string {
  const c = MODELLI_IMPORT[entita].colonne;
  return (
    "﻿" +
    c.map((x) => cellaCsv(x.etichetta)).join(";") +
    "\r\n" +
    c.map((x) => cellaCsv(x.esempio)).join(";") +
    "\r\n"
  );
}
