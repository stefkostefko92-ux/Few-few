import { dec, toPlain } from '../einvoice/decimal.js';
import type { Calculated } from '../einvoice/calculate.js';
import type { InvoiceInput } from '../einvoice/model.js';
import { bgAmount, UNITS, unitPrice, vatCell } from './pdf-format.js';
import { INK, RULE, tint, type Frame, type Metrics } from './pdf-layout.js';
import type { labeler, PdfLanguage } from './pdf-labels.js';
import type { ResolvedPdfStyle } from './pdf-style.js';

type Doc = PDFKit.PDFDocument;

/** Най-малкият шрифт в клетка с число — под него текстът се пренася, а редът става по-висок. */
const MIN_SIZE = 5.5;

/**
 * Размерът, с който числото се побира на един ред в клетката (одитът от 22.12.2026: „1 234 567,89“ се
 * пренасяше върху следващия ред на таблицата).
 */
export function fitSize(doc: Doc, text: string, font: string, size: number, width: number): number {
  let current = size;
  while (current > MIN_SIZE && doc.font(font).fontSize(current).widthOfString(text) > width) {
    current = Math.max(MIN_SIZE, current - 0.5);
  }
  return current;
}

/** Таблицата с редовете на документа; връща долния ѝ край. Главата се повтаря на всяка нова страница. */
export function drawLines(
  doc: Doc,
  frame: Frame,
  top: number,
  opts: {
    input: InvoiceInput;
    calc: Calculated;
    style: ResolvedPdfStyle;
    m: Metrics;
    lang: PdfLanguage;
    L: ReturnType<typeof labeler>;
    bottom: () => number;
  },
): number {
  const { left, right, width } = frame;
  const { input, calc, style, m, lang, L, bottom } = opts;
  let y = top;
  const cols = [
    { label: '№', w: 22, align: 'left' as const },
    { label: L('Стока или услуга', '\n'), w: 0, align: 'left' as const },
    { label: L('Мярка', '\n'), w: 44, align: 'left' as const },
    { label: L('Кол.', '\n'), w: 42, align: 'right' as const },
    { label: L('Ед. цена', '\n'), w: 58, align: 'right' as const },
    { label: L('Отст.', '\n'), w: 40, align: 'right' as const },
    { label: L('ДДС', '\n'), w: 36, align: 'right' as const },
    { label: L('Стойност', '\n'), w: 72, align: 'right' as const },
  ];
  cols[1]!.w = width - cols.reduce((acc, c) => acc + c.w, 0);
  // Двуезичната глава е на два реда (български отгоре, английски отдолу).
  const headH = (lang === 'bg' ? m.head : m.head * 2 + 2) + 10.5;
  const header = () => {
    doc.rect(left, y, width, headH).fillColor(tint(style.accent)).fill();
    let x = left;
    doc.font('bold').fontSize(m.head).fillColor(INK);
    for (const c of cols) {
      const lines = lang === 'bg' ? 1 : 2;
      const labelTop = y + (headH - m.head * lines - (lines - 1) * 2) / 2 - 0.5;
      doc.text(c.label, x + 4, labelTop, { width: c.w - 8, align: c.align, lineGap: 2 });
      x += c.w;
    }
    y += headH + 2;
  };
  header();
  for (const line of calc.lines) {
    const source = input.lines[line.index]!;
    const discount = line.allowanceCharges
      .filter((a) => !a.isCharge)
      .map((a) => (a.percent ? `${toPlain(a.percent)}%` : bgAmount(a.amount)))
      .join(' ');
    const name = source.description ? `${source.name}\n${source.description}` : source.name;
    const cells = [
      source.id,
      name,
      UNITS[source.unitCode] ? L(UNITS[source.unitCode]!, '/') : source.unitCode,
      toPlain(dec(source.quantity)).replace('.', ','),
      unitPrice(source.netPrice),
      discount,
      vatCell(line.category, line.rate),
      bgAmount(line.net),
    ].map((text, i) => {
      const font = i === 7 ? 'mono' : 'sans';
      const cellW = cols[i]!.w - 8;
      const size = i === 1 ? m.body : fitSize(doc, text, font, m.body, cellW);
      const height = doc.font(font).fontSize(size).heightOfString(text, { width: cellW });
      return { text, font, size, height };
    });
    const h = Math.max(10, ...cells.map((cell) => cell.height)) + m.rowPad;
    if (y + h > bottom()) {
      doc.addPage();
      y = doc.page.margins.top;
      header();
    }
    let x = left;
    cells.forEach((cell, i) => {
      const c = cols[i]!;
      doc
        .font(cell.font)
        .fontSize(cell.size)
        .fillColor(INK)
        .text(cell.text, x + 4, y + m.rowPad / 2, { width: c.w - 8, align: c.align });
      x += c.w;
    });
    y += h;
    doc.moveTo(left, y).lineTo(right, y).lineWidth(0.6).strokeColor(RULE).stroke();
  }
  return y;
}
