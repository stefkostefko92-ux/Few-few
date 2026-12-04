import { csvCell } from '../../domain/margin.js';
import type { DayRow } from '../../domain/worktime/compute.js';

/**
 * CSV за консултанта по заплатите (SPEC инв. 91): дълъг формат „matricola;cognome;nome;data;codice;ore“. Кодовете,
 * разделителят и десетичната запетая са от настройките на фирмата; ред само за перо с минути.
 */

export const PAY_ITEMS = [
  'ORDINARY',
  'OVERTIME',
  'NIGHT',
  'HOLIDAY',
  'SUNDAY',
  'AVAILABLE',
] as const;
export type PayItem = (typeof PAY_ITEMS)[number];
export type PayCodes = Record<PayItem, string>;

export const ITEM_FIELD: Record<PayItem, keyof DayRow & `${string}Min`> = {
  ORDINARY: 'ordinaryMin',
  OVERTIME: 'overtimeMin',
  NIGHT: 'nightMin',
  HOLIDAY: 'holidayMin',
  SUNDAY: 'sundayMin',
  AVAILABLE: 'availableMin',
};

export interface PayrollExportDriver {
  payrollCode: string | null;
  lastName: string;
  firstName: string;
  days: DayRow[];
}

export interface PayrollExport {
  month: string;
  drivers: PayrollExportDriver[];
}

export interface CsvFormat {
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

export function payrollCsv(data: PayrollExport, f: CsvFormat): string {
  const sep = f.csvSeparator;
  const lines = [['matricola', 'cognome', 'nome', 'data', 'codice', 'ore'].join(sep)];
  for (const d of [...data.drivers].sort(byName)) {
    for (const day of [...d.days].sort((a, b) => a.date.localeCompare(b.date))) {
      for (const item of PAY_ITEMS) {
        const min = day[ITEM_FIELD[item]];
        if (min <= 0) continue;
        lines.push(
          [
            csvCell(d.payrollCode ?? ''),
            csvCell(d.lastName),
            csvCell(d.firstName),
            day.date,
            csvCell(f.codes[item]),
            hoursText(min, f.decimalComma),
          ].join(sep),
        );
      }
    }
  }
  return lines.join('\r\n');
}
