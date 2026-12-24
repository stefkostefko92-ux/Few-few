import { existsSync } from 'node:fs';
import { join } from 'node:path';
import PDFDocument from 'pdfkit';
import type { PalletVoucher } from '@prisma/client';
import { palletTypeLabel, voucherStatusLine } from '../domain/pallets.js';

/**
 * Издаденият ваучер за палети на хартия (SPEC инв. 100): задължителните данни по чл. 17-ter, ал. 3 DL 21/2022,
 * номерът, датата, кой го е съставил в Rotta и място за подписа на задължения (или третото лице) при
 * предаването — ал. 3 иска ваучерът да е „debitamente sottoscritto“, а записът в Rotta не е подпис по
 * чл. 20, ал. 1-bis CAD (ревюто от 06.12.2026). Шрифтът е DejaVu Sans.
 */

const FONT_DIR = process.env.PDF_FONT_DIR ?? '/usr/share/fonts/truetype/dejavu';
const REGULAR = join(FONT_DIR, 'DejaVuSans.ttf');
const BOLD = join(FONT_DIR, 'DejaVuSans-Bold.ttf');
const M = 48;

const isoDay = (d: Date): string => d.toISOString().slice(0, 10).split('-').reverse().join('/');
const rome = new Intl.DateTimeFormat('it-IT', {
  timeZone: 'Europe/Rome',
  dateStyle: 'short',
  timeStyle: 'short',
});

export async function palletVoucherPdf(v: PalletVoucher, companyName: string): Promise<Buffer> {
  if (!existsSync(REGULAR)) throw new Error('липсва шрифтът DejaVu Sans (PDF_FONT_DIR)');
  const doc = new PDFDocument({
    size: 'A4',
    margin: M,
    info: { Title: `Buono pallet ${v.number ?? ''}`, Producer: 'Rotta' },
  });
  doc.registerFont('regular', REGULAR);
  doc.registerFont('bold', existsSync(BOLD) ? BOLD : REGULAR);
  const chunks: Buffer[] = [];
  doc.on('data', (c: Buffer) => chunks.push(c));
  const done = new Promise<Buffer>((resolve) =>
    doc.on('end', () => resolve(Buffer.concat(chunks))),
  );

  doc
    .font('bold')
    .fontSize(18)
    .text(`Buono pallet n. ${v.number ?? '—'}`);
  doc
    .font('regular')
    .fontSize(10)
    .fillColor('#444')
    .text('Art. 17-ter DL 21/2022, conv. L. 51/2022, come modificato dalla L. 182/2025');
  const stamp = voucherStatusLine(v);
  if (stamp) doc.moveDown(0.6).font('bold').fontSize(14).fillColor('#b00020').text(stamp);
  doc.moveDown(1.2).fillColor('#000');

  const row = (label: string, value: string | null) => {
    doc.font('bold').fontSize(9).fillColor('#444').text(label);
    doc
      .font('regular')
      .fontSize(12)
      .fillColor('#000')
      .text(value?.trim() || '—');
    doc.moveDown(0.6);
  };
  row('Data di emissione', isoDay(v.issuedOn));
  row('Numero progressivo', v.number);
  row(
    'Soggetto obbligato alla restituzione',
    [v.obligorName, v.obligorTaxId && `P.IVA / C.F. ${v.obligorTaxId}`, v.obligorEmail]
      .filter(Boolean)
      .join('\n'),
  );
  row(
    'Beneficiario',
    [v.beneficiaryName, v.beneficiaryTaxId && `P.IVA / C.F. ${v.beneficiaryTaxId}`]
      .filter(Boolean)
      .join('\n'),
  );
  row('Tipologia dei pallet', palletTypeLabel(v.palletType, v.palletTypeName));
  row('Quantità', String(v.quantity));
  row('Qualità', v.quality);
  row('Restituzione entro', `${isoDay(v.dueOn)} (sei mesi dall’emissione)`);

  doc.moveDown(1.5);
  doc
    .font('regular')
    .fontSize(10)
    .text(
      `Compilato con Rotta da ${v.createdByName} per ${companyName} il ${rome.format(v.createdAt)}.`,
    );
  doc.moveDown(2);
  doc
    .fontSize(10)
    .text(
      'Firma del soggetto obbligato alla restituzione o del terzo incaricato (art. 17-ter, c. 3):',
    );
  doc.moveDown(1.6).text('______________________________________');
  doc.end();
  return done;
}
