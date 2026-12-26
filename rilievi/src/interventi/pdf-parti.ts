import { FIRMA_H, FIRMA_W, pathFirma, type Firma } from './firma.js';

/** Общите части на PDF-ите на документите (интервенция, бон, протокол, поемане, оферта): редът, текстът през страниците, кутийките, подписите. */
export const INK = '#000000';
export const MUTED = '#555555';
export const FS = 7;
export const BOX = 6.4;

/** Текстът на един ред с текущия шрифт: по-дългият се съкращава с „…“ (pdfkit не го прави при `continued`). */
export function unaRiga(doc: PDFKit.PDFDocument, text: string, width: number): string {
  if (doc.widthOfString(text) <= width) return text;
  let low = 0;
  let high = text.length;
  while (low < high) {
    const mid = Math.ceil((low + high) / 2);
    if (doc.widthOfString(`${text.slice(0, mid).trimEnd()}…`) <= width) low = mid;
    else high = mid - 1;
  }
  return `${text.slice(0, low).trimEnd()}…`;
}

/** Текстът в най-много `righe` реда с текущия шрифт, съкратен с „…“. */
export function inRighe(
  doc: PDFKit.PDFDocument,
  text: string,
  width: number,
  righe: number,
): string {
  const max = doc.heightOfString('X', { width }) * righe + 0.5;
  if (doc.heightOfString(text, { width }) <= max) return text;
  let low = 0;
  let high = text.length;
  while (low < high) {
    const mid = Math.ceil((low + high) / 2);
    if (doc.heightOfString(`${text.slice(0, mid).trimEnd()}…`, { width }) <= max) low = mid;
    else high = mid - 1;
  }
  return `${text.slice(0, low).trimEnd()}…`;
}

/**
 * Колко от текста влиза в `altezza` с текущия шрифт — до края на цяла дума — и останалото, за следващата страница.
 * Подписаният документ не съкращава написаното (`scorri`); „…“ (`unaRiga`, `inRighe`) е само за надписи.
 */
export function dividi(
  doc: PDFKit.PDFDocument,
  text: string,
  width: number,
  altezza: number,
): [string, string] {
  if (doc.heightOfString(text, { width }) <= altezza + 0.01) return [text, ''];
  let low = 0;
  let high = text.length;
  while (low < high) {
    const mid = Math.ceil((low + high) / 2);
    if (doc.heightOfString(text.slice(0, mid), { width }) <= altezza + 0.01) low = mid;
    else high = mid - 1;
  }
  const spazio = /\s/.test(text.charAt(low)) ? low : text.slice(0, low).search(/\s\S*$/);
  const taglio = spazio > 0 ? spazio : low;
  return [text.slice(0, taglio), text.slice(taglio).replace(/^[^\S\n]*\n?/, '')];
}

/**
 * Целият текст от `y` надолу с текущия шрифт и черно; каквото не влиза до `pagina.fondo`, продължава от
 * `pagina.sopra` на следваща страница. Връща y под последния ред (на страницата, на която е свършил).
 */
export function scorri(
  doc: PDFKit.PDFDocument,
  text: string,
  x: number,
  y: number,
  width: number,
  pagina: { sopra: number; fondo: number },
): number {
  let resto = text;
  let riga = y;
  for (;;) {
    const [qui, dopo] = dividi(doc, resto, width, pagina.fondo - riga);
    if (qui) {
      const h = doc.heightOfString(qui, { width });
      doc.fillColor(INK).text(qui, x, riga, { width });
      riga += h;
    }
    if (!dopo) return riga;
    doc.addPage();
    riga = pagina.sopra;
    resto = dopo;
  }
}

/** Клетка на таблица не е по-висока от толкова — редът ѝ стои цял на една страница. */
const ALTEZZA_CELLA = 300;

/**
 * Текстът на клетка с текущия шрифт: както е написан, а когато е от десетки кратки реда — на един дъх, редовете
 * разделени с „/“. Нищо не се губи.
 */
export function testoCella(doc: PDFKit.PDFDocument, text: string, width: number): string {
  if (doc.heightOfString(text, { width }) <= ALTEZZA_CELLA) return text;
  return text.replace(/\s*\n\s*/g, ' / ');
}

/** Името на фирмата в главата, когато няма лого: цяло — на няколко реда, при нужда с по-дребен шрифт. */
export function nomeAzienda(
  doc: PDFKit.PDFDocument,
  nome: string,
  x: number,
  y: number,
  width: number,
  altezza: number,
): void {
  doc.font('Sans-Bold').fillColor(INK);
  for (const size of [13, 11, 9, 7.5]) {
    doc.fontSize(size);
    if (doc.heightOfString(nome, { width }) <= altezza) break;
  }
  doc.text(nome, x, y, { width });
}

/** Кутийка с кръстче, когато е отметната. */
export function box(doc: PDFKit.PDFDocument, x: number, y: number, checked: boolean): void {
  doc.save().lineWidth(0.6).strokeColor(INK).rect(x, y, BOX, BOX).stroke();
  if (checked) {
    doc
      .lineWidth(1.1)
      .moveTo(x + 1.1, y + 1.1)
      .lineTo(x + BOX - 1.1, y + BOX - 1.1)
      .moveTo(x + BOX - 1.1, y + 1.1)
      .lineTo(x + 1.1, y + BOX - 1.1)
      .stroke();
  }
  doc.restore();
}

export function tickAt(
  doc: PDFKit.PDFDocument,
  x: number,
  y: number,
  checked: boolean,
  label: string,
): void {
  box(doc, x, y, checked);
  doc
    .font('Sans')
    .fontSize(8)
    .fillColor(INK)
    .text(label, x + BOX + 3, y - 0.8, { lineBreak: false });
}

export function dotted(doc: PDFKit.PDFDocument, x0: number, x1: number, y: number): void {
  doc
    .save()
    .lineWidth(0.5)
    .strokeColor(MUTED)
    .dash(0.8, { space: 1.6 })
    .moveTo(x0, y)
    .lineTo(x1, y)
    .stroke()
    .undash()
    .restore();
}

export type FirmaStampata = readonly [label: string, nome: string | null, firma: Firma | null];

/** Полето с подписа под реда с името. */
const FIRMA_ALTA = 52;

/** Името до надписа си, ако се събира на реда; иначе цяло под него. Височината на реда — еднаква за всички. */
function nomeSotto(doc: PDFKit.PDFDocument, [label, nome]: FirmaStampata, width: number): number {
  doc.font('Sans').fontSize(8);
  const libero = width - doc.widthOfString(`${label}: `);
  doc.font('Sans-Bold');
  const testo = nome ?? '—';
  return doc.widthOfString(testo) <= libero ? 0 : doc.heightOfString(testo, { width });
}

const testaFirme = (doc: PDFKit.PDFDocument, firme: readonly FirmaStampata[], width: number) =>
  12 + Math.max(...firme.map((f) => nomeSotto(doc, f, width)));

/** Колко високи са подписите с имената си — за да останат заедно на една страница. */
export function altezzaFirme(
  doc: PDFKit.PDFDocument,
  firme: readonly FirmaStampata[],
  width: number,
): number {
  return testaFirme(doc, firme, width) + FIRMA_ALTA;
}

/**
 * Подписите един до друг: „Firma del tecnico: Mario Rossi“ (дългото име — цяло, на следващия ред), под тях
 * полетата с щрихите на една линия. Връща долния им край.
 */
export function drawFirme(
  doc: PDFKit.PDFDocument,
  firme: readonly FirmaStampata[],
  x0: number,
  y: number,
  width: number,
  gap: number,
): number {
  const testa = testaFirme(doc, firme, width);
  const top = y + testa;
  firme.forEach((voce, i) => {
    const [label, nome, firma] = voce;
    const x = x0 + i * (width + gap);
    const sotto = nomeSotto(doc, voce, width) > 0;
    const prefix = `${label}: `;
    doc.font('Sans').fontSize(8).fillColor(MUTED);
    const prefixW = doc.widthOfString(prefix);
    doc.text(prefix, x, y, { lineBreak: false });
    doc.font('Sans-Bold').fillColor(INK);
    if (sotto) doc.text(nome ?? '—', x, y + 10, { width });
    else doc.text(nome ?? '—', x + prefixW, y, { lineBreak: false });
    doc.save().lineWidth(0.6).strokeColor(INK).rect(x, top, width, FIRMA_ALTA).stroke().restore();
    if (!firma) return;
    const scale = Math.min(width / FIRMA_W, FIRMA_ALTA / FIRMA_H);
    doc
      .save()
      .translate(x + (width - FIRMA_W * scale) / 2, top)
      .scale(scale)
      .path(pathFirma(firma))
      .lineWidth(4)
      .lineCap('round')
      .lineJoin('round')
      .strokeColor(INK)
      .stroke()
      .restore();
  });
  return top + FIRMA_ALTA;
}
