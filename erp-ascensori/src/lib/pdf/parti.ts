// Общите части на PDF-ите в облика на Rilievi (docs/spec/pdf-stile-rilievi.md):
// главата с фирмата, рамките, долният ред на всяка страница, съкращаването на
// текст. Документите (`documento.ts`) и досието (`libretto-pdf.ts`) рисуват само
// своето съдържание.

import PDFDocument from "pdfkit";
import { registraCaratteri, type Caratteri } from "@/lib/pdf/carattere";
import { riconosciLogo } from "@/lib/pdf/logo";
import {
  MARGINI,
  MODELLO_PREDEFINITO,
  type ModelloDocumenti,
} from "@/lib/pdf/modello";

export const INK = "#000000";
export const MUTED = "#555555";
const LINEA = 0.6;
const SFONDO = "#ececec";
/** Височината на долния ред — съдържанието свършва над него. */
const PIEDE = 18;
/** Логото в главата: вписано в ширината на шаблона × тази височина. */
const LOGO_ALTEZZA = 46;

/** Данните на издаващата фирма (cedente/prestatore). */
export interface Azienda {
  ragioneSociale: string;
  partitaIva?: string | null;
  codiceFiscale?: string | null;
  indirizzo?: string | null;
  cap?: string | null;
  citta?: string | null;
  provincia?: string | null;
  telefono?: string | null;
  email?: string | null;
  pec?: string | null;
  iban?: string | null;
  rea?: string | null;
  capitaleSociale?: string | null;
  notePiePagina?: string | null;
  sitoWeb?: string | null;
  /** PNG/JPEG, вече проверено и почистено при качването (`logo.ts`). */
  logo?: Uint8Array | null;
}

export const dataIt = (d: Date) =>
  `${String(d.getUTCDate()).padStart(2, "0")}/${String(d.getUTCMonth() + 1).padStart(2, "0")}/${d.getUTCFullYear()}`;

const FORMATO_ROMA = new Intl.DateTimeFormat("it-IT", {
  timeZone: "Europe/Rome",
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
});

/** „02/12/2026, 10:05“ — часът по Рим, за долния ред. */
const dataOraRoma = (d: Date) => FORMATO_ROMA.format(d);

/** „Via Roma 1, 20121 Milano (MI)“ — празното отпада. */
export function indirizzoCompleto(a: {
  indirizzo?: string | null;
  cap?: string | null;
  citta?: string | null;
  provincia?: string | null;
}): string {
  const luogo = [a.cap, a.citta, a.provincia && `(${a.provincia})`]
    .filter(Boolean)
    .join(" ");
  return [a.indirizzo, luogo].filter(Boolean).join(", ");
}

/** „P. IVA … · C.F. …“ — празното отпада. */
export function codiciFiscali(a: {
  partitaIva?: string | null;
  codiceFiscale?: string | null;
}): string {
  return [
    a.partitaIva && `P. IVA ${a.partitaIva}`,
    a.codiceFiscale && `C.F. ${a.codiceFiscale}`,
  ]
    .filter(Boolean)
    .join(" · ");
}

/** Текстът на един ред с текущия шрифт: по-дългият се съкращава с „…“. */
export function unaRiga(
  pdf: PDFKit.PDFDocument,
  testo: string,
  larghezza: number,
): string {
  if (pdf.widthOfString(testo) <= larghezza) return testo;
  let basso = 0;
  let alto = testo.length;
  while (basso < alto) {
    const mezzo = Math.ceil((basso + alto) / 2);
    if (pdf.widthOfString(`${testo.slice(0, mezzo).trimEnd()}…`) <= larghezza)
      basso = mezzo;
    else alto = mezzo - 1;
  }
  return `${testo.slice(0, basso).trimEnd()}…`;
}

/** Текстът в най-много `righe` реда с текущия шрифт, съкратен с „…“. */
export function inRighe(
  pdf: PDFKit.PDFDocument,
  testo: string,
  larghezza: number,
  righe: number,
): string {
  const max = pdf.heightOfString("X", { width: larghezza }) * righe + 0.5;
  if (pdf.heightOfString(testo, { width: larghezza }) <= max) return testo;
  let basso = 0;
  let alto = testo.length;
  while (basso < alto) {
    const mezzo = Math.ceil((basso + alto) / 2);
    const prova = `${testo.slice(0, mezzo).trimEnd()}…`;
    if (pdf.heightOfString(prova, { width: larghezza }) <= max) basso = mezzo;
    else alto = mezzo - 1;
  }
  return `${testo.slice(0, basso).trimEnd()}…`;
}

/** Листът: документът, шаблонът, шрифтовете и докъде е стигнало съдържанието. */
class Foglio {
  readonly m: number;
  readonly w: number;
  /** Под това стои долният ред на страницата. */
  readonly fondo: number;
  y: number;

  constructor(
    readonly pdf: PDFKit.PDFDocument,
    readonly modello: ModelloDocumenti,
    readonly f: Caratteri,
  ) {
    this.m = pdf.page.margins.left;
    this.w = pdf.page.width - this.m * 2;
    this.fondo = pdf.page.height - pdf.page.margins.bottom;
    this.y = this.m;
  }

  /** Нова страница, когато `h` не се събира; `dopo` рисува повторената глава (на таблица). */
  spazio(h: number, dopo?: () => void): void {
    if (this.y + h <= this.fondo) return;
    this.pdf.addPage();
    this.y = this.m;
    dopo?.();
  }

  rect(x: number, y: number, w: number, h: number, sfondo = false): void {
    const p = this.pdf.save().lineWidth(LINEA).strokeColor(INK);
    if (sfondo) p.rect(x, y, w, h).fillAndStroke(SFONDO, INK);
    else p.rect(x, y, w, h).stroke();
    p.restore();
  }

  linea(x0: number, x1: number, y: number, spessore = LINEA): void {
    this.pdf
      .save()
      .lineWidth(spessore)
      .strokeColor(INK)
      .moveTo(x0, y)
      .lineTo(x1, y)
      .stroke()
      .restore();
  }

  /** Свободен текст на цялата ширина; дългият продължава на следващите страници. */
  paragrafo(testo: string, dimensione = 8.5): void {
    const t = testo.trim();
    if (!t) return;
    const { pdf } = this;
    pdf.font(this.f.normale).fontSize(dimensione).fillColor(INK);
    this.spazio(pdf.heightOfString("X", { width: this.w }) * 2);
    pdf.text(t, this.m, this.y, { width: this.w });
    this.y = pdf.y + 8;
  }

  /**
   * Надпис и текст в рамка на цялата ширина (бележки, описание). Текст, по-дълъг
   * от страница, не се реже: надписът и текстът продължават без рамка.
   */
  blocco(etichetta: string, testo: string): void {
    const t = testo.trim();
    if (!t) return;
    const { pdf, m, w } = this;
    pdf.font(this.f.normale).fontSize(8);
    const h = pdf.heightOfString(t, { width: w - 10 }) + 18;
    const intestazione = () =>
      pdf
        .font(this.f.grassetto)
        .fontSize(7)
        .fillColor(INK)
        .text(etichetta, m + 5, this.y + 4, { lineBreak: false });
    if (h > this.fondo - this.m) {
      this.spazio(40);
      intestazione();
      pdf
        .font(this.f.normale)
        .fontSize(8)
        .text(t, m + 5, this.y + 13, { width: w - 10 });
      this.y = pdf.y + 10;
      return;
    }
    this.spazio(h);
    this.rect(m, this.y, w, h);
    intestazione();
    pdf
      .font(this.f.normale)
      .fontSize(8)
      .fillColor(INK)
      .text(t, m + 5, this.y + 13, { width: w - 10 });
    this.y += h + 8;
  }
}

export type { Foglio };

/** Новият документ A4: полетата на шаблона, долното — над долния ред. */
export function apriFoglio(
  modello: ModelloDocumenti | null | undefined,
  info: { Title: string; Author: string },
): { foglio: Foglio; fine: Promise<Buffer> } {
  const mod = modello ?? MODELLO_PREDEFINITO;
  const m = MARGINI[mod.margine];
  const pdf = new PDFDocument({
    size: "A4",
    margins: { top: m, left: m, right: m, bottom: m + PIEDE },
    // Страниците се държат в паметта до края — номерът „di N" се знае едва тогава.
    bufferPages: true,
    info: { ...info, Creator: "ERP Ascensori — Carbon Stealth VCC" },
  });
  const chunks: Buffer[] = [];
  const fine = new Promise<Buffer>((risolvi, rifiuta) => {
    pdf.on("data", (c: Buffer) => chunks.push(c));
    pdf.on("end", () => risolvi(Buffer.concat(chunks)));
    pdf.on("error", rifiuta);
  });
  const f = registraCaratteri(pdf, mod.carattere);
  pdf.font(f.normale);
  return { foglio: new Foglio(pdf, mod, f), fine };
}

/** Рисува логото, вписано в `larghezza` × LOGO_ALTEZZA; повреденото не проваля документа. */
function logo(
  foglio: Foglio,
  a: Azienda,
): { larghezza: number; altezza: number } | null {
  const ml = foglio.modello.logo;
  const info =
    ml.posizione !== "nessuna" && a.logo ? riconosciLogo(a.logo) : null;
  if (!a.logo || !info) return null;
  const k = Math.min(
    Math.min(ml.larghezza, 220) / info.larghezza,
    LOGO_ALTEZZA / info.altezza,
  );
  const dim = { larghezza: info.larghezza * k, altezza: info.altezza * k };
  try {
    foglio.pdf.image(Buffer.from(a.logo), foglio.m, foglio.m, {
      width: dim.larghezza,
      height: dim.altezza,
    });
    return dim;
  } catch {
    return null;
  }
}

/** Редовете с данните на фирмата: седалище и P. IVA — винаги, другото — по шаблона. */
export function righeAzienda(foglio: Foglio, a: Azienda): string[] {
  const int = foglio.modello.intestazione;
  return [
    indirizzoCompleto(a),
    codiciFiscali(a),
    [
      int.mostraTelefono && a.telefono,
      int.mostraEmail && a.email,
      int.mostraPec && a.pec && `PEC ${a.pec}`,
    ]
      .filter(Boolean)
      .join(" · "),
    int.mostraSitoWeb ? a.sitoWeb : null,
    ...int.righeExtra.split("\n").map((r) => r.trim()),
  ].filter((r): r is string => typeof r === "string" && r.length > 0);
}

/**
 * Главата като офертата на Rilievi: вляво логото (без него — наименованието с
 * получер), вдясно данните на фирмата, дребно и сиво, подравнени вдясно.
 * Наименованието, седалището и P. IVA са на листа винаги. Връща долния край.
 */
export function testataAzienda(foglio: Foglio, a: Azienda): number {
  const { pdf, m, w, f } = foglio;
  const larghezza = 250;
  const x = m + w - larghezza;
  const dim = logo(foglio, a);
  let y = m;
  if (dim) {
    pdf.font(f.grassetto).fontSize(8.5).fillColor(INK);
    pdf.text(a.ragioneSociale, x, y, { width: larghezza, align: "right" });
    y = pdf.y + 1;
  } else {
    pdf.font(f.grassetto).fontSize(12).fillColor(INK);
    pdf.text(a.ragioneSociale, m, m + 6, { width: w - larghezza - 16 });
    y += 4;
  }
  const sinistra = dim ? m + dim.altezza : pdf.y;
  pdf.font(f.normale).fontSize(7).fillColor(MUTED);
  for (const r of righeAzienda(foglio, a)) {
    pdf.text(r, x, y, { width: larghezza, align: "right" });
    y = pdf.y;
  }
  return Math.max(y, sinistra);
}

/**
 * Долният ред на всяка страница: вляво кой документ е и кога е генериран, вдясно
 * „Pagina n di N“ (по шаблона). Пише се накрая, когато N вече е известно;
 * долното поле се нулира за момента — иначе pdfkit отваря празна страница.
 */
export function piedi(
  foglio: Foglio,
  documento: string,
  generatoIl: Date,
): void {
  const { pdf, m, w, f } = foglio;
  const sinistra = `${documento} · Generato con ERP Ascensori (Carbon Stealth VCC) il ${dataOraRoma(generatoIl)}`;
  const { start, count } = pdf.bufferedPageRange();
  for (let i = start; i < start + count; i++) {
    pdf.switchToPage(i);
    const fondo = pdf.page.margins.bottom;
    pdf.page.margins.bottom = 0;
    const y = pdf.page.height - m - 8;
    pdf.font(f.normale).fontSize(6).fillColor(MUTED);
    pdf.text(unaRiga(pdf, sinistra, w - 80), m, y, {
      width: w - 80,
      lineBreak: false,
    });
    if (foglio.modello.numeriPagina)
      pdf.text(`Pagina ${i - start + 1} di ${count}`, m + w - 76, y, {
        width: 76,
        align: "right",
        lineBreak: false,
      });
    pdf.page.margins.bottom = fondo;
  }
}
