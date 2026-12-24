import { existsSync } from 'node:fs';
import { join } from 'node:path';
import PDFDocument from 'pdfkit';
import { CONTRACT_VERSION, type Block } from './document.js';

/**
 * Договорът в PDF (SPEC инв. 67): A4, DejaVu Sans (кирилица и италиански — никога Helvetica/Times), номер на
 * страница и версия в долния край, приложението на нова страница, редове за подпис.
 */
const FONT_DIR = process.env.PDF_FONT_DIR ?? '/usr/share/fonts/truetype/dejavu';
const REGULAR = join(FONT_DIR, 'DejaVuSans.ttf');
const BOLD = join(FONT_DIR, 'DejaVuSans-Bold.ttf');
const INK = '#16181d';
const MUTED = '#5b6270';

export async function contractPdf(
  blocks: Block[],
  title = 'Contratto Rotta',
  version = CONTRACT_VERSION,
): Promise<Buffer> {
  if (!existsSync(REGULAR)) throw new Error('липсва шрифтът DejaVu Sans (PDF_FONT_DIR)');
  const doc = new PDFDocument({
    size: 'A4',
    margins: { top: 56, bottom: 64, left: 60, right: 60 },
    bufferPages: true,
    info: { Title: title, Author: 'Carbon Stealth VCC', Producer: 'Rotta' },
  });
  doc.registerFont('regular', REGULAR);
  doc.registerFont('bold', existsSync(BOLD) ? BOLD : REGULAR);
  const chunks: Buffer[] = [];
  doc.on('data', (c: Buffer) => chunks.push(c));
  const done = new Promise<void>((resolve) => doc.on('end', () => resolve()));
  const width = doc.page.width - doc.page.margins.left - doc.page.margins.right;

  let first = true;
  for (const b of blocks) {
    if (b.k === 'title') {
      if (!first) doc.addPage();
      first = false;
      doc.font('bold').fontSize(17).fillColor(INK).text(b.text, { width });
      doc.moveDown(0.2);
      continue;
    }
    if (b.k === 'subtitle') {
      doc.font('regular').fontSize(10).fillColor(MUTED).text(b.text, { width });
      doc.moveDown(0.9);
      continue;
    }
    if (b.k === 'h2') {
      if (doc.y > doc.page.height - doc.page.margins.bottom - 90) doc.addPage();
      doc.moveDown(0.5);
      doc.font('bold').fontSize(11.5).fillColor(INK).text(b.text, { width });
      doc.moveDown(0.3);
      continue;
    }
    if (b.k === 'sign') {
      if (doc.y > doc.page.height - doc.page.margins.bottom - 80) doc.addPage();
      doc.moveDown(1.6);
      const y = doc.y;
      doc
        .moveTo(doc.page.margins.left, y)
        .lineTo(doc.page.margins.left + 260, y)
        .lineWidth(0.6)
        .strokeColor(MUTED)
        .stroke();
      doc.moveDown(0.25);
      for (const l of b.lines) doc.font('regular').fontSize(9).fillColor(MUTED).text(l, { width });
      doc.moveDown(0.8);
      continue;
    }
    const indent = b.k === 'li' ? 14 : 0;
    const x = doc.page.margins.left + indent;
    if (doc.y > doc.page.height - doc.page.margins.bottom - 24) doc.addPage();
    const y = doc.y;
    doc.fontSize(9.5).fillColor(INK);
    if (b.k === 'li') doc.font('regular').text('•', doc.page.margins.left, y, { lineBreak: false });
    const align = b.left ? 'left' : 'justify';
    if (b.lead) {
      doc.font('bold').text(`${b.lead} `, x, y, { width: width - indent, continued: true, align });
      doc.font('regular').text(b.text, { align });
    } else {
      doc.font('regular').text(b.text, x, y, { width: width - indent, align });
    }
    doc.x = doc.page.margins.left;
    doc.moveDown(b.k === 'li' ? 0.25 : 0.45);
  }

  const range = doc.bufferedPageRange();
  for (let i = 0; i < range.count; i += 1) {
    doc.switchToPage(range.start + i);
    // Под полето на страницата: без нулево поле pdfkit би отворил нова (празна) страница.
    const margin = doc.page.margins.bottom;
    doc.page.margins.bottom = 0;
    const bottom = doc.page.height - 40;
    doc
      .font('regular')
      .fontSize(8)
      .fillColor(MUTED)
      .text(
        `Rotta — Carbon Stealth VCC — versione ${version} — pagina ${i + 1} di ${range.count}`,
        doc.page.margins.left,
        bottom,
        { width, align: 'center', lineBreak: false },
      );
    doc.page.margins.bottom = margin;
  }
  doc.end();
  await done;
  return Buffer.concat(chunks);
}
