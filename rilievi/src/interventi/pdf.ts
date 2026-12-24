import { readFileSync } from 'node:fs';
import PDFDocument from 'pdfkit';
import type { ViewHelpers } from '../http/view.js';
import type { Translator } from '../i18n.js';
import { OPZIONI_PDFA } from '../legale/pdfa.js';
import { pdfFontPaths } from '../schede/pdf.js';
import { firmaSalvata } from './firma.js';
import { lavoriSalvati } from './lavori.js';
import {
  altezzaFirme,
  drawFirme,
  INK,
  MUTED,
  nomeAzienda,
  scorri,
  testoCella,
  unaRiga,
} from './pdf-parti.js';
import { numeroModulo, type InterventoFull } from './service.js';
import { improntaLeggibile } from './sigillo.js';

/**
 * PDF-ът на „Rapporto di intervento“ (собственикът, 30 ноември 2026 — новият документ, без нищо общо с
 * хартиения блок): една страница A4 по блокове — горе логото на фирмата и вдясно заглавието, номерът, денят и
 * часовете; „Impianto“ и „Chiamata“ един до друг; таблицата с работата (част, действие, описание, количество);
 * изходът, пробите и часовете на труда; бележката към клиента; подписите на техника и на клиента; долу кога е
 * потвърден и отпечатъкът. Подредбата е наша. Написаното не се съкращава — подписва се целият текст (прегледът от
 * 22 декември 2026). Обичайният лист е една страница, при много редове шрифтът намалява на стъпки; каквото не се
 * събира и с най-малкия, е с обичайния размер на няколко страници, долу на всяка „Pagina n di N“. DejaVu Sans,
 * вграден; PDF/A-2b.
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
const FONDO_PAGINA = PAGE.height - M;
/** Повече редове от толкова „Segnalazione“ не стои в колоната си, а на целия ред под двата блока. */
const RIGHE_SEGNALAZIONE = 4;
/** Толкова от дълга стойност стои с надписа си, преди да продължи на следващата страница. */
const VOCE_MIN = 60;

const pagineDi = (doc: PDFKit.PDFDocument): number => doc.bufferedPageRange().count;

/** Най-големият размер, с който листът е една страница; няма ли такъв — обичайният, на колкото страници е нужно. */
function componi(
  row: InterventoFull,
  options: InterventoPdfOptions,
): { doc: PDFKit.PDFDocument; corpo: number } {
  // Ненужните документи не се завършват.
  let primo: PDFKit.PDFDocument | null = null;
  for (const corpo of SIZES) {
    const doc = nuovoDoc(row, options);
    disegnaFoglio(doc, row, options, corpo);
    if (pagineDi(doc) === 1) return { doc, corpo };
    primo ??= doc;
  }
  return { doc: primo!, corpo: SIZES[0]! };
}

export function renderInterventoPdf(
  row: InterventoFull,
  options: InterventoPdfOptions,
): Promise<Buffer> {
  const { doc } = componi(row, options);
  numeriDiPagina(doc, options.t);
  const chunks: Buffer[] = [];
  const done = new Promise<Buffer>((resolve, reject) => {
    doc.on('data', (chunk: Buffer) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
  });
  doc.end();
  return done;
}

/** Избраният размер на текста и броят на страниците с него (тестът: обичайният лист е една, с обичайния размер). */
export function misuraFoglio(
  row: InterventoFull,
  options: InterventoPdfOptions,
): { corpo: number; pagine: number } {
  const { doc, corpo } = componi(row, options);
  return { corpo, pagine: pagineDi(doc) };
}

/** „Pagina n di N“ долу — само когато листът е повече от една страница. */
function numeriDiPagina(doc: PDFKit.PDFDocument, t: Translator): void {
  const { start, count } = doc.bufferedPageRange();
  if (count < 2) return;
  for (let i = start; i < start + count; i += 1) {
    doc.switchToPage(i);
    doc.font('Sans').fontSize(6.5).fillColor(MUTED);
    doc.text(t('interventi.pagina', { n: i + 1, tot: count }), M, FONDO_PAGINA + 6, {
      width: W,
      align: 'right',
      lineBreak: false,
    });
  }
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
    margins: { top: M, left: M, right: M, bottom: 4 },
    bufferPages: true,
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
 * „Надпис — стойност“: надписът в колона с ширина `eW` (един ред), стойността вдясно, цяла. Стойностите на един блок
 * започват на една линия. Връща y под реда.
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
): number {
  doc.font('Sans').fontSize(fs).fillColor(MUTED);
  doc.text(unaRiga(doc, etichetta, eW - 4), x, y, { width: eW - 4, lineBreak: false });
  doc.font('Sans-Bold').fillColor(INK);
  doc.text(testoCella(doc, valore || '—', w - eW), x + eW, y, { width: w - eW });
  return Math.max(doc.y, y + fs + 2) + 2;
}

/** Целият лист с основен размер `fs`; каквото не влиза, продължава на следваща страница. */
function disegnaFoglio(
  doc: PDFKit.PDFDocument,
  row: InterventoFull,
  options: InterventoPdfOptions,
  fs: number,
): void {
  const { t, fmt } = options;
  let y = M;
  // Мястото за следващото: на нова страница `dopo` рисува отгоре (главата на таблицата).
  const spazio = (alto: number, dopo?: () => void) => {
    if (y + alto <= FONDO_PAGINA) return;
    doc.addPage();
    y = M;
    dopo?.();
  };
  /** Стойност на целия ред; дългата продължава на следващите страници. */
  const voceIntera = (etichetta: string, valore: string, eW: number) => {
    doc.font('Sans-Bold').fontSize(fs);
    const alto = doc.heightOfString(valore || '—', { width: W - eW });
    spazio(Math.min(alto, VOCE_MIN) + 2);
    doc.font('Sans').fillColor(MUTED);
    doc.text(unaRiga(doc, etichetta, eW - 4), M, y, { width: eW - 4, lineBreak: false });
    doc.font('Sans-Bold');
    const pagina = { sopra: M, fondo: FONDO_PAGINA };
    y = scorri(doc, valore || '—', M + eW, y, W - eW, pagina) + Math.max(0, fs + 2 - alto) + 2;
  };
  const scelta = (gruppo: string, value: string | null) =>
    value ? t(`interventi.${gruppo}.${value}`) : '—';

  // Горе: логото (без лого — името на фирмата) вляво; заглавието, номерът, денят и часовете вдясно.
  if (options.logo) doc.image(options.logo, M, M, { fit: [LOGO.width, LOGO.height] });
  else nomeAzienda(doc, row.azienda.name, M, M + 4, LOGO.width + 40, LOGO.height - 2);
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
  y = Math.max(M + LOGO.height, doc.y) + 8;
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
  ys = voce(doc, campo('indirizzo'), row.indirizzo ?? '', M, ys, colW, eS, fs);
  ys = voce(doc, campo('citta'), row.citta ?? '', M, ys, colW, eS, fs);
  ys = voce(doc, campo('matricola'), row.matricola ?? '', M, ys, colW, eS, fs);
  ys = voce(doc, campo('numeroImpianto'), row.numeroImpianto ?? '', M, ys, colW, eS, fs);
  ys = voce(doc, campo('tecnici'), row.tecnici ?? '', M, ys, colW, eS, fs);
  const eD = colonnaEtichette(
    doc,
    ['motivo', 'trovato', 'segnalazione'].map(campo),
    fs,
    colW * 0.45,
  );
  let yd = titoloBlocco(doc, t('interventi.sezione.chiamata'), xs, y, colW, fs);
  yd = voce(doc, campo('motivo'), scelta('motivo', row.motivo), xs, yd, colW, eD, fs);
  yd = voce(doc, campo('trovato'), scelta('trovato', row.trovato), xs, yd, colW, eD, fs);
  // Дългата „Segnalazione“ — на целия ред под двата блока, не тясна колона до празно място.
  const segnalazione = row.segnalazione ?? '';
  doc.font('Sans-Bold').fontSize(fs);
  const lunga =
    doc.heightOfString(segnalazione, { width: colW - eD }) >
    doc.heightOfString('X', { width: colW }) * RIGHE_SEGNALAZIONE + 0.5;
  if (!lunga) yd = voce(doc, campo('segnalazione'), segnalazione, xs, yd, colW, eD, fs);
  y = Math.max(ys, yd);
  if (lunga) voceIntera(campo('segnalazione'), segnalazione, eD);
  y += 8;

  // „Lavori eseguiti“: таблица с главата отгоре (и на всяка нова страница) и тънка линия под всеки ред.
  const cols = [
    { k: 'parte', w: W * 0.24 },
    { k: 'azione', w: W * 0.17 },
    { k: 'descrizione', w: W * 0.47 },
    { k: 'quantita', w: W * 0.12 },
  ] as const;
  const pad = 3;
  const intestazione = () => {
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
  };
  const lavori = lavoriSalvati(row.lavori).map((l) => {
    const valori = {
      parte: t(`interventi.parte.${l.parte}`),
      azione: t(`interventi.azione.${l.azione}`),
      descrizione: l.descrizione,
      quantita: l.quantita,
    };
    doc.fontSize(fs);
    const celle = cols.map((c) => {
      doc.font(c.k === 'descrizione' ? 'Sans' : 'Sans-Bold');
      const testo = valori[c.k] || '—';
      return { ...c, testo, alto: doc.heightOfString(testo, { width: c.w - pad * 2 }) };
    });
    return { celle, alto: Math.max(fs + 2, ...celle.map((c) => c.alto)) + 6 };
  });
  spazio(fs * 2 + 12 + (lavori[0]?.alto ?? fs + 9));
  y = titoloBlocco(doc, t('interventi.sezione.lavori'), M, y, W, fs);
  intestazione();
  if (lavori.length === 0) {
    doc
      .font('Sans')
      .fontSize(fs)
      .fillColor(MUTED)
      .text(t('interventi.nessunLavoro'), M + pad, y + 4, { width: W - pad * 2, lineBreak: false });
    y += fs + 9;
  }
  for (const { celle, alto } of lavori) {
    spazio(alto, intestazione);
    let x = M;
    for (const c of celle) {
      doc
        .font(c.k === 'descrizione' ? 'Sans' : 'Sans-Bold')
        .fontSize(fs)
        .fillColor(INK)
        .text(c.testo, x + pad, y + 3, { width: c.w - pad * 2 });
      x += c.w;
    }
    y += alto;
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
  spazio((fs + 4) * 4 + 8);
  y = titoloBlocco(doc, t('interventi.sezione.esito'), M, y, W, fs);
  const eE = colonnaEtichette(doc, ['esito', 'prove', 'ore', 'note'].map(campo), fs, W * 0.4);
  const ore = (value: { toString(): string } | null) => fmt.num(value) || '—';
  voceIntera(campo('esito'), scelta('esito', row.esito), eE);
  voceIntera(campo('prove'), row.prove ? t('interventi.si') : t('interventi.no'), eE);
  voceIntera(
    campo('ore'),
    t('interventi.oreRiga', { tecnico: ore(row.oreTecnico), totale: ore(row.oreTotali) }),
    eE,
  );
  if (row.note) voceIntera(campo('note'), row.note, eE);
  y += 10;

  // Подписите — заедно, на една страница: техникът вляво, клиентът вдясно; под тях — кога е потвърден листът и
  // отпечатъкът.
  const firmaW = (W - 30) / 2;
  const firme = [
    [t('interventi.firma.tecnico'), row.firmaTecnicoNome, firmaSalvata(row.firmaTecnico)],
    [t('interventi.firma.cliente'), row.firmaClienteNome, firmaSalvata(row.firmaCliente)],
  ] as const;
  // Отпечатъкът на подписаното съдържание — същият, който е бил на екрана при подписа. PDF се прави само за
  // лист с непокътнат печат (interventi-invio.ts), затова „verificata“ е вярно.
  const sotto: Array<[number, string]> = [];
  if (row.confermatoAt) {
    const name = row.confermatoBy?.name ?? '—';
    sotto.push([7, t('interventi.confermato', { at: fmt.dateTime(row.confermatoAt), name })]);
    if (row.impronta)
      sotto.push([6.5, t('interventi.sigillo.pdf', { impronta: improntaLeggibile(row.impronta) })]);
  }
  const centrato = { width: W, align: 'center' } as const;
  const altoSotto = sotto.map(([size, testo]) => {
    doc.font('Sans').fontSize(size);
    return doc.heightOfString(testo, centrato) + 1.5;
  });
  spazio(altezzaFirme(doc, firme, firmaW) + 6 + altoSotto.reduce((a, b) => a + b, 0));
  y = drawFirme(doc, firme, M, y, firmaW, 30) + 6;
  sotto.forEach(([size, testo], i) => {
    doc.font('Sans').fontSize(size).fillColor(MUTED).text(testo, M, y, centrato);
    y += altoSotto[i]!;
  });
}
