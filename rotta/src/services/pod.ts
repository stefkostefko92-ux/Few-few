import { existsSync } from 'node:fs';
import { join } from 'node:path';
import PDFDocument from 'pdfkit';
import sharp from 'sharp';
import type { PrismaClient } from '@prisma/client';
import type { AppConfig } from '../config.js';
import { loadImage } from './attachments.js';
import { POD_TEXT, type PodLang } from './pod-text.js';

/**
 * Доказателство за доставка (POD) в PDF: спирка, резултат, подпис и снимки. Шрифтът е DejaVu Sans —
 * кирилица и латиница с диакритика (никога Helvetica/Times). Езикът — it по подразбиране; порталът подава своя
 * (SPEC инв. 73).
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
  lang: PodLang = 'it',
): Promise<Buffer | null> {
  const t = POD_TEXT[lang];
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
    info: { Title: t.docTitle, Producer: 'Rotta' },
  });
  doc.registerFont('regular', REGULAR);
  doc.registerFont('bold', existsSync(BOLD) ? BOLD : REGULAR);
  const chunks: Buffer[] = [];
  doc.on('data', (c: Buffer) => chunks.push(c));
  const done = new Promise<void>((resolve) => doc.on('end', () => resolve()));

  doc.font('bold').fontSize(18).text(t.title);
  doc.font('regular').fontSize(10).fillColor('#555').text(stop.trip.company.name);
  doc.moveDown();
  const row = (label: string, value: string): void => {
    doc.font('bold').fontSize(10).fillColor('#000').text(`${label}: `, { continued: true });
    doc.font('regular').text(value);
  };
  const status = t.status[stop.status as keyof typeof t.status] ?? stop.status;
  row(t.tripDate, stop.trip.date.toISOString().slice(0, 10));
  row(t.stop, `${stop.seq} · ${stop.kind === 'DELIVERY' ? t.delivery : t.pickup}`);
  row(t.recipient, stop.name);
  row(
    t.address,
    [stop.address, stop.postalCode, stop.city, stop.province].filter(Boolean).join(', '),
  );
  row(t.outcome, `${status}${stop.outcomeCode ? ` · ${stop.outcomeCode}` : ''}`);
  row(t.completed, when(stop.completedAt));
  row(t.codExpected, euro(stop.expectedCents));
  row(t.codCollected, euro(stop.collectedCents));
  if (stop.outcomeNote) row(t.notes, stop.outcomeNote);
  if (stop.parcels.length) {
    row(t.parcels, stop.parcels.map((p) => `${p.barcode}${p.scannedAt ? ' ✓' : ''}`).join(', '));
  }
  for (const img of images) {
    doc.addPage();
    doc
      .font('bold')
      .fontSize(12)
      .text(img.kind === 'SIGNATURE' ? t.signature : img.kind === 'SCAN' ? t.scan : t.photo);
    if (img.jpeg) {
      doc.image(img.jpeg, { fit: [500, 640], align: 'center' });
    } else {
      doc.font('regular').fontSize(10).fillColor('#b00').text(t.unverifiable);
      doc.fillColor('#000');
    }
  }
  doc.end();
  await done;
  return Buffer.concat(chunks);
}
