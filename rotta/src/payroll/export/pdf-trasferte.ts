import type { TrasfertaDay } from '../../domain/worktime/trasferta.js';
import { dayIt, hm } from './pdf-labels.js';

/**
 * Командировките в месечния лист (SPEC инв. 93): ден по ред с часовете извън седалището, държавите, лентата и
 * предложението, после поправките на офиса с причината. Шофьорът ги вижда, преди да потвърди; данъкът и решението
 * са на консултанта.
 */

const BAND: Record<NonNullable<TrasfertaDay['band']>, string> = {
  B6_12: '6–12 h',
  B12_18: '12–18 h',
  B18_24: '18–24 h',
};
/** Сигналите на италиански — и за листа „Trasferte“ в XLSX. */
export const TRASFERTA_SIGNAL: Record<TrasfertaDay['warnings'][number], string> = {
  PLACE_UNKNOWN: 'luogo non determinabile',
  NO_SHIFT: 'senza orari del turno',
  MIXED_COUNTRIES: 'Italia ed estero nello stesso giorno',
  RETURN_MIDDAY: 'rientro in sede durante il giorno',
  MEAL_AT_BASE: 'pasto in sede',
  G1_AGREEMENT: 'parametro G1: accordo aziendale',
  INFO_NOT_ACKED: 'informativa non ancora confermata',
};
export const AMOUNT_SOURCE: Record<NonNullable<TrasfertaDay['amountSource']>, string> = {
  CCNL: 'CCNL art. 62',
  COMPANY: 'tariffa aziendale',
};
const euro = new Intl.NumberFormat('it-IT', { style: 'currency', currency: 'EUR' });

/** Поправката на офиса, която важи за деня — с причината (шофьорът я вижда в листа). */
export interface TrasfertaFix {
  date: string;
  excluded: boolean;
  reason: string;
}

export function trasfertaLine(t: TrasfertaDay): string {
  const amount =
    t.amountCents === null
      ? ''
      : `${euro.format(t.amountCents / 100)} lordi${t.amountSource ? ` (${AMOUNT_SOURCE[t.amountSource]})` : ''}`;
  const parts = [
    `${dayIt(t.date).slice(0, 5)}`,
    `${hm(t.awayMin) || '0:00'} fuori sede`,
    t.abroadMin ? `${hm(t.abroadMin)} all’estero` : '',
    t.countries.join(' '),
    t.band ? `fascia ${BAND[t.band]}` : 'sotto le 6 ore',
    amount,
    t.verify ? 'da verificare' : '',
    t.regime,
    t.overnight ? 'pernottamento' : '',
    t.mealProvided ? 'pasto fornito' : '',
    t.lodgingProvided ? 'alloggio fornito' : '',
    t.corrected ? 'rettificato' : '',
    t.warnings.map((w) => TRASFERTA_SIGNAL[w]).join(', '),
  ];
  return parts.filter(Boolean).join(' · ');
}

export const trasfertaFixLine = (f: TrasfertaFix): string =>
  `${dayIt(f.date).slice(0, 5)} · ${f.excluded ? 'giorno escluso' : 'giorno rettificato'}: ${f.reason}`;

export function trasferteSection(
  doc: PDFKit.PDFDocument,
  days: TrasfertaDay[],
  fixes: TrasfertaFix[],
  width: number,
): void {
  doc.moveDown(0.4).font('b').fontSize(8.5).text('Trasferte (proposta)', { width });
  doc.font('r').fontSize(7.5);
  for (const t of days) doc.text(trasfertaLine(t), { width });
  if (fixes.length > 0) {
    doc.moveDown(0.2).font('b').text('Rettifiche delle trasferte', { width }).font('r');
    for (const f of fixes) doc.text(trasfertaFixLine(f), { width });
  }
  doc
    .fillColor('#333')
    .text(
      'Ricavate da città, CAP, paese e ora di chiusura delle fermate chiuse e dagli orari del turno, solo dai giorni ' +
        'successivi all’attivazione, mai dalle posizioni GPS. Importi lordi proposti: CCNL Logistica, Trasporto merci ' +
        'e Spedizione, art. 62 c. 3 (dal 1.1.2025), o la tariffa dell’azienda se superiore (c. 10). Nessun importo nei ' +
        'giorni da verificare: Italia ed estero nello stesso giorno (c. 5), rientro o pasto in sede (c. 9), parametro ' +
        'G1 (art. 11 quinquies c. 7). Il calcolo, il trattamento fiscale e la decisione spettano al consulente del ' +
        'lavoro. Le trasferte non sono usate a fini disciplinari.',
      { width },
    )
    .fillColor('black');
}
