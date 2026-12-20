import { inRighe, INK, MUTED, unaRiga } from '../interventi/pdf-parti.js';

/**
 * Страницата на PDF-а на „Scheda presa impianto“ (pdf.ts): мерките, редът, заглавията на раздела и групата,
 * двойките „надпис — стойност“ в две колони и бележката на цял ред. Новата страница идва, когато следващото не
 * се събира над долния ред (там стоят предупреждението и номерът на страницата).
 */

export const PAGE = { width: 595.28, height: 841.89 };
export const M = 36;
export const W = PAGE.width - M * 2;
export const FONDO = PAGE.height - M - 18;
export const FS = 8.5;
export const GRIGIO = '#c4c4c4';

export class Pagina {
  y = M;
  constructor(readonly doc: PDFKit.PDFDocument) {}

  spazio(h: number): void {
    if (this.y + h <= FONDO) return;
    this.doc.addPage();
    this.y = M;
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

  sezione(testo: string): void {
    this.spazio(56);
    this.y += 9;
    this.doc
      .font('Sans-Bold')
      .fontSize(FS + 0.5)
      .fillColor(INK)
      .text(testo.toUpperCase(), M, this.y, { width: W, characterSpacing: 0.6, lineBreak: false });
    this.y += FS + 4;
    this.linea(this.y, INK, 0.6);
    this.y += 5;
  }

  gruppo(testo: string): void {
    this.spazio(36);
    this.y += 3;
    this.doc
      .font('Sans-Bold')
      .fontSize(FS - 0.5)
      .fillColor(MUTED)
      .text(unaRiga(this.doc, testo, W), M, this.y, { lineBreak: false });
    this.y += FS + 3;
  }

  /** Двойките на един ред в две колони; стойността — до 3 реда в колоната си. */
  coppie(voci: ReadonlyArray<{ etichetta: string; valore: string }>): void {
    const { doc } = this;
    const gap = 14;
    const colW = (W - gap) / 2;
    const eW = 108;
    for (let i = 0; i < voci.length; i += 2) {
      const riga = voci.slice(i, i + 2);
      doc.font('Sans-Bold').fontSize(FS);
      const testi = riga.map((v) => inRighe(doc, v.valore, colW - eW, 3));
      const h =
        Math.max(FS + 2, ...testi.map((s) => doc.heightOfString(s, { width: colW - eW }))) + 3;
      this.spazio(h);
      riga.forEach((v, j) => {
        const x = M + j * (colW + gap);
        doc
          .font('Sans')
          .fontSize(FS)
          .fillColor(MUTED)
          .text(unaRiga(doc, v.etichetta, eW - 6), x, this.y, { lineBreak: false });
        doc
          .font('Sans-Bold')
          .fillColor(INK)
          .text(testi[j]!, x + eW, this.y, { width: colW - eW });
      });
      this.y += h;
    }
  }

  /** Бележката: надписът, под него текстът на цял ред (до 12 реда). */
  nota(etichetta: string, valore: string): void {
    const { doc } = this;
    doc.font('Sans').fontSize(FS);
    const testo = inRighe(doc, valore, W, 12);
    const h = doc.heightOfString(testo, { width: W });
    this.spazio(Math.min(h, 60) + FS + 6);
    doc.fillColor(MUTED).text(unaRiga(doc, etichetta, W), M, this.y, { lineBreak: false });
    this.y += FS + 3;
    this.spazio(h + 3);
    doc.fillColor(INK).text(testo, M, this.y, { width: W });
    this.y += h + 4;
  }

  /** Абзац с дребен шрифт на цял ред (декларацията). */
  paragrafo(testo: string, size: number): void {
    const { doc } = this;
    doc.font('Sans').fontSize(size).fillColor(INK);
    const h = doc.heightOfString(testo, { width: W });
    this.spazio(h + 4);
    doc.text(testo, M, this.y, { width: W });
    this.y += h + 4;
  }
}

/** Таблицата с глава, която се повтаря на всяка нова страница; клетките — до `righe` реда. */
export function tabella(
  p: Pagina,
  colonne: ReadonlyArray<{ titolo: string; w: number; bold?: boolean }>,
  righe: ReadonlyArray<ReadonlyArray<string>>,
  maxRighe = 3,
): void {
  const { doc } = p;
  const intestazione = () => {
    doc
      .font('Sans')
      .fontSize(FS - 1)
      .fillColor(MUTED);
    let x = M;
    for (const c of colonne) {
      doc.text(unaRiga(doc, c.titolo, c.w - 6), x, p.y, { lineBreak: false });
      x += c.w;
    }
    p.y += FS + 2;
    p.linea(p.y, INK, 0.5);
    p.y += 1;
  };
  p.spazio(FS * 3 + 12);
  intestazione();
  for (const riga of righe) {
    doc.font('Sans').fontSize(FS);
    const celle = riga.map((s, i) => inRighe(doc, s || '—', colonne[i]!.w - 6, maxRighe));
    const h =
      Math.max(...celle.map((s, i) => doc.heightOfString(s, { width: colonne[i]!.w - 6 }))) + 6;
    if (p.y + h > FONDO) {
      doc.addPage();
      p.y = M;
      intestazione();
    }
    let x = M;
    celle.forEach((s, i) => {
      doc
        .font(colonne[i]!.bold ? 'Sans-Bold' : 'Sans')
        .fillColor(INK)
        .text(s, x, p.y + 3, { width: colonne[i]!.w - 6 });
      x += colonne[i]!.w;
    });
    p.y += h;
    p.linea(p.y);
  }
  p.y += 3;
}
