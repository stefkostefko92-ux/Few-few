import type { ViewHelpers } from '../http/view.js';
import type { Translator } from '../i18n.js';
import { pathFirma, FIRMA_H, FIRMA_W, type Firma } from '../interventi/firma.js';
import { INK, MUTED, scorri, testoCella, unaRiga } from '../interventi/pdf-parti.js';
import { dateFromDay } from '../time.js';

/**
 * Листът на PDF-а на „Buono di lavoro“ (pdf.ts): мерките на A4 и частите, от които pdf-sezioni.ts сглобява
 * разделите — заглавие на раздел над тънка линия, двойки „надпис — стойност“ с подравнени стойности, таблица с
 * глава и линии между редовете, подпис в поле, нова страница, когато нещо не се побира. Същият облик като
 * „Rapporto di intervento“ (interventi/pdf.ts): без сиви ленти и без клетки.
 */

export const PAGE = { width: 595.28, height: 841.89 };
export const M = 32;
export const W = PAGE.width - M * 2;
/** Долната граница на съдържанието — под нея стоят номерът на страницата и редът „Generato con…“. */
export const FONDO = PAGE.height - M - 16;
/** Основният размер на текста. */
export const FS = 8.5;
const GRIGIO = '#c4c4c4';
/** Толкова от дълга стойност стои с надписа си, преди да продължи на следващата страница. */
const VOCE_MIN = 60;

export interface FirmaPdf {
  firma: Firma | null;
  valida: boolean;
}

export interface BuonoPdfOptions {
  t: Translator;
  fmt: ViewHelpers;
  fontDir: string;
  logo: Buffer | null;
  azienda: { name: string; buonoCodice: string | null; buonoClausola: string | null };
  firme: ReadonlyMap<string, FirmaPdf>;
  /** Отпечатъкът на листа под подписите долу (подреден за четене), ако има такива. */
  impronta: string | null;
  generatoIl: Date;
}

export type Doc = PDFKit.PDFDocument;

/** Колона на таблица: ключ, ширина и надпис в главата. */
export interface Colonna {
  k: string;
  w: number;
  label: string;
}

export interface OpzioniRiga {
  min?: number;
  grassetto?: readonly string[];
}

export class Foglio {
  y = M;
  constructor(
    readonly doc: Doc,
    readonly o: BuonoPdfOptions,
  ) {}

  /** Нова страница, ако `h` не се побира; `dopo` — каквото се рисува отгоре на новата (главата на таблицата). */
  spazio(h: number, dopo?: () => void): void {
    if (this.y + h <= FONDO) return;
    this.doc.addPage();
    this.y = M;
    dopo?.();
  }

  linea(y: number, colore = GRIGIO, spessore = 0.4, x = M, w = W): void {
    this.doc
      .save()
      .lineWidth(spessore)
      .strokeColor(colore)
      .moveTo(x, y)
      .lineTo(x + w, y)
      .stroke()
      .restore();
  }

  /** Заглавието на раздел: малки удебелени главни букви над тънка линия. */
  titolo(testo: string, minimo = 40): void {
    this.spazio(minimo);
    this.y += 6;
    this.doc
      .font('Sans-Bold')
      .fontSize(FS)
      .fillColor(INK)
      .text(testo.toUpperCase(), M, this.y, { width: W, characterSpacing: 0.6, lineBreak: false });
    this.y += FS + 3;
    this.linea(this.y, INK, 0.5);
    this.y += 5;
  }

  /** Ширината на колоната с надписите на група двойки: най-дългият надпис, най-много `max`. */
  colonnaEtichette(etichette: readonly string[], max: number): number {
    this.doc.font('Sans').fontSize(FS);
    return Math.min(max, Math.max(...etichette.map((e) => this.doc.widthOfString(e))) + 10);
  }

  /** „Надпис — стойност“ на `y`, стойността — цяла. Връща y под реда (без да мести `this.y`). */
  voce(
    etichetta: string,
    valore: string | null,
    x: number,
    y: number,
    w: number,
    eW: number,
  ): number {
    const { doc } = this;
    this.etichetta(etichetta, x, y, eW);
    doc.font('Sans-Bold').fillColor(INK);
    doc.text(valore || '—', x + eW, y, { width: w - eW });
    return Math.max(doc.y, y + FS + 2) + 2;
  }

  private etichetta(testo: string, x: number, y: number, eW: number): void {
    this.doc.font('Sans').fontSize(FS).fillColor(MUTED);
    this.doc.text(unaRiga(this.doc, testo, eW - 6), x, y, { width: eW - 6, lineBreak: false });
  }

  /** Колко място иска началото на стойност на целия ред: цялата, а от дългата — първите редове. */
  inizioVoce(valore: string | null, eW: number): number {
    this.doc.font('Sans-Bold').fontSize(FS);
    return Math.min(this.doc.heightOfString(valore || '—', { width: W - eW }), VOCE_MIN) + 4;
  }

  /** „Надпис — стойност“ на целия ред от `this.y`; дългата стойност продължава на следващите страници. */
  voceIntera(etichetta: string, valore: string | null, eW: number): void {
    const { doc } = this;
    this.spazio(this.inizioVoce(valore, eW));
    this.etichetta(etichetta, M, this.y, eW);
    doc.font('Sans-Bold');
    const h = doc.heightOfString(valore || '—', { width: W - eW });
    this.y =
      scorri(doc, valore || '—', M + eW, this.y, W - eW, { sopra: M, fondo: FONDO }) +
      Math.max(0, FS + 2 - h) +
      2;
  }

  /** Главата на таблица: надписите в сиво и линия под тях. */
  intestazione(colonne: readonly Colonna[]): void {
    const { doc } = this;
    let x = M;
    doc
      .font('Sans')
      .fontSize(FS - 1)
      .fillColor(MUTED);
    for (const c of colonne) {
      doc.text(unaRiga(doc, c.label, c.w - 6), x, this.y, { width: c.w - 6, lineBreak: false });
      x += c.w;
    }
    this.y += FS + 2;
    this.linea(this.y, INK, 0.5);
    this.y += 1;
  }

  /** Височината на ред от таблица: най-високата клетка с целия си текст, поне `min`. */
  altezzaRiga(
    colonne: readonly Colonna[],
    valori: Readonly<Record<string, string | null>>,
    opzioni: OpzioniRiga = {},
  ): number {
    const { doc } = this;
    return Math.max(
      opzioni.min ?? 0,
      FS + 8,
      ...colonne.map((c) => {
        const v = valori[c.k];
        if (!v) return 0;
        doc.font(opzioni.grassetto?.includes(c.k) ? 'Sans-Bold' : 'Sans').fontSize(FS);
        const width = c.w - 6;
        return doc.heightOfString(testoCella(doc, v, width), { width }) + 8;
      }),
    );
  }

  /**
   * Един ред на таблица: текстовете по колоните — цели; `disegna` — каквото колоните рисуват сами (подписът).
   * На нова страница главата се повтаря.
   */
  riga(
    colonne: readonly Colonna[],
    valori: Readonly<Record<string, string | null>>,
    opzioni: OpzioniRiga = {},
    disegna?: (x: (k: string) => number, y: number, h: number) => void,
  ): void {
    const { doc } = this;
    const alto = this.altezzaRiga(colonne, valori, opzioni);
    this.spazio(alto, () => this.intestazione(colonne));
    let x = M;
    const xs: Record<string, number> = {};
    colonne.forEach((c) => {
      xs[c.k] = x;
      const v = valori[c.k];
      if (v) {
        doc
          .font(opzioni.grassetto?.includes(c.k) ? 'Sans-Bold' : 'Sans')
          .fontSize(FS)
          .fillColor(INK);
        doc.text(testoCella(doc, v, c.w - 6), x, this.y + 4, { width: c.w - 6 });
      }
      x += c.w;
    });
    disegna?.((k) => xs[k] ?? M, this.y, alto);
    this.y += alto;
    this.linea(this.y);
  }

  /** Подписът в поле: вписан и центриран; невалидният — с думи; липсващият — нищо (подписва се на ръка). */
  firma(posto: string, x: number, y: number, w: number, h: number): void {
    const stato = this.o.firme.get(posto);
    if (!stato) return;
    if (!stato.valida || !stato.firma) {
      this.doc
        .font('Sans')
        .fontSize(FS - 2)
        .fillColor(MUTED)
        .text(this.o.t('buoni.pdfTesto.nonValida'), x, y + h / 2 - 4, {
          width: w,
          align: 'center',
        });
      return;
    }
    const scale = Math.min(w / FIRMA_W, h / FIRMA_H);
    this.doc
      .save()
      .translate(x + (w - FIRMA_W * scale) / 2, y + (h - FIRMA_H * scale) / 2)
      .scale(scale)
      .path(pathFirma(stato.firma))
      .lineWidth(4)
      .lineCap('round')
      .lineJoin('round')
      .strokeColor(INK)
      .stroke()
      .restore();
  }
}

export const giorno = (o: BuonoPdfOptions, day: string | null): string | null =>
  day ? o.fmt.day(dateFromDay(day)) : null;
