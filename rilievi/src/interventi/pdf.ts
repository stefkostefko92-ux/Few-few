import { readFileSync } from 'node:fs';
import PDFDocument from 'pdfkit';
import type { ViewHelpers } from '../http/view.js';
import type { Translator } from '../i18n.js';
import { OPZIONI_PDFA } from '../legale/pdfa.js';
import { pdfFontPaths } from '../schede/pdf.js';
import { firmaSalvata } from './firma.js';
import { lavoriSalvati } from './lavori.js';
import { drawFirma, INK, inRighe, MUTED, unaRiga } from './pdf-parti.js';
import { numeroModulo, type InterventoFull } from './service.js';
import { improntaLeggibile } from './sigillo.js';

/**
 * PDF-ът на „Rapporto di intervento“ (собственикът, 30 ноември 2026 — новият документ, без нищо общо с
 * хартиения блок): една страница A4 по блокове — горе логото на фирмата и вдясно заглавието, номерът, денят и
 * часовете; „Impianto“ и „Chiamata“ един до друг; таблицата с работата (част, действие, описание, количество);
 * изходът, пробите и часовете на труда; бележката към клиента; подписите на техника и на клиента; долу кога е
 * потвърден и отпечатъкът. Подредбата е наша. Дългите текстове се съкращават с „…“, а при много редове шрифтът
 * намалява на стъпки — листът е винаги една страница. DejaVu Sans, вграден; PDF/A-2b.
 */
const PAGE = { width: 595.28, height: 841.89 };
const M = 34;
const W = PAGE.width - M * 2;
const LOGO = { width: 180, height: 46 };
const GRIGIO = '#d6d6d6';

export interface InterventoPdfOptions {
  t: Translator;
  fmt: ViewHelpers;
  fontDir: string;
  logo: Buffer | null;
}

/** Размерът на основния текст: обичайният, а при много редове — по-малък на стъпки. */
const SIZES = [8.5, 8, 7.5, 7, 6.5, 6];

/** Долната граница на съдържанието на страницата. */
export const FONDO_PAGINA = PAGE.height - M;

export function renderInterventoPdf(
  row: InterventoFull,
  options: InterventoPdfOptions,
): Promise<Buffer> {
  let doc = nuovoDoc(row, options);
  let end = disegnaFoglio(doc, row, options, SIZES[0]!);
  // Преливащият лист се рисува наново с по-малкия размер; ненужните документи не се завършват.
  for (const size of SIZES.slice(1)) {
    if (end <= FONDO_PAGINA) break;
    doc = nuovoDoc(row, options);
    end = disegnaFoglio(doc, row, options, size);
  }
  const chunks: Buffer[] = [];
  const done = new Promise<Buffer>((resolve, reject) => {
    doc.on('data', (chunk: Buffer) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
  });
  doc.end();
  return done;
}

/** Избраният размер на текста и докъде стига листът с него (тестът: една страница, обичайният размер). */
export function fineFoglio(
  row: InterventoFull,
  options: InterventoPdfOptions,
): { corpo: number; fine: number } {
  let fine = Infinity;
  let corpo = SIZES[0]!;
  for (const size of SIZES) {
    corpo = size;
    fine = disegnaFoglio(nuovoDoc(row, options), row, options, size);
    if (fine <= FONDO_PAGINA) break;
  }
  return { corpo, fine };
}

/** DejaVu се чете веднъж за процеса (pdfkit иначе чете файловете синхронно при всеки документ). */
const fontCache = new Map<string, { regular: Buffer; bold: Buffer }>();

export function fontsOf(dir: string): { regular: Buffer; bold: Buffer } {
  let fonts = fontCache.get(dir);
  if (!fonts) {
    const paths = pdfFontPaths(dir);
    fonts = { regular: readFileSync(paths.regular), bold: readFileSync(paths.bold) };
    fontCache.set(dir, fonts);
  }
  return fonts;
}

function nuovoDoc(row: InterventoFull, options: InterventoPdfOptions): PDFKit.PDFDocument {
  const fonts = fontsOf(options.fontDir);
  const doc = new PDFDocument({
    // Потвърденият документ е за архива: PDF/A-2b (legale/pdfa.ts).
    ...OPZIONI_PDFA,
    size: 'A4',
    margin: M,
    info: {
      Title: `${options.t('interventi.titolo')} n. ${numeroModulo(row.numero)}`,
      Author: row.azienda.name,
      Creator: 'Rilievi Impianti — Carbon Stealth VCC',
    },
  });
  doc.registerFont('Sans', fonts.regular);
  doc.registerFont('Sans-Bold', fonts.bold);
  // Без шрифт по подразбиране (PDF/A): вграденият — преди всеки текст.
  doc.font('Sans');
  return doc;
}

/** Хоризонтална линия през цялата ширина. */
function linea(doc: PDFKit.PDFDocument, y: number, spessore = 0.6, colore = INK): void {
  doc
    .save()
    .lineWidth(spessore)
    .strokeColor(colore)
    .moveTo(M, y)
    .lineTo(M + W, y)
    .stroke()
    .restore();
}

/** Заглавието на блок: малки удебелени букви и тънка линия под тях. Връща y под линията. */
function titoloBlocco(
  doc: PDFKit.PDFDocument,
  testo: string,
  x: number,
  y: number,
  w: number,
  fs: number,
): number {
  doc
    .font('Sans-Bold')
    .fontSize(fs)
    .fillColor(INK)
    .text(testo.toUpperCase(), x, y, { width: w, characterSpacing: 0.6, lineBreak: false });
  const sotto = y + fs + 3;
  doc
    .save()
    .lineWidth(0.4)
    .strokeColor(GRIGIO)
    .moveTo(x, sotto)
    .lineTo(x + w, sotto)
    .stroke()
    .restore();
  return sotto + 4;
}

/** Ширината на колоната с надписите на един блок: най-дългият надпис, най-много `max`. */
function colonnaEtichette(
  doc: PDFKit.PDFDocument,
  etichette: readonly string[],
  fs: number,
  max: number,
): number {
  doc.font('Sans').fontSize(fs);
  return Math.min(max, Math.max(...etichette.map((e) => doc.widthOfString(e))) + 8);
}

/**
 * „Надпис — стойност“: надписът в колона с ширина `eW` (един ред, при нужда съкратен), стойността вдясно в най-много
 * `righe` реда. Стойностите на един блок започват на една линия. Връща y под реда.
 */
function voce(
  doc: PDFKit.PDFDocument,
  etichetta: string,
  valore: string,
  x: number,
  y: number,
  w: number,
  eW: number,
  fs: number,
  righe = 1,
): number {
  doc.font('Sans').fontSize(fs).fillColor(MUTED);
  doc.text(unaRiga(doc, etichetta, eW - 4), x, y, { width: eW - 4, lineBreak: false });
  doc.font('Sans-Bold').fillColor(INK);
  const vW = w - eW;
  const testo =
    righe === 1 ? unaRiga(doc, valore || '—', vW) : inRighe(doc, valore || '—', vW, righe);
  doc.text(testo, x + eW, y, { width: vW });
  return Math.max(doc.y, y + fs + 2) + 2;
}

/** Целият лист с основен размер `fs`; връща долния край на нарисуваното. */
function disegnaFoglio(
  doc: PDFKit.PDFDocument,
  row: InterventoFull,
  options: InterventoPdfOptions,
  fs: number,
): number {
  const { t, fmt } = options;
  const scelta = (gruppo: string, value: string | null) =>
    value ? t(`interventi.${gruppo}.${value}`) : '—';

  // Горе: логото (без лого — името на фирмата) вляво; заглавието, номерът, денят и часовете вдясно.
  if (options.logo) doc.image(options.logo, M, M, { fit: [LOGO.width, LOGO.height] });
  else
    doc
      .font('Sans-Bold')
      .fontSize(13)
      .fillColor(INK)
      .text(unaRiga(doc, row.azienda.name, LOGO.width + 40), M, M + 4, { lineBreak: false });
  const destra = { width: 260, align: 'right' } as const;
  const xd = M + W - 260;
  doc.font('Sans-Bold').fontSize(15).fillColor(INK).text(t('interventi.titolo'), xd, M, destra);
  doc
    .font('Sans-Bold')
    .fontSize(11)
    .text(`n. ${numeroModulo(row.numero)}`, xd, doc.y + 1, destra);
  const orari = [row.oraArrivo, row.oraFine].filter(Boolean).join(' – ');
  doc
    .font('Sans')
    .fontSize(9)
    .fillColor(MUTED)
    .text(orari ? `${fmt.day(row.data)} · ${orari}` : fmt.day(row.data), xd, doc.y + 1, destra);
  let y = Math.max(M + LOGO.height, doc.y) + 8;
  linea(doc, y, 1.4);
  y += 10;

  // „Impianto“ и „Chiamata“ един до друг.
  const gap = 18;
  const colW = (W - gap) / 2;
  const xs = M + colW + gap;
  const campo = (k: string) => t(`interventi.campo.${k}`);
  const eS = colonnaEtichette(
    doc,
    ['indirizzo', 'citta', 'matricola', 'numeroImpianto', 'tecnici'].map(campo),
    fs,
    colW * 0.4,
  );
  let ys = titoloBlocco(doc, t('interventi.sezione.impianto'), M, y, colW, fs);
  ys = voce(doc, campo('indirizzo'), row.indirizzo ?? '', M, ys, colW, eS, fs, 2);
  ys = voce(doc, campo('citta'), row.citta ?? '', M, ys, colW, eS, fs);
  ys = voce(doc, campo('matricola'), row.matricola ?? '', M, ys, colW, eS, fs);
  ys = voce(doc, campo('numeroImpianto'), row.numeroImpianto ?? '', M, ys, colW, eS, fs);
  ys = voce(doc, campo('tecnici'), row.tecnici ?? '', M, ys, colW, eS, fs, 2);
  const eD = colonnaEtichette(
    doc,
    ['motivo', 'trovato', 'segnalazione'].map(campo),
    fs,
    colW * 0.45,
  );
  let yd = titoloBlocco(doc, t('interventi.sezione.chiamata'), xs, y, colW, fs);
  yd = voce(doc, campo('motivo'), scelta('motivo', row.motivo), xs, yd, colW, eD, fs);
  yd = voce(doc, campo('trovato'), scelta('trovato', row.trovato), xs, yd, colW, eD, fs);
  yd = voce(doc, campo('segnalazione'), row.segnalazione ?? '', xs, yd, colW, eD, fs, 4);
  y = Math.max(ys, yd) + 8;

  // „Lavori eseguiti“: таблица с главата отгоре и тънка линия под всеки ред.
  y = titoloBlocco(doc, t('interventi.sezione.lavori'), M, y, W, fs);
  const cols = [
    { k: 'parte', w: W * 0.24 },
    { k: 'azione', w: W * 0.17 },
    { k: 'descrizione', w: W * 0.47 },
    { k: 'quantita', w: W * 0.12 },
  ] as const;
  const pad = 3;
  let x = M;
  doc
    .font('Sans')
    .fontSize(fs - 0.5)
    .fillColor(MUTED);
  for (const c of cols) {
    doc.text(t(`interventi.colonnaLavori.${c.k}`), x + pad, y, {
      width: c.w - pad * 2,
      lineBreak: false,
    });
    x += c.w;
  }
  y += fs + 3;
  linea(doc, y, 0.6);
  const lavori = lavoriSalvati(row.lavori);
  if (lavori.length === 0) {
    doc
      .font('Sans')
      .fontSize(fs)
      .fillColor(MUTED)
      .text(t('interventi.nessunLavoro'), M + pad, y + 4, { width: W - pad * 2, lineBreak: false });
    y += fs + 9;
  }
  for (const l of lavori) {
    const valori = {
      parte: t(`interventi.parte.${l.parte}`),
      azione: t(`interventi.azione.${l.azione}`),
      descrizione: l.descrizione,
      quantita: l.quantita,
    };
    let alto = fs + 2;
    x = M;
    for (const c of cols) {
      doc
        .font(c.k === 'descrizione' ? 'Sans' : 'Sans-Bold')
        .fontSize(fs)
        .fillColor(INK);
      const testo = inRighe(doc, valori[c.k] || '—', c.w - pad * 2, 2);
      doc.text(testo, x + pad, y + 3, { width: c.w - pad * 2 });
      alto = Math.max(alto, doc.y - (y + 3));
      x += c.w;
    }
    y += alto + 6;
    doc
      .save()
      .lineWidth(0.4)
      .strokeColor(GRIGIO)
      .moveTo(M, y - 2)
      .lineTo(M + W, y - 2)
      .stroke()
      .restore();
  }
  y += 6;

  // „Esito“: изходът, пробите, часовете и бележката към клиента — един под друг, стойностите на една линия.
  y = titoloBlocco(doc, t('interventi.sezione.esito'), M, y, W, fs);
  const eE = colonnaEtichette(doc, ['esito', 'prove', 'ore', 'note'].map(campo), fs, W * 0.4);
  const ore = (value: { toString(): string } | null) => fmt.num(value) || '—';
  y = voce(doc, campo('esito'), scelta('esito', row.esito), M, y, W, eE, fs);
  y = voce(
    doc,
    campo('prove'),
    row.prove ? t('interventi.si') : t('interventi.no'),
    M,
    y,
    W,
    eE,
    fs,
  );
  y = voce(
    doc,
    campo('ore'),
    t('interventi.oreRiga', { tecnico: ore(row.oreTecnico), totale: ore(row.oreTotali) }),
    M,
    y,
    W,
    eE,
    fs,
  );
  if (row.note) y = voce(doc, campo('note'), row.note, M, y, W, eE, fs, 5);
  y += 10;

  // Подписите: техникът вляво, клиентът вдясно; под тях — кога е потвърден листът и отпечатъкът.
  const firmaW = (W - 30) / 2;
  const firme = [
    [t('interventi.firma.tecnico'), row.firmaTecnicoNome, firmaSalvata(row.firmaTecnico)],
    [t('interventi.firma.cliente'), row.firmaClienteNome, firmaSalvata(row.firmaCliente)],
  ] as const;
  let end = y;
  firme.forEach(([label, nome, firma], i) => {
    end = Math.max(end, drawFirma(doc, label, nome, firma, M + i * (firmaW + 30), y, firmaW));
  });
  y = end;
  if (row.confermatoAt) {
    doc
      .font('Sans')
      .fontSize(7)
      .fillColor(MUTED)
      .text(
        t('interventi.confermato', {
          at: fmt.dateTime(row.confermatoAt),
          name: row.confermatoBy?.name ?? '—',
        }),
        M,
        y + 6,
        { width: W, align: 'center', lineBreak: false },
      );
    y += 15;
    // Отпечатъкът на подписаното съдържание — същият, който е бил на екрана при подписа. PDF се прави само за
    // лист с непокътнат печат (interventi-invio.ts), затова „verificata“ е вярно.
    if (row.impronta) {
      doc.font('Sans').fontSize(6.5).fillColor(MUTED);
      const riga = t('interventi.sigillo.pdf', { impronta: improntaLeggibile(row.impronta) });
      doc.text(unaRiga(doc, riga, W), M, y, { width: W, align: 'center', lineBreak: false });
      y += 10;
    }
  }
  return y;
}
