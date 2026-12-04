import { existsSync } from 'node:fs';
import { join } from 'node:path';
import PDFDocument from 'pdfkit';
import type { AbsenceKind } from '../../domain/worktime/absence.js';
import type { Snapshot } from '../data.js';
import type { Correction, OtherWeek } from '../driver-month.js';

/**
 * Месечният лист на шофьора (SPEC инв. 91): дните, перата, сигналите, версията и SHA-256 на снимката, и
 * състоянието — потвърден или оспорен. Копието за шофьора по чл. 8, ал. 2 D.Lgs. 234/2007. DejaVu Sans —
 * никога Helvetica/Times.
 */

const FONT_DIR = process.env.PDF_FONT_DIR ?? '/usr/share/fonts/truetype/dejavu';
const REGULAR = join(FONT_DIR, 'DejaVuSans.ttf');
const BOLD = join(FONT_DIR, 'DejaVuSans-Bold.ttf');

interface MonthSheet {
  companyName: string;
  snapshot: Snapshot;
  sha256: string;
  status: 'CLOSED' | 'CONFIRMED' | 'DISPUTED' | 'OPEN';
  confirmedAt: Date | null;
  otherEmployer: boolean | null;
  disputedAt: Date | null;
  disputeNote: string | null;
  /** Часовете при друг работодател, обявени от шофьора по седмици (D.Lgs. 234/2007, чл. 4, ал. 4). */
  otherWeeks: OtherWeek[];
  /** Поправките на офиса с причината — шофьорът ги вижда, преди да потвърди. */
  corrections: Correction[];
  /** Видът на отсъствието по ден (SPEC инв. 92); null — който чете, не вижда вида: само „Assenza“. */
  absenceKinds: Map<string, AbsenceKind> | null;
  generatedAt: Date;
}

const M = 28;
const PAGE_W = 841.89;
const W = PAGE_W - 2 * M;
const rome = new Intl.DateTimeFormat('it-IT', {
  timeZone: 'Europe/Rome',
  dateStyle: 'short',
  timeStyle: 'short',
});
const hm = (min: number): string =>
  min > 0 ? `${Math.floor(min / 60)}:${String(min % 60).padStart(2, '0')}` : '';
const dayIt = (d: string): string => d.split('-').reverse().join('/');
const WEEKDAY = ['dom', 'lun', 'mar', 'mer', 'gio', 'ven', 'sab'];
const SOURCE: Record<string, string> = {
  TACHO: 'Tach.',
  APP: 'App',
  MIXED: 'Misto',
  OFFICE: 'Uff.',
};
const WARNING: Record<string, string> = {
  OPEN_SHIFT: 'turno aperto',
  PUNCH_TACHO_MISMATCH: 'app≠tach.',
  NEGATIVE_ADJUSTED: 'rettifica<0',
  NO_BREAK_6H: '>6h senza pausa',
  SHORT_BREAK: 'pausa breve',
  NIGHT_OVER_10H: 'notte >10h',
  WEEK_OVER_60: '>60h sett.',
  AVG_OVER_48: 'media >48h',
  OVERTIME_YEAR_165: '>165h straord.',
};

const KIND: Record<string, string> = {
  START: 'inizio turno',
  BREAK_START: 'inizio pausa',
  BREAK_END: 'fine pausa',
  END: 'fine turno',
};
const CORRECTION: Record<Correction['type'], string> = {
  PUNCH_ADDED: 'Timbratura inserita dall’ufficio',
  PUNCH_VOIDED: 'Timbratura annullata',
  ADJUSTMENT: 'Rettifica',
  ADJUSTMENT_VOIDED: 'Rettifica annullata',
};
const CATEGORY: Record<string, string> = { WORK: 'lavoro', AVAILABLE: 'disponibilità' };
const ABSENCE: Record<AbsenceKind, string> = {
  FERIE: 'Ferie',
  PERMESSO: 'Permesso',
  EX_FESTIVITA: 'Ex fest.',
  MALATTIA: 'Malattia',
  INFORTUNIO: 'Infortunio',
  CONGEDO: 'Congedo',
  ALTRO: 'Altro',
};
const signedHm = (min: number): string => `${min < 0 ? '−' : '+'}${hm(Math.abs(min)) || '0:00'}`;
const hhmm = new Intl.DateTimeFormat('it-IT', {
  timeZone: 'Europe/Rome',
  hour: '2-digit',
  minute: '2-digit',
});

function correctionLine(c: Correction): string {
  const what =
    c.punchKind && c.at
      ? `${KIND[c.punchKind] ?? c.punchKind} ${hhmm.format(c.at)}`
      : `${CATEGORY[c.category ?? ''] ?? ''} ${signedHm(c.minutes ?? 0)}`;
  return `${dayIt(c.date).slice(0, 5)} · ${CORRECTION[c.type]}: ${what.trim()} — ${c.reason}`;
}

const COLS: { head: string; w: number }[] = [
  { head: 'Giorno', w: 62 },
  { head: 'Fonte', w: 40 },
  { head: 'Guida', w: 44 },
  { head: 'Altro lav.', w: 50 },
  { head: 'Dispon.', w: 46 },
  { head: 'Pausa', w: 42 },
  { head: 'Lavoro', w: 46 },
  { head: 'Ordin.', w: 46 },
  { head: 'Straord.', w: 50 },
  { head: 'Nott.', w: 42 },
  { head: 'Fest.', w: 42 },
  { head: 'Dom.', w: 42 },
  { head: 'Assenza', w: 74 },
  { head: 'Segnalazioni (indicative)', w: 0 },
];

export async function monthSheetPdf(s: MonthSheet): Promise<Buffer> {
  if (!existsSync(REGULAR)) throw new Error('липсва шрифтът DejaVu Sans (PDF_FONT_DIR)');
  const snap = s.snapshot;
  const doc = new PDFDocument({
    size: 'A4',
    layout: 'landscape',
    margin: M,
    info: {
      Title: `Presenze ${snap.month} — ${snap.driver.lastName} ${snap.driver.firstName}`,
      Producer: 'Rotta',
    },
  });
  doc.registerFont('r', REGULAR);
  doc.registerFont('b', existsSync(BOLD) ? BOLD : REGULAR);
  const chunks: Buffer[] = [];
  doc.on('data', (c: Buffer) => chunks.push(c));
  const done = new Promise<Buffer>((resolve, reject) => {
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
  });

  doc
    .font('b')
    .fontSize(13)
    .text(`Foglio presenze ${snap.month.slice(5)}/${snap.month.slice(0, 4)}`, M, M);
  doc
    .font('r')
    .fontSize(9)
    .text(
      `${s.companyName} · ${snap.driver.lastName} ${snap.driver.firstName}` +
        (snap.driver.payrollCode ? ` · matricola ${snap.driver.payrollCode}` : '') +
        ` · versione ${snap.version} · chiuso il ${rome.format(new Date(snap.closedAt))}`,
    );
  doc.fontSize(7).fillColor('#444').text(`SHA-256 ${s.sha256}`).fillColor('black');
  doc.moveDown(0.5);

  const absenceCell = (date: string, min: number): string => {
    if (min <= 0) return '';
    const kind = s.absenceKinds?.get(date);
    return `${kind ? ABSENCE[kind] : 'Assenza'} ${hm(min)}`;
  };
  const last = COLS[COLS.length - 1];
  if (last) last.w = W - COLS.slice(0, -1).reduce((a, c) => a + c.w, 0);
  const row = (cells: string[], y: number, bold = false): void => {
    let x = M;
    doc.font(bold ? 'b' : 'r').fontSize(7.5);
    cells.forEach((c, i) => {
      const w = COLS[i]?.w ?? 40;
      doc.text(c, x + 2, y, { width: w - 4, height: 11, lineBreak: false, ellipsis: true });
      x += w;
    });
  };
  let y = doc.y;
  row(
    COLS.map((c) => c.head),
    y,
    true,
  );
  y += 12;
  doc
    .moveTo(M, y - 2)
    .lineTo(M + W, y - 2)
    .lineWidth(0.5)
    .stroke();
  for (const d of snap.result.days) {
    if (y > 560) {
      doc.addPage();
      y = M;
    }
    const wd = WEEKDAY[new Date(`${d.date}T12:00:00Z`).getUTCDay()] ?? '';
    row(
      [
        `${wd} ${dayIt(d.date).slice(0, 5)}${d.holiday ? ' F' : ''}`,
        d.source ? (SOURCE[d.source] ?? '') : '',
        hm(d.drivingMin),
        hm(d.otherWorkMin),
        hm(d.availableMin),
        hm(d.breakMin),
        hm(d.workMin),
        hm(d.ordinaryMin),
        hm(d.overtimeMin),
        hm(d.nightMin),
        hm(d.holidayMin),
        hm(d.sundayMin),
        absenceCell(d.date, d.absenceMin),
        d.warnings.map((w) => WARNING[w] ?? w).join(', '),
      ],
      y,
    );
    y += 11;
  }
  const t = snap.result.totals;
  doc
    .moveTo(M, y)
    .lineTo(M + W, y)
    .lineWidth(0.5)
    .stroke();
  y += 3;
  row(
    [
      'Totale',
      '',
      hm(t.drivingMin),
      hm(t.otherWorkMin),
      hm(t.availableMin),
      hm(t.breakMin),
      hm(t.workMin),
      hm(t.ordinaryMin),
      hm(t.overtimeMin),
      hm(t.nightMin),
      hm(t.holidayMin),
      hm(t.sundayMin),
      hm(t.absenceMin),
      snap.result.warnings.map((w) => WARNING[w] ?? w).join(', '),
    ],
    y,
    true,
  );
  y += 18;
  if (y > 540) {
    doc.addPage();
    y = M;
  }

  const state =
    s.status === 'CONFIRMED' && s.confirmedAt
      ? `Confermato dall’autista il ${rome.format(s.confirmedAt)} (app). ` +
        `Lavoro per altri datori nel mese: ${s.otherEmployer ? 'sì' : 'no'}.`
      : s.status === 'DISPUTED' && s.disputedAt
        ? `Contestato dall’autista il ${rome.format(s.disputedAt)}: ${s.disputeNote ?? ''}`
        : 'In attesa di conferma dell’autista.';
  doc.font('b').fontSize(9).text(state, M, y, { width: W });
  if (s.otherWeeks.length > 0) {
    const weeks = s.otherWeeks
      .map((w) => `sett. dal ${dayIt(w.monday).slice(0, 5)}: ${hm(w.minutes) || '0:00'}`)
      .join('; ');
    doc
      .font('r')
      .fontSize(8)
      .text(`Ore presso altri datori dichiarate dall’autista: ${weeks}.`, { width: W });
  }
  if (s.corrections.length > 0) {
    doc.moveDown(0.4).font('b').fontSize(8.5).text('Rettifiche dell’ufficio', { width: W });
    doc.font('r').fontSize(7.5);
    for (const c of s.corrections) doc.text(correctionLine(c), { width: W });
  }
  doc
    .moveDown(0.6)
    .font('r')
    .fontSize(7.5)
    .fillColor('#333')
    .text(
      'Orario di lavoro: guida e altre mansioni (D.Lgs. 234/2007, art. 3, lett. a); disponibilità a parte (lett. b). ' +
        'Le ore ordinarie riempiono l’orario settimanale da contratto nell’ordine dei giorni; il resto è straordinario. ' +
        'È una proposta: la qualificazione e il compenso li decide il consulente del lavoro. Le segnalazioni sono ' +
        'indicative e non producono effetti automatici. Rotta non è il Libro unico del lavoro.',
      { width: W },
    )
    .text(`Generato il ${rome.format(s.generatedAt)}.`, { width: W });
  doc.end();
  return done;
}
