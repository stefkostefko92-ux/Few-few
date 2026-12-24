import { existsSync } from 'node:fs';
import { join } from 'node:path';
import PDFDocument from 'pdfkit';
import type { Consignment } from './consignment.js';

/**
 * Товарителницата на хартия (SPEC инв. 70): три оригинала (CMR чл. 5, ал. 1 — за изпращача, с товара, за
 * превозвача). Празно поле остава кутия за ръката. Шрифтът е DejaVu Sans — никога Helvetica/Times.
 */

const FONT_DIR = process.env.PDF_FONT_DIR ?? '/usr/share/fonts/truetype/dejavu';
const REGULAR = join(FONT_DIR, 'DejaVuSans.ttf');
const BOLD = join(FONT_DIR, 'DejaVuSans-Bold.ttf');

export interface SignatureImage {
  /** PNG; null — файлът не мина проверката на целостта. */
  png: Buffer | null;
  at: Date;
}

const M = 36;
const W = 595.28 - 2 * M;
const HALF = W / 2;

const COPIES_CMR = [
  '1 · Esemplare per il mittente / Copy for the sender',
  '2 · Esemplare che accompagna la merce / Copy accompanying the goods',
  '3 · Esemplare per il vettore / Copy for the carrier',
];
const COPIES_LV = [
  '1 · Esemplare per il mittente',
  '2 · Esemplare che accompagna la merce',
  '3 · Esemplare per il vettore',
];
const CMR_CLAUSE =
  'Il trasporto è soggetto, nonostante qualsiasi clausola contraria, alla Convenzione relativa al contratto di ' +
  'trasporto internazionale di merci su strada (CMR). · This carriage is subject, notwithstanding any clause ' +
  'to the contrary, to the Convention on the Contract for the International Carriage of Goods by Road (CMR).';

const euro = (cents: number): string => `€ ${(cents / 100).toFixed(2).replace('.', ',')}`;
const kg = (v: number): string => v.toLocaleString('it-IT', { maximumFractionDigits: 3 });
const rome = new Intl.DateTimeFormat('it-IT', {
  timeZone: 'Europe/Rome',
  dateStyle: 'short',
  timeStyle: 'short',
});
const isoDay = (d: string): string => d.split('-').reverse().join('/');
const lines = (...v: (string | null | undefined)[]): string => v.filter(Boolean).join('\n');

export async function consignmentPdf(
  c: Consignment,
  signatures: { sender: SignatureImage | null; consignee: SignatureImage | null },
  generatedAt: Date,
): Promise<Buffer> {
  if (!existsSync(REGULAR)) throw new Error('липсва шрифтът DejaVu Sans (PDF_FONT_DIR)');
  const cmr = c.form === 'CMR';
  const title = cmr ? 'Lettera di vettura internazionale · CMR' : 'Lettera di vettura';
  const doc = new PDFDocument({
    size: 'A4',
    margin: M,
    info: { Title: `${title} ${c.reference}`, Producer: 'Rotta' },
  });
  doc.registerFont('regular', REGULAR);
  doc.registerFont('bold', existsSync(BOLD) ? BOLD : REGULAR);
  const chunks: Buffer[] = [];
  doc.on('data', (b: Buffer) => chunks.push(b));
  const done = new Promise<void>((resolve) => doc.on('end', () => resolve()));

  /** Кутия с етикет; при CMR и препратка към чл. 6 (буквата). */
  const box = (
    x: number,
    y: number,
    w: number,
    h: number,
    label: string,
    value: string | null,
    ref?: string,
  ): void => {
    doc.lineWidth(0.6).strokeColor('#333333').rect(x, y, w, h).stroke();
    const text = cmr && ref ? `${label}  ${ref}` : label;
    // Етикетът може да е на два реда в тясна колона — стойността започва под него.
    doc.font('bold').fontSize(7).fillColor('#444444');
    const lh = doc.heightOfString(text, { width: w - 10 });
    doc.text(text, x + 5, y + 4, { width: w - 10 });
    if (value) {
      doc
        .font('regular')
        .fontSize(9.5)
        .fillColor('#000000')
        .text(value, x + 5, y + 7 + lh, { width: w - 10, height: h - 10 - lh, ellipsis: true });
    }
  };

  const signature = (x: number, y: number, w: number, h: number, s: SignatureImage | null) => {
    if (!s) return;
    if (s.png) {
      doc.image(s.png, x + 8, y + 26, { fit: [w - 16, h - 44], align: 'center', valign: 'center' });
    } else {
      doc
        .font('regular')
        .fontSize(8)
        .fillColor('#b00020')
        .text('Firma non verificabile: integrità non confermata.', x + 5, y + 30, {
          width: w - 10,
        });
    }
    doc
      .font('regular')
      .fontSize(7.5)
      .fillColor('#444444')
      .text(rome.format(s.at), x + 5, y + h - 12, { width: w - 10, lineBreak: false });
  };

  const copies = cmr ? COPIES_CMR : COPIES_LV;
  copies.forEach((copy, i) => {
    if (i > 0) doc.addPage();
    let y = M;
    doc
      .font('bold')
      .fontSize(14)
      .fillColor('#000000')
      .text(title, M, y, { width: W * 0.66 });
    doc
      .font('regular')
      .fontSize(8)
      .fillColor('#444444')
      .text(
        cmr ? 'Convenzione CMR, Ginevra 19 maggio 1956' : 'Art. 1684 del Codice civile',
        M,
        doc.y + 1,
        { width: W * 0.66 },
      );
    doc
      .font('bold')
      .fontSize(10)
      .fillColor('#000000')
      .text(`N. ${c.reference}`, M + W * 0.66, y, { width: W * 0.34, align: 'right' });
    doc
      .font('regular')
      .fontSize(8)
      .fillColor('#444444')
      .text(copy, M + W * 0.5, y + 16, { width: W * 0.5, align: 'right' });
    y += 44;

    box(M, y, HALF, 74, 'Mittente / Sender', lines(c.sender.name, c.sender.address), '6.1 b');
    box(
      M + HALF,
      y,
      HALF,
      74,
      'Vettore / Carrier',
      lines(
        c.carrier.name,
        c.carrier.address,
        [
          c.carrier.vatNumber && `P. IVA ${c.carrier.vatNumber}`,
          c.carrier.alboNumber && `Albo ${c.carrier.alboNumber}`,
        ]
          .filter(Boolean)
          .join(' · '),
      ),
      '6.1 c',
    );
    y += 74;
    box(
      M,
      y,
      HALF,
      74,
      'Destinatario / Consignee',
      lines(c.consignee.name, c.consignee.address),
      '6.1 e',
    );
    box(
      M + HALF,
      y,
      HALF,
      74,
      'Luogo previsto per la consegna / Place of delivery',
      lines(
        c.delivery.place,
        c.delivery.plannedAt && `Richiesta: ${rome.format(new Date(c.delivery.plannedAt))}`,
      ),
      '6.1 d',
    );
    y += 74;
    box(
      M,
      y,
      HALF,
      52,
      'Luogo e data di presa in carico / Taking over',
      lines(c.takingOver.place, isoDay(c.takingOver.date)),
      '6.1 d',
    );
    box(
      M + HALF,
      y,
      HALF,
      52,
      'Luogo e data di compilazione / Established in, on',
      lines(c.madeOut.place, isoDay(c.madeOut.date)),
      '6.1 a',
    );
    y += 52;

    // Стоката: марки, колети, опаковка, вид, бруто тегло (чл. 6, ал. 1, букви f, g, h).
    const cols = [
      { w: 0.22, label: 'Marche e numeri / Marks', value: c.goods.marks, ref: '6.1 g' },
      {
        w: 0.12,
        label: 'N. colli / Packages',
        value: c.goods.packages === null ? null : String(c.goods.packages),
        ref: '6.1 g',
      },
      {
        w: 0.16,
        label: 'Imballaggio / Packing',
        value: lines(c.goods.packaging, c.goods.pallets && `Pallet: ${c.goods.pallets}`),
        ref: '6.1 f',
      },
      { w: 0.34, label: 'Natura della merce / Goods', value: c.goods.description, ref: '6.1 f' },
      {
        w: 0.16,
        label: 'Peso lordo kg / Gross kg',
        value: c.goods.grossWeightKg === null ? null : kg(c.goods.grossWeightKg),
        ref: '6.1 h',
      },
    ];
    let x = M;
    for (const col of cols) {
      box(x, y, W * col.w, 120, col.label, col.value, col.ref);
      x += W * col.w;
    }
    y += 120;
    box(M, y, HALF, 40, 'Merci pericolose / Dangerous goods', c.goods.dangerousGoods, '6.1 f');
    box(
      M + HALF,
      y,
      HALF,
      40,
      'Rimborso / Cash on delivery',
      c.cashOnDelivery === null ? null : euro(c.cashOnDelivery),
      '6.2 c',
    );
    y += 40;
    box(M, y, HALF, 60, 'Istruzioni del mittente, dogana / Sender’s instructions', null, '6.1 j');
    box(M + HALF, y, HALF, 60, 'Spese di trasporto / Carriage charges', null, '6.1 i');
    y += 60;
    box(
      M,
      y,
      HALF,
      40,
      'Veicolo, rimorchio / Vehicle, trailer',
      [c.vehicle, c.trailer].filter(Boolean).join(' · ') || null,
    );
    box(M + HALF, y, HALF, 40, 'Riserve del vettore / Carrier’s reservations', null);
    y += 40;
    if (cmr) {
      doc
        .font('regular')
        .fontSize(7)
        .fillColor('#000000')
        .text(CMR_CLAUSE, M, y + 5, { width: W });
      y += 30;
    } else {
      y += 8;
    }

    const third = W / 3;
    box(M, y, third, 130, 'Firma e timbro del mittente / Sender', null);
    signature(M, y, third, 130, signatures.sender);
    box(M + third, y, third, 130, 'Firma e timbro del vettore / Carrier', null);
    box(
      M + 2 * third,
      y,
      third,
      130,
      'Merce ricevuta: firma del destinatario / Goods received',
      null,
    );
    signature(M + 2 * third, y, third, 130, signatures.consignee);
    y += 136;

    doc
      .font('regular')
      .fontSize(6.5)
      .fillColor('#666666')
      .text(
        `Generato con Rotta il ${rome.format(generatedAt)}. Documento cartaceo: non è una lettera di vettura ` +
          'elettronica (eCMR o LVe).',
        M,
        Math.min(y, 842 - M - 20),
        { width: W },
      );
  });

  doc.end();
  await done;
  return Buffer.concat(chunks);
}
