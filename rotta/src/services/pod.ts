import { existsSync } from 'node:fs';
import { join } from 'node:path';
import PDFDocument from 'pdfkit';
import sharp from 'sharp';
import type { PrismaClient } from '@prisma/client';
import type { AppConfig } from '../config.js';
import { loadImage } from './attachments.js';

/**
 * Доказателство за доставка (POD) в PDF: спирка, резултат, подпис и снимки. Шрифтът е DejaVu Sans —
 * кирилица и латиница с диакритика (никога Helvetica/Times).
 */

const FONT_DIR = process.env.PDF_FONT_DIR ?? '/usr/share/fonts/truetype/dejavu';
const REGULAR = join(FONT_DIR, 'DejaVuSans.ttf');
const BOLD = join(FONT_DIR, 'DejaVuSans-Bold.ttf');

const euro = (cents: number | null): string =>
  cents === null ? '—' : `€ ${(cents / 100).toFixed(2).replace('.', ',')}`;
const when = (d: Date | null): string =>
  d ? d.toISOString().replace('T', ' ').slice(0, 16) + ' UTC' : '—';

export async function renderPod(
  db: PrismaClient,
  config: AppConfig,
  companyId: string,
  stopId: string,
): Promise<Buffer | null> {
  const stop = await db.stop.findFirst({
    where: { id: stopId, companyId },
    include: {
      trip: { include: { company: { select: { name: true } } } },
      parcels: { orderBy: { barcode: 'asc' } },
      attachments: { orderBy: { createdAt: 'asc' } },
    },
  });
  if (!stop) return null;
  if (!existsSync(REGULAR)) throw new Error('липсва шрифтът DejaVu Sans (PDF_FONT_DIR)');

  // Файл, който не минава проверката на целостта, не сваля целия POD — отбелязва се изрично в него.
  // JPEG, не PNG: PDF-ът тръгва и по имейл (инв. 56) — снимка 900 px е ~100 KB вместо ~1 MB.
  const images: { kind: string; jpeg: Buffer | null }[] = [];
  for (const a of stop.attachments.filter((x) => x.kind !== 'LEGAL_BASIS').slice(0, 6)) {
    try {
      const webp = await loadImage(config, a);
      const jpeg = await sharp(webp)
        .resize({ width: 900, withoutEnlargement: true })
        .flatten({ background: '#ffffff' })
        .jpeg({ quality: 80 })
        .toBuffer();
      images.push({ kind: a.kind, jpeg });
    } catch {
      images.push({ kind: a.kind, jpeg: null });
    }
  }

  const doc = new PDFDocument({
    size: 'A4',
    margin: 48,
    info: { Title: 'Proof of delivery', Producer: 'Rotta' },
  });
  doc.registerFont('regular', REGULAR);
  doc.registerFont('bold', existsSync(BOLD) ? BOLD : REGULAR);
  const chunks: Buffer[] = [];
  doc.on('data', (c: Buffer) => chunks.push(c));
  const done = new Promise<void>((resolve) => doc.on('end', () => resolve()));

  doc.font('bold').fontSize(18).text('Prova di consegna · POD');
  doc.font('regular').fontSize(10).fillColor('#555').text(stop.trip.company.name);
  doc.moveDown();
  const row = (label: string, value: string): void => {
    doc.font('bold').fontSize(10).fillColor('#000').text(`${label}: `, { continued: true });
    doc.font('regular').text(value);
  };
  row('Data viaggio', stop.trip.date.toISOString().slice(0, 10));
  row('Tappa', `${stop.seq} · ${stop.kind === 'DELIVERY' ? 'Consegna' : 'Ritiro'}`);
  row('Destinatario', stop.name);
  row(
    'Indirizzo',
    [stop.address, stop.postalCode, stop.city, stop.province].filter(Boolean).join(', '),
  );
  row('Esito', `${stop.status}${stop.outcomeCode ? ` · ${stop.outcomeCode}` : ''}`);
  row('Completata', when(stop.completedAt));
  row('Contrassegno previsto', euro(stop.expectedCents));
  row('Contrassegno incassato', euro(stop.collectedCents));
  if (stop.outcomeNote) row('Note', stop.outcomeNote);
  if (stop.parcels.length) {
    row('Colli', stop.parcels.map((p) => `${p.barcode}${p.scannedAt ? ' ✓' : ''}`).join(', '));
  }
  for (const img of images) {
    doc.addPage();
    doc
      .font('bold')
      .fontSize(12)
      .text(img.kind === 'SIGNATURE' ? 'Firma' : img.kind === 'SCAN' ? 'Documento' : 'Foto');
    if (img.jpeg) {
      doc.image(img.jpeg, { fit: [500, 640], align: 'center' });
    } else {
      doc
        .font('regular')
        .fontSize(10)
        .fillColor('#b00')
        .text('Allegato non verificabile: integrità non confermata.');
      doc.fillColor('#000');
    }
  }
  doc.end();
  await done;
  return Buffer.concat(chunks);
}
