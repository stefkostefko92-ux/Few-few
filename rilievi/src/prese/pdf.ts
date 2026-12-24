import PDFDocument from 'pdfkit';
import type { ViewHelpers } from '../http/view.js';
import type { Translator } from '../i18n.js';
import { firmaSalvata } from '../interventi/firma.js';
import {
  altezzaFirme,
  dotted,
  drawFirme,
  INK,
  MUTED,
  nomeAzienda,
  unaRiga,
} from '../interventi/pdf-parti.js';
import { fontsOf } from '../interventi/pdf.js';
import { improntaLeggibile } from '../interventi/sigillo.js';
import { OPZIONI_PDFA } from '../legale/pdfa.js';
import {
  ALTEZZA_GRUPPO,
  FONDO,
  FS,
  inizioTabella,
  M,
  Pagina,
  tabella,
  W,
  type Colonna,
} from './pdf-pagina.js';
import type { PresaFull } from './service.js';
import { foglioPresa, type GruppoFoglio, type SezioneFoglio } from './vista.js';

/**
 * PDF-ът на „Scheda presa impianto“ (собственикът, 20 декември 2026): A4, PDF/A-2b, DejaVu Sans вграден. Горе
 * логото на фирмата (без лого — името), вдясно заглавието, денят и матрикулата; после разделите в реда на
 * списъка — САМО попълненото (празният раздел не излиза), с целия си текст — нищо не се съкращава: двойките в две колони, бележките на цял ред,
 * редовете за контрол като таблица „Controllo — Esito — Note“, регистърът на аномалиите. Накрая декларацията на
 * техника, двата подписа с пръст и празните места за подпис на ръка (отговорният техник на фирмата и
 * референтът/портиерът — с ден), под тях — кога е потвърден и отпечатъкът. Долу на всяка страница —
 * предупреждението на листа „B“ и „Pagina n di N“.
 */

export interface PresaPdfOptions {
  t: Translator;
  fmt: ViewHelpers;
  fontDir: string;
  logo: Buffer | null;
}

function nuovoDoc(options: PresaPdfOptions, azienda: string): PDFKit.PDFDocument {
  const fonts = fontsOf(options.fontDir);
  const doc = new PDFDocument({
    ...OPZIONI_PDFA,
    size: 'A4',
    margins: { top: M, left: M, right: M, bottom: 4 },
    bufferPages: true,
    info: {
      Title: options.t('prese.titolo'),
      Author: azienda,
      Creator: 'Rilievi Impianti — Carbon Stealth VCC',
    },
  });
  doc.registerFont('Sans', fonts.regular);
  doc.registerFont('Sans-Bold', fonts.bold);
  doc.font('Sans');
  return doc;
}

function testata(
  doc: PDFKit.PDFDocument,
  p: Pagina,
  row: PresaFull,
  options: PresaPdfOptions,
): void {
  const { t, fmt } = options;
  if (options.logo) doc.image(options.logo, M, M, { fit: [170, 44] });
  else nomeAzienda(doc, row.azienda.name, M, M + 4, 220, 44);
  const destra = { width: 280, align: 'right' } as const;
  const xd = M + W - 280;
  doc.font('Sans-Bold').fontSize(14).fillColor(INK).text(t('prese.titolo'), xd, M, destra);
  const sotto = [
    fmt.day(row.data),
    row.matricola ? `${t('prese.campo.matricola')} ${row.matricola}` : '',
  ]
    .filter(Boolean)
    .join(' · ');
  doc
    .font('Sans')
    .fontSize(9)
    .fillColor(MUTED)
    .text(sotto, xd, doc.y + 2, destra);
  p.y = Math.max(M + 48, doc.y + 6);
  p.linea(p.y, INK, 1.4);
  p.y += 2;
}

/** Парче от групата: рисуването му и колко място иска началото му (заглавието над него не остава само). */
interface Blocco {
  inizio: number;
  disegna: () => void;
}

function blocchiDi(p: Pagina, g: GruppoFoglio, t: Translator): Blocco[] {
  const blocchi: Blocco[] = [];
  const brevi = g.voci.filter((v) => !v.lungo);
  if (brevi.length)
    blocchi.push({ inizio: p.altezzaCoppia(brevi.slice(0, 2)), disegna: () => p.coppie(brevi) });
  for (const v of g.voci.filter((x) => x.lungo))
    blocchi.push({ inizio: p.altezzaNota(v), disegna: () => p.nota(v) });
  const tavola = (colonne: readonly Colonna[], righe: string[][]) =>
    blocchi.push({
      inizio: inizioTabella(p, colonne, righe),
      disegna: () => tabella(p, colonne, righe),
    });
  if (g.controlli.length) {
    const presenza = g.scala === 'presenza';
    tavola(
      [
        { titolo: t(presenza ? 'prese.colonna.allegato' : 'prese.colonna.controllo'), w: W * 0.42 },
        {
          titolo: t(presenza ? 'prese.colonna.presente' : 'prese.colonna.esitoControllo'),
          w: W * 0.12,
          bold: true,
        },
        { titolo: t('prese.colonna.nota'), w: W * 0.46 },
      ],
      g.controlli.map((c) => [c.etichetta, c.esito ?? '', c.nota ?? '']),
    );
  }
  if (g.anomalie && g.anomalie.length) {
    const a = (k: string) => t(`prese.anomalia.${k}`);
    tavola(
      [
        { titolo: t('prese.colonna.n'), w: W * 0.05 },
        { titolo: a('zona'), w: W * 0.17 },
        { titolo: a('anomalia'), w: W * 0.33 },
        { titolo: a('priorita'), w: W * 0.1, bold: true },
        { titolo: a('azione'), w: W * 0.2 },
        { titolo: a('termine'), w: W * 0.15 },
      ],
      g.anomalie.map((r, i) => [
        String(i + 1),
        r.zona ?? '',
        r.anomalia,
        r.priorita ? t(`prese.priorita.${r.priorita}`) : '',
        r.azione ?? '',
        r.termine ?? '',
      ]),
    );
  }
  return blocchi;
}

function sezione(p: Pagina, s: SezioneFoglio, t: Translator): void {
  s.gruppi.forEach((g, i) => {
    const blocchi = blocchiDi(p, g, t);
    const inizio = blocchi[0]?.inizio ?? 0;
    if (i === 0) p.sezione(s.titolo, (g.titolo ? ALTEZZA_GRUPPO : 0) + inizio);
    if (g.titolo) p.gruppo(g.titolo, inizio);
    for (const b of blocchi) b.disegna();
  });
}

/** Подписите: двата с пръст и под тях двете места за подпис на ръка, с ден — всичко на една страница. */
function firme(doc: PDFKit.PDFDocument, p: Pagina, row: PresaFull, t: Translator): void {
  const colW = (W - 30) / 2;
  const digitali = [
    [t('prese.firma.tecnico'), row.firmaTecnicoNome, firmaSalvata(row.firmaTecnico)],
    [t('prese.firma.cliente'), row.firmaClienteNome, firmaSalvata(row.firmaCliente)],
  ] as const;
  p.spazio(132 + altezzaFirme(doc, digitali, colW));
  p.y = drawFirme(doc, digitali, M, p.y + 10, colW, 30) + 14;
  doc
    .font('Sans-Bold')
    .fontSize(FS - 0.5)
    .fillColor(MUTED)
    .text(t('prese.firmaMano.titolo'), M, p.y, { lineBreak: false });
  p.y += FS + 6;
  const mano = [t('prese.firmaMano.responsabile'), t('prese.firmaMano.referente')];
  mano.forEach((label, i) => {
    const x = M + i * (colW + 30);
    doc
      .font('Sans')
      .fontSize(8)
      .fillColor(MUTED)
      .text(unaRiga(doc, label, colW), x, p.y, { lineBreak: false });
    doc
      .save()
      .lineWidth(0.6)
      .strokeColor(INK)
      .rect(x, p.y + 12, colW, 44)
      .stroke()
      .restore();
    const yd = p.y + 70;
    const etichetta = `${t('prese.firmaMano.data')}:`;
    doc
      .font('Sans')
      .fontSize(8)
      .fillColor(MUTED)
      .text(etichetta, x, yd - 7, { lineBreak: false });
    dotted(doc, x + doc.widthOfString(etichetta) + 4, x + colW * 0.6, yd + 1);
  });
  p.y += 80;
}

function disegna(doc: PDFKit.PDFDocument, row: PresaFull, options: PresaPdfOptions): void {
  const { t, fmt } = options;
  const p = new Pagina(doc);
  testata(doc, p, row, options);
  for (const s of foglioPresa(row, t, fmt)) sezione(p, s, t);
  p.y += 6;
  p.paragrafo(t('prese.dichiarazione'), 7.5);
  firme(doc, p, row, t);
  if (row.confermatoAt) {
    const sotto = [
      t('prese.confermato', {
        at: fmt.dateTime(row.confermatoAt),
        name: row.confermatoBy?.name ?? '—',
      }),
      row.impronta ? t('prese.sigillo.pdf', { impronta: improntaLeggibile(row.impronta) }) : '',
    ].filter(Boolean);
    doc.font('Sans').fontSize(6.5).fillColor(MUTED);
    // Отпечатъкът се пренася, не се реже: цялото изречение и всичките 64 знака трябва да се четат.
    for (const riga of sotto) {
      const h = doc.heightOfString(riga, { width: W, align: 'center' });
      p.spazio(h + 2);
      doc.text(riga, M, p.y, { width: W, align: 'center' });
      p.y += h + 2;
    }
  }
  // Долу на всяка страница: предупреждението на листа и номерът на страницата.
  const range = doc.bufferedPageRange();
  const yPiede = FONDO + 8;
  for (let i = range.start; i < range.start + range.count; i += 1) {
    doc.switchToPage(i);
    doc.font('Sans').fontSize(6.5).fillColor(MUTED);
    const pagina = t('prese.pagina', { n: i + 1, tot: range.count });
    const wPagina = doc.widthOfString(pagina) + 8;
    doc.text(unaRiga(doc, t('prese.avvertenza'), W - wPagina), M, yPiede, { lineBreak: false });
    doc.text(pagina, M, yPiede, { width: W, align: 'right', lineBreak: false });
  }
}

export function renderPresaPdf(row: PresaFull, options: PresaPdfOptions): Promise<Buffer> {
  const doc = nuovoDoc(options, row.azienda.name);
  disegna(doc, row, options);
  const chunks: Buffer[] = [];
  const done = new Promise<Buffer>((resolve, reject) => {
    doc.on('data', (chunk: Buffer) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
  });
  doc.end();
  return done;
}
