import { FIRMA_H, FIRMA_W, pathFirma, type Firma } from './firma.js';

/** Общите части на PDF-ите на документите (интервенция, бон, протокол, оферта): редът, кутийките, подписите. */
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

export function drawFirma(
  doc: PDFKit.PDFDocument,
  label: string,
  nome: string | null,
  firma: Firma | null,
  x: number,
  y: number,
  width: number,
): number {
  const height = 52;
  // „Firma del tecnico: Mario Rossi“ на един ред, под него полето с подписа. Връща долния му край.
  doc.font('Sans').fontSize(8).fillColor(MUTED);
  const prefix = `${label}: `;
  const prefixW = doc.widthOfString(prefix);
  doc.text(prefix, x, y, { lineBreak: false });
  doc.font('Sans-Bold').fillColor(INK);
  doc.text(unaRiga(doc, nome ?? '—', width - prefixW), x + prefixW, y, { lineBreak: false });
  const top = y + 12;
  doc.save().lineWidth(0.6).strokeColor(INK).rect(x, top, width, height).stroke().restore();
  if (!firma) return top + height;
  const scale = Math.min(width / FIRMA_W, height / FIRMA_H);
  const offsetX = x + (width - FIRMA_W * scale) / 2;
  doc
    .save()
    .translate(offsetX, top)
    .scale(scale)
    .path(pathFirma(firma))
    .lineWidth(4)
    .lineCap('round')
    .lineJoin('round')
    .strokeColor(INK)
    .stroke()
    .restore();
  return top + height;
}
