import PDFDocument from 'pdfkit';
import type { ViewHelpers } from '../http/view.js';
import type { Translator } from '../i18n.js';
import { firmaSalvata } from '../interventi/firma.js';
import { drawFirma, inRighe, INK, MUTED, unaRiga } from '../interventi/pdf-parti.js';
import { fontsOf } from '../interventi/pdf.js';
import { improntaLeggibile } from '../interventi/sigillo.js';
import { OPZIONI_PDFA } from '../legale/pdfa.js';
import type { VerbaleFull } from './service.js';
import { documentiSalvati, DOCUMENTI, PARTI_VERBALE, partiSalvate } from './voci.js';

/**
 * PDF-ът на „Verbale di chiusura cantiere“ (30 ноември 2026, наш облик — като „Rapporto di intervento“ и „Buono di
 * lavoro“): горе логото на фирмата, вдясно заглавието, копието („Copia azienda“ / „Copia installatore“) и денят;
 * „Cantiere“, частите на уредбата с докъде са предадени и бележката, предадените документи, изходът и резервите,
 * двата подписа (за изпълняващата фирма и за комитента), под тях — кога е потвърден и отпечатъкът. Обичайният
 * протокол е една страница; по-дълъг продължава на следваща, долу на всяка — копието и „Pagina n di N“.
 * PDF/A-2b, DejaVu Sans вграден.
 */

export const COPIE = ['azienda', 'installatore'] as const;
export type Copia = (typeof COPIE)[number];

export interface VerbalePdfOptions {
  t: Translator;
  fmt: ViewHelpers;
  fontDir: string;
  logo: Buffer | null;
  copia: Copia;
}

const PAGE = { width: 595.28, height: 841.89 };
const M = 36;
const W = PAGE.width - M * 2;
const FONDO = PAGE.height - M - 14;
const FS = 9;
const GRIGIO = '#c4c4c4';

function nuovoDoc(options: VerbalePdfOptions, azienda: string): PDFKit.PDFDocument {
  const fonts = fontsOf(options.fontDir);
  const doc = new PDFDocument({
    // Потвърденият документ е за архива: PDF/A-2b (legale/pdfa.ts).
    ...OPZIONI_PDFA,
    size: 'A4',
    margins: { top: M, left: M, right: M, bottom: 4 },
    bufferPages: true,
    info: {
      Title: `${options.t('verbali.titolo')} — ${options.t(`verbali.copia.${options.copia}`)}`,
      Author: azienda,
      Creator: 'Rilievi Impianti — Carbon Stealth VCC',
    },
  });
  doc.registerFont('Sans', fonts.regular);
  doc.registerFont('Sans-Bold', fonts.bold);
  // Без шрифт по подразбиране (PDF/A): вграденият — преди всеки текст.
  doc.font('Sans');
  return doc;
}

class Pagina {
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

  titolo(testo: string, minimo: number): void {
    this.spazio(minimo);
    this.y += 8;
    this.doc
      .font('Sans-Bold')
      .fontSize(FS)
      .fillColor(INK)
      .text(testo.toUpperCase(), M, this.y, { width: W, characterSpacing: 0.6, lineBreak: false });
    this.y += FS + 3;
    this.linea(this.y, INK, 0.5);
    this.y += 5;
  }

  /** „Надпис — стойност“ на целия ред; стойността в най-много `righe` реда. */
  voce(etichetta: string, valore: string | null, eW: number, righe = 1): void {
    const { doc } = this;
    doc.font('Sans-Bold').fontSize(FS);
    const testo =
      righe === 1
        ? unaRiga(doc, valore || '—', W - eW)
        : inRighe(doc, valore || '—', W - eW, righe);
    const h = Math.max(doc.heightOfString(testo, { width: W - eW }), FS + 2) + 3;
    this.spazio(h);
    doc
      .font('Sans')
      .fillColor(MUTED)
      .text(unaRiga(doc, etichetta, eW - 6), M, this.y, { lineBreak: false });
    doc
      .font('Sans-Bold')
      .fillColor(INK)
      .text(testo, M + eW, this.y, { width: W - eW });
    this.y += h;
  }
}

function disegna(doc: PDFKit.PDFDocument, row: VerbaleFull, options: VerbalePdfOptions): void {
  const { t, fmt } = options;
  const p = new Pagina(doc);

  // Горе: логото (без лого — името на фирмата) вляво; заглавието, копието и денят вдясно.
  if (options.logo) doc.image(options.logo, M, M, { fit: [170, 44] });
  else
    doc
      .font('Sans-Bold')
      .fontSize(13)
      .fillColor(INK)
      .text(unaRiga(doc, row.azienda.name, 220), M, M + 4, { lineBreak: false });
  const destra = { width: 260, align: 'right' } as const;
  const xd = M + W - 260;
  doc.font('Sans-Bold').fontSize(14).fillColor(INK).text(t('verbali.titolo'), xd, M, destra);
  doc
    .font('Sans-Bold')
    .fontSize(10)
    .text(t(`verbali.copia.${options.copia}`), xd, doc.y + 2, destra);
  doc
    .font('Sans')
    .fontSize(9)
    .fillColor(MUTED)
    .text(fmt.day(row.data), xd, doc.y + 1, destra);
  p.y = Math.max(M + 48, doc.y + 6);
  p.linea(p.y, INK, 1.4);
  p.y += 4;

  const c = (k: string) => t(`verbali.campo.${k}`);
  p.titolo(t('verbali.sezione.cantiere'), 60);
  const eC = 140;
  p.voce(c('indirizzo'), row.indirizzo, eC, 2);
  p.voce(c('buono'), row.buono, eC);

  // Частите: таблица „Parte — Stato — Note“.
  const cols = { parte: W * 0.39, stato: W * 0.2, nota: W * 0.41 };
  const intestazione = () => {
    doc
      .font('Sans')
      .fontSize(FS - 1)
      .fillColor(MUTED);
    doc.text(t('verbali.colonna.parte'), M, p.y, { width: cols.parte - 6, lineBreak: false });
    doc.text(t('verbali.colonna.stato'), M + cols.parte, p.y, {
      width: cols.stato - 6,
      lineBreak: false,
    });
    doc.text(t('verbali.colonna.nota'), M + cols.parte + cols.stato, p.y, {
      width: cols.nota,
      lineBreak: false,
    });
    p.y += FS + 2;
    p.linea(p.y, INK, 0.5);
    p.y += 1;
  };
  p.titolo(t('verbali.sezione.parti'), 80);
  intestazione();
  const parti = partiSalvate(row.parti);
  for (const key of PARTI_VERBALE) {
    const v = parti[key];
    doc.font('Sans').fontSize(FS);
    const nota = v?.n ? inRighe(doc, v.n, cols.nota - 4, 3) : '';
    const h = Math.max(FS + 8, nota ? doc.heightOfString(nota, { width: cols.nota - 4 }) + 8 : 0);
    if (p.y + h > FONDO) {
      doc.addPage();
      p.y = M;
      intestazione();
    }
    doc.font('Sans').fontSize(FS).fillColor(INK);
    doc.text(unaRiga(doc, t(`verbali.parte.${key}`), cols.parte - 6), M, p.y + 4, {
      lineBreak: false,
    });
    doc.font('Sans-Bold').text(v?.s ? t(`verbali.stato.${v.s}`) : '—', M + cols.parte, p.y + 4, {
      width: cols.stato - 6,
      lineBreak: false,
    });
    if (nota)
      doc.font('Sans').text(nota, M + cols.parte + cols.stato, p.y + 4, { width: cols.nota - 4 });
    p.y += h;
    p.linea(p.y);
  }

  // Документите: „Documento — Sì / No / Non previsto“.
  p.titolo(t('verbali.sezione.documenti'), 60);
  const documenti = documentiSalvati(row.documenti);
  const eD = W * 0.5;
  for (const key of DOCUMENTI) {
    const r = documenti[key];
    p.voce(t(`verbali.documento.${key}`), r ? t(`verbali.risposta.${r}`) : null, eD);
  }

  p.titolo(t('verbali.sezione.esito'), 50);
  const eE = 160;
  p.voce(c('esito'), row.esito ? t(`verbali.esito.${row.esito}`) : null, eE);
  p.voce(c('riserve'), row.riserve, eE, 8);

  // Подписите — заедно, на една страница: за фирмата вляво, за комитента вдясно.
  p.spazio(100);
  p.y += 12;
  const firmaW = (W - 30) / 2;
  const firme = [
    [t('verbali.firma.tecnico'), row.firmaTecnicoNome, firmaSalvata(row.firmaTecnico)],
    [t('verbali.firma.supervisore'), row.firmaSupervisoreNome, firmaSalvata(row.firmaSupervisore)],
  ] as const;
  let end = p.y;
  firme.forEach(([label, nome, firma], i) => {
    end = Math.max(end, drawFirma(doc, label, nome, firma, M + i * (firmaW + 30), p.y, firmaW));
  });
  p.y = end + 8;

  // Кога е потвърден и отпечатъкът — по тях се сверява подписаното.
  if (row.confermatoAt) {
    const sotto = [
      t('verbali.confermato', {
        at: fmt.dateTime(row.confermatoAt),
        name: row.confermatoBy?.name ?? '—',
      }),
      row.impronta ? t('verbali.sigillo.pdf', { impronta: improntaLeggibile(row.impronta) }) : '',
    ].filter(Boolean);
    doc.font('Sans').fontSize(6.5).fillColor(MUTED);
    for (const riga of sotto) {
      p.spazio(9);
      doc.text(unaRiga(doc, riga, W), M, p.y, { width: W, align: 'center', lineBreak: false });
      p.y += 9;
    }
  }

  // Долу на всяка страница: копието и номерът на страницата.
  const range = doc.bufferedPageRange();
  for (let i = range.start; i < range.start + range.count; i += 1) {
    doc.switchToPage(i);
    doc.font('Sans').fontSize(6.5).fillColor(MUTED);
    doc.text(
      `${t(`verbali.copia.${options.copia}`)} · ${t('verbali.pagina', { n: i + 1, tot: range.count })}`,
      M,
      PAGE.height - M - 4,
      { width: W, align: 'right', lineBreak: false },
    );
  }
}

export function renderVerbalePdf(row: VerbaleFull, options: VerbalePdfOptions): Promise<Buffer> {
  const doc = nuovoDoc(options, row.azienda.name);
  disegna(doc, row, options);
  const chunks: Buffer[] = [];
  const done = new Promise<Buffer>((resolve, reject) => {
    doc.on('data', (chunk: Buffer) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
  });
  doc.end();
  return done;
}
