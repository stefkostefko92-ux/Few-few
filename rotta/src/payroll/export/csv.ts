import { csvCell } from '../../domain/margin.js';
import type { AbsenceKind } from '../../domain/worktime/absence.js';
import type { DayRow } from '../../domain/worktime/compute.js';
import { ITEM_FIELD, PAY_ITEMS, type PayCodes } from '../items.js';

/**
 * CSV за консултанта по заплатите (SPEC инв. 91–92): дълъг формат „matricola;cognome;nome;data;codice;ore“.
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
}

export interface PayrollExport {
  month: string;
  drivers: PayrollExportDriver[];
}

interface CsvFormat {
  csvSeparator: ';' | ',';
  decimalComma: boolean;
  codes: PayCodes;
}

/** Минути → часове с две десетични (цели стотни, без float грешки в текста). */
export function hoursText(minutes: number, decimalComma: boolean): string {
  const hundredths = Math.round((minutes * 100) / 60);
  const s = `${Math.floor(hundredths / 100)}${decimalComma ? ',' : '.'}${String(hundredths % 100).padStart(2, '0')}`;
  return s;
}

export const byName = (a: PayrollExportDriver, b: PayrollExportDriver): number =>
  a.lastName.localeCompare(b.lastName, 'it') || a.firstName.localeCompare(b.firstName, 'it');

interface Voce {
  date: string;
  code: string;
  minutes: number;
}

/** Перата на шофьора по дни (общи за CSV и XLSX): часовете, после отсъствието на деня с кода на вида му. */
export function vociOf(d: PayrollExportDriver, codes: PayCodes): Voce[] {
  const out: Voce[] = [];
  for (const day of [...d.days].sort((a, b) => a.date.localeCompare(b.date))) {
    for (const item of PAY_ITEMS) {
      const minutes = day[ITEM_FIELD[item]];
      if (minutes > 0) out.push({ date: day.date, code: codes[item], minutes });
    }
    for (const a of d.absences) {
      if (a.date === day.date && a.minutes > 0) {
        out.push({ date: a.date, code: codes[a.kind], minutes: a.minutes });
      }
    }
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
          hoursText(v.minutes, f.decimalComma),
        ].join(sep),
      );
    }
  }
  return lines.join('\r\n');
}
