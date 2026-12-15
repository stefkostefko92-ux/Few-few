import { buildZip } from '../../export/zip.js';
import { datesBetween, lastDayOf } from '../../domain/worktime/time.js';
import { trasfertaItemOf, type PayCodes } from '../items.js';
import { byName, vociOf, type PayrollExport } from './csv.js';
import { AMOUNT_SOURCE, TRASFERTA_SIGNAL } from './pdf-trasferte.js';

/**
 * XLSX за консултанта (SPEC инв. 91): лист „Mese“ — шофьори × дни с работните часове; лист „Voci“ — същото като
 * CSV-то; лист „Trasferte“ (инв. 93) — командировъчните дни с предложението. Собствен минимален SpreadsheetML
 * (ECMA-376), вградени низове, без формули и без зависимост.
 */

export const esc = (s: string): string =>
  s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    // Невалидни в XML 1.0: контролните знаци, U+FFFE/U+FFFF и самотните surrogate половинки.
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '')
    .replace(/[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g, '');

const hours = (min: number): number => Math.round((min * 100) / 60) / 100;

type Cell = string | number | null;

function colName(i: number): string {
  let n = i + 1;
  let s = '';
  while (n > 0) {
    const r = (n - 1) % 26;
    s = String.fromCharCode(65 + r) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

function sheet(rows: Cell[][]): string {
  const body = rows
    .map((cells, r) => {
      const cs = cells
        .map((v, c) => {
          const ref = `${colName(c)}${r + 1}`;
          if (v === null) return '';
          if (typeof v === 'number') return `<c r="${ref}"><v>${v}</v></c>`;
          return `<c r="${ref}" t="inlineStr"${r === 0 ? ' s="1"' : ''}><is><t xml:space="preserve">${esc(v)}</t></is></c>`;
        })
        .join('');
      return `<row r="${r + 1}">${cs}</row>`;
    })
    .join('');
  return (
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
    '<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>' +
    `<sheetData>${body}</sheetData></worksheet>`
  );
}

const contentTypes = (third: boolean): string =>
  '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
  '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
  '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
  '<Default Extension="xml" ContentType="application/xml"/>' +
  '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
  '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' +
  '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>' +
  (third
    ? '<Override PartName="/xl/worksheets/sheet3.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>'
    : '') +
  '</Types>';

const ROOT_RELS =
  '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
  '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
  '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>' +
  '</Relationships>';

const workbook = (third: boolean): string =>
  '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
  '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" ' +
  'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
  '<sheets><sheet name="Mese" sheetId="1" r:id="rId1"/><sheet name="Voci" sheetId="2" r:id="rId2"/>' +
  (third ? '<sheet name="Trasferte" sheetId="3" r:id="rId4"/>' : '') +
  '</sheets></workbook>';

const SHEET_REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet';
const workbookRels = (third: boolean): string =>
  '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
  '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
  `<Relationship Id="rId1" Type="${SHEET_REL}" Target="worksheets/sheet1.xml"/>` +
  `<Relationship Id="rId2" Type="${SHEET_REL}" Target="worksheets/sheet2.xml"/>` +
  '<Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>' +
  (third ? `<Relationship Id="rId4" Type="${SHEET_REL}" Target="worksheets/sheet3.xml"/>` : '') +
  '</Relationships>';

const STYLES =
  '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
  '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
  '<fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts>' +
  '<fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills>' +
  '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>' +
  '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
  '<cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>' +
  '<xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/></cellXfs>' +
  '</styleSheet>';

export function payrollXlsx(data: PayrollExport, codes: PayCodes): Buffer {
  const drivers = [...data.drivers].sort(byName);
  const dates = datesBetween(`${data.month}-01`, lastDayOf(data.month));

  const grid: Cell[][] = [
    ['Matricola', 'Cognome', 'Nome', ...dates.map((d) => d.slice(8)), 'Totale'],
  ];
  for (const d of drivers) {
    const byDate = new Map(d.days.map((x) => [x.date, x.workMin]));
    const per = dates.map((x) => {
      const m = byDate.get(x) ?? 0;
      return m > 0 ? hours(m) : null;
    });
    const total = d.days.reduce((s, x) => s + x.workMin, 0);
    grid.push([d.payrollCode ?? '', d.lastName, d.firstName, ...per, hours(total)]);
  }

  const voci: Cell[][] = [['Matricola', 'Cognome', 'Nome', 'Data', 'Codice', 'Ore']];
  for (const d of drivers) {
    for (const v of vociOf(d, codes)) {
      voci.push([d.payrollCode ?? '', d.lastName, d.firstName, v.date, v.code, v.hundredths / 100]);
    }
  }

  const third = data.trasferte === true;
  const utf8 = (s: string): Buffer => Buffer.from(s, 'utf8');
  return buildZip([
    { name: '[Content_Types].xml', data: utf8(contentTypes(third)) },
    { name: '_rels/.rels', data: utf8(ROOT_RELS) },
    { name: 'xl/workbook.xml', data: utf8(workbook(third)) },
    { name: 'xl/_rels/workbook.xml.rels', data: utf8(workbookRels(third)) },
    { name: 'xl/styles.xml', data: utf8(STYLES) },
    { name: 'xl/worksheets/sheet1.xml', data: utf8(sheet(grid)) },
    { name: 'xl/worksheets/sheet2.xml', data: utf8(sheet(voci)) },
    ...(third
      ? [{ name: 'xl/worksheets/sheet3.xml', data: utf8(sheet(trasferteRows(drivers, codes))) }]
      : []),
  ]);
}

const yes = (b: boolean): string => (b ? 'Sì' : '');

/** Листът „Trasferte“ (SPEC инв. 93): ден по ред, с перото и бруто предложението — не е сметка на данъка. */
function trasferteRows(drivers: PayrollExport['drivers'], codes: PayCodes): Cell[][] {
  const rows: Cell[][] = [
    [
      'Matricola',
      'Cognome',
      'Nome',
      'Data',
      'Ore fuori sede',
      "Ore all'estero",
      'Paesi',
      'Pernottamento',
      'Fascia',
      'Codice',
      'Importo lordo proposto (EUR)',
      'Fonte',
      'Da verificare',
      'Regime',
      'Pasto fornito',
      'Alloggio fornito',
      'Pasto in sede',
      'Rettificato',
      'Segnalazioni',
    ],
  ];
  for (const d of drivers) {
    for (const t of [...(d.trasferte ?? [])].sort((a, b) => a.date.localeCompare(b.date))) {
      const item = trasfertaItemOf(t);
      rows.push([
        d.payrollCode ?? '',
        d.lastName,
        d.firstName,
        t.date,
        hours(t.awayMin),
        t.abroadMin === null ? null : hours(t.abroadMin),
        t.countries.join(' '),
        yes(t.overnight),
        t.band ? t.band.slice(1).replace('_', '–') : '',
        item ? codes[item] : '',
        t.amountCents === null ? null : t.amountCents / 100,
        t.amountSource ? AMOUNT_SOURCE[t.amountSource] : '',
        yes(t.verify),
        t.regime,
        yes(t.mealProvided),
        yes(t.lodgingProvided),
        yes(t.mealAtBase),
        yes(t.corrected),
        t.warnings.map((w) => TRASFERTA_SIGNAL[w]).join('; '),
      ]);
    }
  }
  return rows;
}
