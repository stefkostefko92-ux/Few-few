import { INK, MUTED, scorri, unaRiga } from '../interventi/pdf-parti.js';

/**
 * Страницата на PDF-а на „Scheda presa impianto“ (pdf.ts): мерките, редът, заглавията на раздела и групата,
 * двойките „надпис — стойност“ в две колони и бележката на цял ред. Нищо написано не се съкращава: подписва се
 * целият лист (прегледът от 22 декември 2026). Новата страница идва, когато следващото не се събира над долния ред
 * (там стоят предупреждението и номерът на страницата); дългата бележка продължава на нея.
 */

export const PAGE = { width: 595.28, height: 841.89 };
export const M = 36;
export const W = PAGE.width - M * 2;
export const FONDO = PAGE.height - M - 18;
export const FS = 8.5;
export const GRIGIO = '#c4c4c4';

/** Колоните на двойките: надписът и стойността до него. */
const GAP = 14;
const COPPIA_W = (W - GAP) / 2;
const ETICHETTA_W = 108;
const VALORE_W = COPPIA_W - ETICHETTA_W;
/** Толкова от дълга бележка стои с надписа си, преди да продължи на следващата страница. */
const NOTA_MIN = 60;

export interface Voce {
  etichetta: string;
  valore: string;
}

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

  /** Заглавието на раздел; `segue` — височината на първото под него (не остава само в края на страницата). */
  sezione(testo: string, segue: number): void {
    this.spazio(FS + 18 + segue);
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

  gruppo(testo: string, segue: number): void {
    this.spazio(ALTEZZA_GRUPPO + segue);
    this.y += 3;
    this.doc
      .font('Sans-Bold')
      .fontSize(FS - 0.5)
      .fillColor(MUTED)
      .text(unaRiga(this.doc, testo, W), M, this.y, { lineBreak: false });
    this.y += FS + 3;
  }

  /** Височината на един ред от двойки: най-високото от надписите и стойностите му. */
  altezzaCoppia(riga: readonly Voce[]): number {
    const { doc } = this;
    doc.font('Sans').fontSize(FS);
    const etichette = riga.map((v) => doc.heightOfString(v.etichetta, { width: ETICHETTA_W - 6 }));
    doc.font('Sans-Bold');
    const valori = riga.map((v) => doc.heightOfString(v.valore, { width: VALORE_W }));
    return Math.max(FS + 2, ...etichette, ...valori) + 3;
  }

  /** Двойките на един ред в две колони; надписът и стойността — цели, на колкото реда е нужно. */
  coppie(voci: readonly Voce[]): void {
    const { doc } = this;
    for (let i = 0; i < voci.length; i += 2) {
      const riga = voci.slice(i, i + 2);
      const h = this.altezzaCoppia(riga);
      this.spazio(h);
      riga.forEach((v, j) => {
        const x = M + j * (COPPIA_W + GAP);
        doc
          .font('Sans')
          .fontSize(FS)
          .fillColor(MUTED)
          .text(v.etichetta, x, this.y, { width: ETICHETTA_W - 6 });
        doc
          .font('Sans-Bold')
          .fillColor(INK)
          .text(v.valore, x + ETICHETTA_W, this.y, { width: VALORE_W });
      });
      this.y += h;
    }
  }

  /** Колко от бележката стои с надписа си: цялата, ако е къса, иначе първите редове. */
  altezzaNota({ valore }: Voce): number {
    this.doc.font('Sans').fontSize(FS);
    return FS + 6 + Math.min(this.doc.heightOfString(valore, { width: W }), NOTA_MIN);
  }

  /** Бележката: надписът, под него целият текст на цял ред — и през страниците. */
  nota(voce: Voce): void {
    const { doc } = this;
    this.spazio(this.altezzaNota(voce));
    doc
      .font('Sans')
      .fontSize(FS)
      .fillColor(MUTED)
      .text(unaRiga(doc, voce.etichetta, W), M, this.y, { lineBreak: false });
    this.y = scorri(doc, voce.valore, M, this.y + FS + 3, W, { sopra: M, fondo: FONDO }) + 4;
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

/** Височината на заглавието на група (отстоянието, редът и празното под него). */
export const ALTEZZA_GRUPPO = FS + 6;

export interface Colonna {
  titolo: string;
  w: number;
  bold?: boolean;
}

const ALTEZZA_INTESTAZIONE = FS + 3;

function altezzaRiga(p: Pagina, colonne: readonly Colonna[], riga: readonly string[]): number {
  const { doc } = p;
  doc.fontSize(FS);
  return (
    Math.max(
      ...riga.map((s, i) => {
        doc.font(colonne[i]!.bold ? 'Sans-Bold' : 'Sans');
        return doc.heightOfString(s || '—', { width: colonne[i]!.w - 6 });
      }),
    ) + 6
  );
}

/** Главата с първия ред — толкова място иска таблицата, за да не остане главата сама. */
export const inizioTabella = (
  p: Pagina,
  colonne: readonly Colonna[],
  righe: ReadonlyArray<readonly string[]>,
): number => ALTEZZA_INTESTAZIONE + (righe[0] ? altezzaRiga(p, colonne, righe[0]) : 0);

/** Таблицата с глава, която се повтаря на всяка нова страница; клетките — с целия си текст. */
export function tabella(
  p: Pagina,
  colonne: readonly Colonna[],
  righe: ReadonlyArray<readonly string[]>,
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
  p.spazio(inizioTabella(p, colonne, righe));
  intestazione();
  for (const riga of righe) {
    const h = altezzaRiga(p, colonne, riga);
    if (p.y + h > FONDO) {
      doc.addPage();
      p.y = M;
      intestazione();
    }
    let x = M;
    riga.forEach((s, i) => {
      doc
        .font(colonne[i]!.bold ? 'Sans-Bold' : 'Sans')
        .fontSize(FS)
        .fillColor(INK)
        .text(s || '—', x, p.y + 3, { width: colonne[i]!.w - 6 });
      x += colonne[i]!.w;
    });
    p.y += h;
    p.linea(p.y);
  }
  p.y += 3;
}
