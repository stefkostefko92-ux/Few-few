// Квитанциите от SDI (docs/spec/sdi-ricevute.md) — ЧИСТО.
//
// Файлът идва отвън и е недоверен: без DTD и външни ресурси (XXE), с таван на
// размера, четене само по точните имена на елементите от „MessaggiTypes“ на
// SDI. Нищо от файла не се изпълнява и не се следва.

export const DIMENSIONE_MASSIMA_RICEVUTA = 1_000_000;

/** Файлове в една заявка — екранът праща на порции по толкова. */
export const RICEVUTE_PER_RICHIESTA = 50;

/**
 * Фактури в един пакет XML — лимитът на `/api/sdi/pacchetto`. Тук, в чистия
 * модул, за да го чете и екранът: изборът и действието имат ЕДНО число.
 */
export const FATTURE_PER_PACCHETTO = 200;

export type TipoRicevuta = "RC" | "NS" | "MC" | "NE" | "DT" | "AT";

const RADICI: Record<string, TipoRicevuta> = {
  RicevutaConsegna: "RC",
  NotificaScarto: "NS",
  NotificaMancataConsegna: "MC",
  NotificaEsito: "NE",
  NotificaDecorrenzaTermini: "DT",
  AttestazioneTrasmissioneFattura: "AT",
};

export interface RicevutaSdi {
  tipo: TipoRicevuta;
  identificativoSdi: string;
  /** Името на файла на ФАКТУРАТА, за която е квитанцията. */
  nomeFile: string;
  dataOra: Date | null;
  /** `DataOraRicezione` — кога SDI е получила ФАЙЛА: казва за кое подаване е. */
  ricezione: Date | null;
  descrizione: string | null;
  errori: { codice: string; descrizione: string }[];
  /** Само при NE: EC01 приета, EC02 отказана. */
  esito: "EC01" | "EC02" | null;
}

export type EsitoLettura =
  | { ok: true; ricevuta: RicevutaSdi }
  | { ok: false; motivo: string };

/** Таван на грешките от една NS — колкото са смислени за човек и за базата. */
export const MASSIMO_ERRORI_RICEVUTA = 100;

const decodifica = (s: string) =>
  s
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, "&")
    .trim();

function data(v: string | null): Date | null {
  if (!v) return null;
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? null : d;
}

const CAMPI = [
  "IdentificativoSdI",
  "NomeFile",
  "DataOraRicezione",
  "DataOraConsegna",
  "Esito",
] as const;
type Campo = (typeof CAMPI)[number];

interface Scansione {
  radice: string | null;
  campi: Partial<Record<Campo, string>>;
  descrizione: string | null;
  errori: { codice: string; descrizione: string }[];
}

/**
 * ЕДИН проход с `indexOf`, без регулярни изрази върху целия файл: lazy regex
 * с незатворени тагове е квадратичен (800 KB → 24,7 s в прегледа на C5).
 * Без стек: броячи за трите обграждащи елемента, които имат значение.
 * Всеки знак се чете най-много два пъти.
 */
function scandisci(xml: string): Scansione {
  const out: Scansione = {
    radice: null,
    campi: {},
    descrizione: null,
    errori: [],
  };
  let lista = 0; // ListaErrori
  let destinatario = 0;
  let errore = 0;
  let corrente: { codice: string; descrizione: string } | null = null;
  let i = 0;
  for (;;) {
    const a = xml.indexOf("<", i);
    if (a < 0) break;
    if (xml.startsWith("<!--", a)) {
      const f = xml.indexOf("-->", a + 4);
      if (f < 0) break;
      i = f + 3;
      continue;
    }
    if (xml.startsWith("<![CDATA[", a)) {
      const f = xml.indexOf("]]>", a + 9);
      if (f < 0) break;
      i = f + 3;
      continue;
    }
    if (xml.startsWith("<?", a)) {
      const f = xml.indexOf("?>", a + 2);
      if (f < 0) break;
      i = f + 2;
      continue;
    }
    const b = xml.indexOf(">", a + 1);
    if (b < 0) break;
    i = b + 1;
    if (xml[a + 1] === "!") continue;
    const chiusura = xml[a + 1] === "/";
    // Името: до първия интервал, „/“ или „>“ — без регулярен израз.
    let k = a + (chiusura ? 2 : 1);
    const inizio = k;
    while (k < b && !" \t\r\n/".includes(xml[k])) k++;
    const qualificato = xml.slice(inizio, k);
    const nome = qualificato.slice(qualificato.indexOf(":") + 1);
    if (!nome) continue;
    if (chiusura) {
      if (nome === "ListaErrori" && lista > 0) lista--;
      else if (nome === "Destinatario" && destinatario > 0) destinatario--;
      else if (nome === "Errore" && errore > 0) {
        errore--;
        if (errore === 0) corrente = null;
      }
      continue;
    }
    out.radice ??= nome;
    if (xml[b - 1] === "/") continue; // празен елемент
    if (nome === "ListaErrori") lista++;
    else if (nome === "Destinatario") destinatario++;
    else if (nome === "Errore") {
      if (errore === 0 && out.errori.length < MASSIMO_ERRORI_RICEVUTA) {
        corrente = { codice: "", descrizione: "" };
        out.errori.push(corrente);
      }
      errore++;
    }
    // Лист: текстът до следващия таг, който е затварящ.
    const c = xml.indexOf("<", b + 1);
    if (c < 0 || xml[c + 1] !== "/") continue;
    const testo = () => decodifica(xml.slice(b + 1, c));
    if (corrente && errore > 0) {
      if (nome === "Codice" && !corrente.codice) corrente.codice = testo();
      else if (nome === "Descrizione" && !corrente.descrizione)
        corrente.descrizione = testo();
      continue;
    }
    if ((CAMPI as readonly string[]).includes(nome)) {
      out.campi[nome as Campo] ??= testo();
    } else if (
      nome === "Descrizione" &&
      lista === 0 &&
      destinatario === 0 &&
      out.descrizione === null
    )
      out.descrizione = testo();
  }
  return out;
}

export function leggiRicevutaSdi(xml: string): EsitoLettura {
  if (xml.length > DIMENSIONE_MASSIMA_RICEVUTA)
    return { ok: false, motivo: "File troppo grande" };
  if (/<!DOCTYPE|<!ENTITY/i.test(xml))
    return { ok: false, motivo: "File con DTD non accettato" };
  const sc = scandisci(xml);
  const tipo = sc.radice ? RADICI[sc.radice] : undefined;
  if (!tipo) return { ok: false, motivo: "Non è una ricevuta SdI" };

  const identificativoSdi = sc.campi.IdentificativoSdI;
  const nomeFile = sc.campi.NomeFile;
  if (!identificativoSdi || !nomeFile)
    return {
      ok: false,
      motivo: "Ricevuta incompleta (IdentificativoSdI o NomeFile)",
    };
  const ricezione = data(sc.campi.DataOraRicezione ?? null);
  const esito = sc.campi.Esito;
  return {
    ok: true,
    ricevuta: {
      tipo,
      identificativoSdi,
      nomeFile,
      dataOra: data(sc.campi.DataOraConsegna ?? null) ?? ricezione,
      ricezione,
      // Описанието е извън грешките (при MC — защо не е доставена).
      descrizione: tipo === "NS" ? null : sc.descrizione,
      errori: tipo === "NS" ? sc.errori : [],
      esito:
        tipo === "NE" && (esito === "EC01" || esito === "EC02") ? esito : null,
    },
  };
}

/**
 * Редът в един импорт: първо квитанциите за ПОДАВАНЕТО (RC, NS, MC), после
 * атестацията, накрая изходите от получателя (NE, DT) — иначе NE преди RC
 * намира фактура, която още не е „доставена“. В групата — по дата.
 */
const RANGO: Record<TipoRicevuta, number> = {
  RC: 0,
  NS: 0,
  MC: 0,
  AT: 1,
  NE: 2,
  DT: 2,
};

export function ordinaPerImport<T extends { r: RicevutaSdi }>(
  lista: readonly T[],
): T[] {
  // Без дата — след датираните в групата си.
  const t = (x: T) =>
    (x.r.ricezione ?? x.r.dataOra)?.getTime() ?? Number.POSITIVE_INFINITY;
  return [...lista].sort(
    (a, b) =>
      RANGO[a.r.tipo] - RANGO[b.r.tipo] ||
      (t(a) === t(b) ? 0 : t(a) < t(b) ? -1 : 1),
  );
}

/**
 * Квитанция за подаване, което вече е било отхвърлено и фактурата е
 * преиздадена: SDI е получила файла НЕ по-късно от последния отказ, а
 * фактурата вече не е „отхвърлена“. Вписва се като факт, без да връща
 * статуса назад (стара NS от PEC папката би я обявила пак за отхвърлена).
 */
export function riguardaInvioPrecedente(
  r: RicevutaSdi,
  ultimoScarto: Date | null,
  statoSdi: string,
): boolean {
  if (!ultimoScarto || !r.ricezione || RANGO[r.tipo] !== 0) return false;
  if (statoSdi === "SCARTATA") return false;
  return r.ricezione.getTime() <= ultimoScarto.getTime();
}

/**
 * `IT<P.IVA>_<прогресивен код>.xml[.p7m]` → прогресивният код, само ако
 * P. IVA е на фирмата: чужда квитанция не намира наша фактура.
 */
export function progressivoDaNomeFile(
  nome: string,
  partitaIva: string,
): string | null {
  const m = /^IT([A-Z0-9]{1,28})_([A-Z0-9]{1,5})\.XML(?:\.P7M)?$/.exec(
    nome.trim().toUpperCase(),
  );
  if (!m || m[1] !== partitaIva.trim().toUpperCase()) return null;
  return m[2];
}
