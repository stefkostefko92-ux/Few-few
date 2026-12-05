import type { TrasfertaDay } from '../../domain/worktime/trasferta.js';
import { dayIt, hm } from './pdf-labels.js';

/**
 * Командировките в месечния лист (SPEC инв. 93): ден по ред с часовете извън седалището, държавите, лентата и
 * предложението по CCNL. Шофьорът ги вижда, преди да потвърди; данъкът и решението са на консултанта.
 */

const BAND: Record<NonNullable<TrasfertaDay['band']>, string> = {
  B6_12: '6–12 h',
  B12_18: '12–18 h',
  B18_24: '18–24 h',
};
const SIGNAL: Record<TrasfertaDay['warnings'][number], string> = {
  PLACE_UNKNOWN: 'luogo non determinabile',
  NO_SHIFT: 'senza orari del turno',
  MIXED_COUNTRIES: 'Italia ed estero nello stesso giorno',
};
const euro = new Intl.NumberFormat('it-IT', { style: 'currency', currency: 'EUR' });

export function trasfertaLine(t: TrasfertaDay): string {
  const parts = [
    `${dayIt(t.date).slice(0, 5)}`,
    `${hm(t.awayMin) || '0:00'} fuori sede`,
    t.abroadMin ? `${hm(t.abroadMin)} all’estero` : '',
    t.countries.join(' '),
    t.band ? `fascia ${BAND[t.band]}` : 'sotto le 6 ore',
    t.amountCents === null ? '' : euro.format(t.amountCents / 100),
    t.regime,
    t.overnight ? 'pernottamento' : '',
    t.mealProvided ? 'pasto fornito' : '',
    t.lodgingProvided ? 'alloggio fornito' : '',
    t.mealAtBase ? 'pasto in sede' : '',
    t.corrected ? 'rettificato' : '',
    t.warnings.map((w) => SIGNAL[w]).join(', '),
  ];
  return parts.filter(Boolean).join(' · ');
}

export function trasferteSection(
  doc: PDFKit.PDFDocument,
  days: TrasfertaDay[],
  width: number,
): void {
  doc.moveDown(0.4).font('b').fontSize(8.5).text('Trasferte (proposta)', { width });
  doc.font('r').fontSize(7.5);
  for (const t of days) doc.text(trasfertaLine(t), { width });
  doc
    .fillColor('#333')
    .text(
      'Ricavate dai luoghi delle fermate chiuse e dagli orari del turno, mai dalle posizioni GPS. Importi: CCNL ' +
        'Logistica, art. 62 (dal 1.1.2025), o quelli dell’azienda se superiori; nessun importo nei giorni con Italia ' +
        'ed estero senza i minuti dell’ufficio. Il trattamento fiscale e la decisione spettano al consulente del lavoro.',
      { width },
    )
    .fillColor('black');
}
