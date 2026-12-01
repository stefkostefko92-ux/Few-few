// Квитанциите от SDI (docs/spec/sdi-ricevute.md) — ЧИСТО.
//
// Файлът идва отвън и е недоверен: без DTD и външни ресурси (XXE), с таван на
// размера, четене само по точните имена на елементите от „MessaggiTypes“ на
// SDI. Нищо от файла не се изпълнява и не се следва.

export const DIMENSIONE_MASSIMA_RICEVUTA = 1_000_000;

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
  descrizione: string | null;
  errori: { codice: string; descrizione: string }[];
  /** Само при NE: EC01 приета, EC02 отказана. */
  esito: "EC01" | "EC02" | null;
}

export type EsitoLettura =
  | { ok: true; ricevuta: RicevutaSdi }
  | { ok: false; motivo: string };

const decodifica = (s: string) =>
  s
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, "&")
    .trim();

/** Първото срещане на елемента (с или без префикс) — текстът му. */
function campo(xml: string, nome: string): string | null {
  const m = new RegExp(
    `<(?:[A-Za-z_][\\w.-]*:)?${nome}(?:\\s[^>]*)?>([^<]*)</(?:[A-Za-z_][\\w.-]*:)?${nome}>`,
  ).exec(xml);
  return m ? decodifica(m[1]) : null;
}

function data(v: string | null): Date | null {
  if (!v) return null;
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? null : d;
}

export function leggiRicevutaSdi(xml: string): EsitoLettura {
  if (xml.length > DIMENSIONE_MASSIMA_RICEVUTA)
    return { ok: false, motivo: "File troppo grande" };
  if (/<!DOCTYPE|<!ENTITY/i.test(xml))
    return { ok: false, motivo: "File con DTD non accettato" };
  // Коренът — първият елемент след пролога и коментарите.
  const corpo = xml
    .replace(/^﻿/, "")
    .replace(/<\?[\s\S]*?\?>/g, "")
    .replace(/<!--[\s\S]*?-->/g, "")
    .trimStart();
  const radice = /^<(?:[A-Za-z_][\w.-]*:)?([A-Za-z_][\w.-]*)/.exec(corpo);
  const tipo = radice ? RADICI[radice[1]] : undefined;
  if (!tipo) return { ok: false, motivo: "Non è una ricevuta SdI" };

  const identificativoSdi = campo(corpo, "IdentificativoSdI");
  const nomeFile = campo(corpo, "NomeFile");
  if (!identificativoSdi || !nomeFile)
    return {
      ok: false,
      motivo: "Ricevuta incompleta (IdentificativoSdI o NomeFile)",
    };

  const errori = [
    ...corpo.matchAll(
      /<(?:[A-Za-z_][\w.-]*:)?Errore(?:\s[^>]*)?>([\s\S]*?)<\/(?:[A-Za-z_][\w.-]*:)?Errore>/g,
    ),
  ].map((m) => ({
    codice: campo(m[1], "Codice") ?? "",
    descrizione: campo(m[1], "Descrizione") ?? "",
  }));
  // Описанието на квитанцията е извън грешките (при MC — защо не е доставена).
  const senzaErrori = corpo
    .replace(
      /<(?:[A-Za-z_][\w.-]*:)?ListaErrori[\s\S]*?<\/(?:[A-Za-z_][\w.-]*:)?ListaErrori>/g,
      "",
    )
    .replace(
      /<(?:[A-Za-z_][\w.-]*:)?Destinatario[\s\S]*?<\/(?:[A-Za-z_][\w.-]*:)?Destinatario>/g,
      "",
    );
  const esito = campo(corpo, "Esito");
  return {
    ok: true,
    ricevuta: {
      tipo,
      identificativoSdi,
      nomeFile,
      dataOra:
        data(campo(corpo, "DataOraConsegna")) ??
        data(campo(corpo, "DataOraRicezione")),
      descrizione: tipo === "NS" ? null : campo(senzaErrori, "Descrizione"),
      errori: tipo === "NS" ? errori : [],
      esito:
        tipo === "NE" && (esito === "EC01" || esito === "EC02") ? esito : null,
    },
  };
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
