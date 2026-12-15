import { csvCell } from '../../domain/margin.js';
import type { AbsenceKind } from '../../domain/worktime/absence.js';
import type { DayRow } from '../../domain/worktime/compute.js';
import type { TrasfertaDay } from '../../domain/worktime/trasferta.js';
import { ITEM_FIELD, PAY_ITEMS, trasfertaItemOf, type PayCodes } from '../items.js';

/**
 * CSV за консултанта по заплатите (SPEC инв. 91–93): дълъг формат „matricola;cognome;nome;data;codice;ore“.
 * Кодовете, разделителят и десетичната запетая са от настройките на фирмата; ред само за перо с минути.
 */

/** Денят на отсъствие с вида (SPEC инв. 92): видът е разчетен от записа, не от снимката. */
export interface ExportAbsence {
  date: string;
  minutes: number;
  kind: AbsenceKind;
}

interface PayrollExportDriver {
  payrollCode: string | null;
  lastName: string;
  firstName: string;
  days: DayRow[];
  absences: ExportAbsence[];
  /** Командировъчните дни от снимката (SPEC инв. 93); без поле — модулът не е бил включен. */
  trasferte?: TrasfertaDay[];
}

export interface PayrollExport {
  month: string;
  drivers: PayrollExportDriver[];
  /** Поне една снимка носи командировките: XLSX-ът получава листа „Trasferte“. */
  trasferte?: boolean;
}

interface CsvFormat {
  csvSeparator: ';' | ',';
  decimalComma: boolean;
  codes: PayCodes;
}

const toHundredths = (minutes: number): number => Math.round((minutes * 100) / 60);

/** Стотни от часа → текст с две десетични (цели числа, без float грешки в текста). */
const hundredthsText = (h: number, decimalComma: boolean): string =>
  `${Math.floor(h / 100)}${decimalComma ? ',' : '.'}${String(h % 100).padStart(2, '0')}`;

/** Минути → часове с две десетични. */
export const hoursText = (minutes: number, decimalComma: boolean): string =>
  hundredthsText(toHundredths(minutes), decimalComma);

export const byName = (a: PayrollExportDriver, b: PayrollExportDriver): number =>
  a.lastName.localeCompare(b.lastName, 'it') || a.firstName.localeCompare(b.firstName, 'it');

interface Voce {
  date: string;
  code: string;
  minutes: number;
  /**
   * Часовете на реда в стотни, закръглени с натрупване по код: ред = закр.(сбор до него) − закр.(сбор преди него).
   * Консултантът сумира редовете — така сборът им е точно закръгленият сбор на минутите (22 × 20 мин = 7,33 ч, не 7,26).
   */
  hundredths: number;
}

/**
 * Перата на шофьора по дни (общи за CSV и XLSX): часовете, отсъствието на деня с кода на вида му и командировката
 * с часовете извън седалището.
 */
export function vociOf(d: PayrollExportDriver, codes: PayCodes): Voce[] {
  const out: Voce[] = [];
  const cum = new Map<string, number>();
  const push = (date: string, code: string, minutes: number): void => {
    const before = cum.get(code) ?? 0;
    cum.set(code, before + minutes);
    out.push({
      date,
      code,
      minutes,
      hundredths: toHundredths(before + minutes) - toHundredths(before),
    });
  };
  const dates = [
    ...new Set([...d.days.map((x) => x.date), ...(d.trasferte ?? []).map((x) => x.date)]),
  ];
  for (const date of dates.sort()) {
    const day = d.days.find((x) => x.date === date);
    for (const item of day ? PAY_ITEMS : []) {
      const minutes = day ? day[ITEM_FIELD[item]] : 0;
      if (minutes > 0) push(date, codes[item], minutes);
    }
    for (const a of d.absences) {
      if (a.date === date && a.minutes > 0) {
        push(date, codes[a.kind], a.minutes);
      }
    }
    const t = d.trasferte?.find((x) => x.date === date);
    const item = t ? trasfertaItemOf(t) : null;
    if (t && item) push(date, codes[item], t.awayMin);
  }
  return out;
}

export function payrollCsv(data: PayrollExport, f: CsvFormat): string {
  const sep = f.csvSeparator;
  const lines = [['matricola', 'cognome', 'nome', 'data', 'codice', 'ore'].join(sep)];
  for (const d of [...data.drivers].sort(byName)) {
    for (const v of vociOf(d, f.codes)) {
      lines.push(
        [
          csvCell(d.payrollCode ?? ''),
          csvCell(d.lastName),
          csvCell(d.firstName),
          v.date,
          csvCell(v.code),
          hundredthsText(v.hundredths, f.decimalComma),
        ].join(sep),
      );
    }
  }
  return lines.join('\r\n');
}
