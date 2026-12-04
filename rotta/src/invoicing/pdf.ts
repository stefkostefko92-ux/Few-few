import { existsSync } from 'node:fs';
import { join } from 'node:path';
import PDFDocument from 'pdfkit';
import { amount, lineTotal, summarize, type Cedente, type Cessionario } from './fatturapa.js';
import { fuelNote, type FuelQuota } from './fuel-quota.js';

/**
 * Копието за удобство на издадената фактура (SPEC инв. 71). Документът за данъците е XML-ът, изпратен до SdI —
 * PDF-ът го казва. Шрифтът е DejaVu Sans — никога Helvetica/Times.
 */

const FONT_DIR = process.env.PDF_FONT_DIR ?? '/usr/share/fonts/truetype/dejavu';
const REGULAR = join(FONT_DIR, 'DejaVuSans.ttf');
const BOLD = join(FONT_DIR, 'DejaVuSans-Bold.ttf');

export interface CourtesyInput {
  number: string;
  date: string;
  dueDate: string | null;
  bollo: boolean;
  causale: string | null;
  cedente: Cedente;
  cessionario: Cessionario;
  lines: {
    description: string;
    quantity: number;
    unitPriceCents: number;
    vatRate: number;
    natura: string | null;
    legalRef: string | null;
    /** Делът на горивото — същият текст като в XML-а (SPEC инв. 90). */
    fuel?: FuelQuota | null;
  }[];
}

const eur = (cents: number): string => `€ ${amount(cents).replace('.', ',')}`;
const pct = (bp: number): string => `${(bp / 100).toLocaleString('it-IT')} %`;
const day = (iso: string): string => iso.split('-').reverse().join('/');
const addr = (p: Cedente | Cessionario): string =>
  [
    p.address,
    [p.postalCode, p.city, p.province ? `(${p.province})` : null].filter(Boolean).join(' '),
    p.country,
  ]
    .filter(Boolean)
    .join(', ');

export async function courtesyPdf(x: CourtesyInput): Promise<Buffer> {
  if (!existsSync(REGULAR)) throw new Error('липсва шрифтът DejaVu Sans (PDF_FONT_DIR)');
  const doc = new PDFDocument({
    size: 'A4',
    margin: 48,
    info: { Title: `Fattura ${x.number}`, Producer: 'Rotta' },
  });
  doc.registerFont('regular', REGULAR);
  doc.registerFont('bold', existsSync(BOLD) ? BOLD : REGULAR);
  const chunks: Buffer[] = [];
  doc.on('data', (b: Buffer) => chunks.push(b));
  const done = new Promise<void>((resolve) => doc.on('end', () => resolve()));
  const W = doc.page.width - 96;

  doc.font('bold').fontSize(18).fillColor('#000000').text(`Fattura n. ${x.number}`);
  doc
    .font('regular')
    .fontSize(10)
    .fillColor('#444444')
    .text(`Data ${day(x.date)}${x.dueDate ? ` · Scadenza ${day(x.dueDate)}` : ''}`);
  doc.moveDown();

  const top = doc.y;
  const party = (title: string, p: Cedente | Cessionario, x0: number) => {
    doc
      .font('bold')
      .fontSize(9)
      .fillColor('#444444')
      .text(title, x0, top, { width: W / 2 - 10 });
    doc
      .font('regular')
      .fontSize(10)
      .fillColor('#000000')
      .text(
        [
          p.name,
          addr(p),
          p.vatNumber ? `P. IVA ${p.vatNumber}` : null,
          p.taxCode ? `C.F. ${p.taxCode}` : null,
        ]
          .filter(Boolean)
          .join('\n'),
        x0,
        doc.y + 2,
        { width: W / 2 - 10 },
      );
    return doc.y;
  };
  const yA = party('Cedente / prestatore', x.cedente, 48);
  const yB = party('Cessionario / committente', x.cessionario, 48 + W / 2);
  doc.y = Math.max(yA, yB) + 18;

  const cols = [
    { label: 'Descrizione', w: 0.5, align: 'left' as const },
    { label: 'Q.tà', w: 0.08, align: 'right' as const },
    { label: 'Prezzo', w: 0.15, align: 'right' as const },
    { label: 'IVA', w: 0.1, align: 'right' as const },
    { label: 'Totale', w: 0.17, align: 'right' as const },
  ];
  const row = (cells: string[], bold = false) => {
    const y = doc.y;
    let x0 = 48;
    let h = 0;
    cells.forEach((c, i) => {
      const col = cols[i]!;
      doc
        .font(bold ? 'bold' : 'regular')
        .fontSize(9.5)
        .fillColor('#000000')
        .text(c, x0, y, { width: W * col.w - 6, align: col.align });
      h = Math.max(h, doc.y - y);
      x0 += W * col.w;
    });
    doc.y = y + h + 4;
    doc
      .moveTo(48, doc.y - 2)
      .lineTo(48 + W, doc.y - 2)
      .lineWidth(0.4)
      .strokeColor('#cccccc')
      .stroke();
  };
  row(
    cols.map((c) => c.label),
    true,
  );
  for (const l of x.lines) {
    row([
      l.fuel ? `${l.description}${fuelNote(l.fuel)}` : l.description,
      String(l.quantity),
      eur(l.unitPriceCents),
      l.vatRate ? pct(l.vatRate) : (l.natura ?? '—'),
      eur(lineTotal(l)),
    ]);
  }

  const s = summarize(x.lines);
  doc.moveDown(0.5);
  for (const g of s.groups) {
    doc
      .font('regular')
      .fontSize(9.5)
      .text(
        `${g.vatRate ? `IVA ${pct(g.vatRate)}` : `${g.natura} · ${g.legalRef ?? ''}`}: imponibile ${eur(g.taxableCents)}, imposta ${eur(g.vatCents)}`,
        48,
        doc.y,
        { width: W, align: 'right' },
      );
  }
  doc
    .font('bold')
    .fontSize(12)
    .text(`Totale documento ${eur(s.totalCents)}`, 48, doc.y + 6, {
      width: W,
      align: 'right',
    });
  if (x.bollo) {
    doc
      .font('regular')
      .fontSize(9)
      .text('Imposta di bollo assolta in modo virtuale: € 2,00', 48, doc.y + 4, {
        width: W,
        align: 'right',
      });
  }
  if (x.cedente.iban) {
    doc
      .font('regular')
      .fontSize(9.5)
      .text(`Pagamento con bonifico: IBAN ${x.cedente.iban}`, 48, doc.y + 12, {
        width: W,
      });
  }
  if (x.causale)
    doc
      .font('regular')
      .fontSize(9.5)
      .text(x.causale, 48, doc.y + 6, { width: W });
  doc
    .font('regular')
    .fontSize(8)
    .fillColor('#555555')
    .text(
      'Copia di cortesia. Il documento fiscalmente valido è la fattura elettronica in formato XML trasmessa ' +
        'al Sistema di Interscambio (SdI) e disponibile nella propria area riservata dell’Agenzia delle Entrate.',
      48,
      doc.y + 18,
      { width: W },
    );
  doc.end();
  await done;
  return Buffer.concat(chunks);
}
