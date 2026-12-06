import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildZip } from '../src/export/zip.js';
import { hoursText, payrollCsv, type PayrollExport } from '../src/payroll/export/csv.js';
import { esc, payrollXlsx } from '../src/payroll/export/xlsx.js';
import { CodesSchema, DEFAULT_CODES } from '../src/payroll/config.js';
import type { DayRow } from '../src/domain/worktime/compute.js';
import { assertWellFormed } from './xsd.js';
import { readZip } from './zip-read.js';

/** Износът за консултанта по заплатите (SPEC инв. 91): CSV по перата и XLSX без зависимост. */

const row = (date: string, over: Partial<DayRow> = {}): DayRow => ({
  date,
  source: 'APP',
  drivingMin: 0,
  otherWorkMin: 0,
  availableMin: 0,
  breakMin: 0,
  adjustWorkMin: 0,
  adjustAvailableMin: 0,
  workMin: 0,
  ordinaryMin: 0,
  overtimeMin: 0,
  nightMin: 0,
  holidayMin: 0,
  sundayMin: 0,
  absenceMin: 0,
  holiday: false,
  warnings: [],
  ...over,
});

const CODES = {
  ...DEFAULT_CODES,
  ORDINARY: 'ORD',
  OVERTIME: 'STR',
  NIGHT: 'NOT',
  HOLIDAY: 'FES',
  SUNDAY: 'DOM',
  AVAILABLE: 'DISP',
};

const data: PayrollExport = {
  month: '2026-11',
  drivers: [
    {
      payrollCode: '0042',
      lastName: 'Rossi',
      firstName: 'Mario',
      days: [
        row('2026-11-02', {
          workMin: 510,
          ordinaryMin: 450,
          overtimeMin: 60,
          nightMin: 30,
          availableMin: 20,
        }),
        row('2026-11-03'),
      ],
      absences: [],
    },
    {
      payrollCode: null,
      lastName: '=HYPERLINK("x")',
      firstName: 'Ana & <Bo>',
      days: [
        row('2026-11-01', {
          workMin: 180,
          ordinaryMin: 180,
          sundayMin: 180,
          holidayMin: 180,
          holiday: true,
        }),
      ],
      absences: [],
    },
  ],
};

test('91: часове с две десетични — 450 мин = 7,50; 20 мин = 0,33', () => {
  assert.equal(hoursText(450, true), '7,50');
  assert.equal(hoursText(20, true), '0,33');
  assert.equal(hoursText(20, false), '0.33');
  assert.equal(hoursText(1, false), '0.02');
});

test('91: CSV — сборът на редовете по перо е точният сбор (закръгляне с натрупване)', () => {
  const days = Array.from({ length: 22 }, (_, i) =>
    row(`2026-11-${String(i + 1).padStart(2, '0')}`, {
      workMin: 20,
      ordinaryMin: 20,
      nightMin: 20,
    }),
  );
  const one: PayrollExport = {
    month: '2026-11',
    drivers: [{ payrollCode: '7', lastName: 'Bianchi', firstName: 'Luca', days, absences: [] }],
  };
  const csv = payrollCsv(one, { csvSeparator: ';', decimalComma: false, codes: CODES });
  const night = csv
    .split('\r\n')
    .slice(1)
    .map((l) => l.split(';'))
    .filter((c) => c[4] === '"NOT"');
  assert.equal(night.length, 22);
  const hundredths = night.reduce((s, c) => s + Math.round(Number(c[5]) * 100), 0);
  // 22 × 20 мин = 440 мин = 7,33 ч; поотделно закръглени редове биха дали 22 × 0,33 = 7,26.
  assert.equal(hundredths, 733);
  assert.ok(night.every((c) => c[5] === '0.33' || c[5] === '0.34'));
});

test('91: CSV — дълъг формат, кодовете от настройките, ред само за перо с минути', () => {
  const csv = payrollCsv(data, { csvSeparator: ';', decimalComma: true, codes: CODES });
  const lines = csv.split('\r\n');
  assert.equal(lines[0], 'matricola;cognome;nome;data;codice;ore');
  // Подредба по фамилия: „=HYPERLINK…“ е преди „Rossi“; формулата е обезвредена.
  assert.deepEqual(lines.slice(1), [
    `"";"'=HYPERLINK(""x"")";"Ana & <Bo>";2026-11-01;"ORD";3,00`,
    `"";"'=HYPERLINK(""x"")";"Ana & <Bo>";2026-11-01;"FES";3,00`,
    `"";"'=HYPERLINK(""x"")";"Ana & <Bo>";2026-11-01;"DOM";3,00`,
    `"0042";"Rossi";"Mario";2026-11-02;"ORD";7,50`,
    `"0042";"Rossi";"Mario";2026-11-02;"STR";1,00`,
    `"0042";"Rossi";"Mario";2026-11-02;"NOT";0,50`,
    `"0042";"Rossi";"Mario";2026-11-02;"DISP";0,33`,
  ]);
  const comma = payrollCsv(data, { csvSeparator: ',', decimalComma: false, codes: CODES });
  assert.ok(comma.includes(`"0042","Rossi","Mario",2026-11-02,"ORD",7.50`));
});

test('91: ZIP — CRC-32, размерите и централната директория са верни', () => {
  const files = [
    { name: 'a.txt', data: Buffer.from('ciao '.repeat(200)) },
    { name: 'dir/b.xml', data: Buffer.from('<x>è</x>') },
  ];
  const zip = buildZip(files);
  const back = readZip(zip);
  assert.deepEqual([...back.keys()], ['a.txt', 'dir/b.xml']);
  assert.equal(back.get('a.txt')?.toString(), 'ciao '.repeat(200));
  assert.equal(back.get('dir/b.xml')?.toString(), '<x>è</x>');
  assert.throws(() => buildZip([{ name: '../x', data: Buffer.alloc(1) }]));
});

test('91: XLSX — всички части, добре оформен XML, имената са екранирани', () => {
  const parts = readZip(payrollXlsx(data, CODES));
  for (const name of [
    '[Content_Types].xml',
    '_rels/.rels',
    'xl/workbook.xml',
    'xl/_rels/workbook.xml.rels',
    'xl/styles.xml',
    'xl/worksheets/sheet1.xml',
    'xl/worksheets/sheet2.xml',
  ]) {
    const p = parts.get(name);
    assert.ok(p, name);
    assertWellFormed(p.toString('utf8'), name);
  }
  const grid = parts.get('xl/worksheets/sheet1.xml')?.toString('utf8') ?? '';
  assert.ok(grid.includes('Ana &amp; &lt;Bo&gt;'));
  assert.ok(grid.includes('<v>8.5</v>'), 'работните часове на Rossi на 2.11');
  const voci = parts.get('xl/worksheets/sheet2.xml')?.toString('utf8') ?? '';
  assert.ok(voci.includes('DISP'));
  assert.ok(!voci.includes('<f>'), 'без формули');
});

test('91: XLSX — без U+FFFE/U+FFFF и самотни surrogate половинки; двойките остават', () => {
  assert.equal(esc('A￾B￿C'), 'ABC');
  assert.equal(esc('x\uD800y\uDC00z'), 'xyz');
  assert.equal(esc('Ros\u{1F69A}si'), 'Ros\u{1F69A}si');
  assert.equal(esc('a<b & "c"'), 'a&lt;b &amp; &quot;c&quot;');
});

test('91: кодът на перо не започва с „-“ (в CSV щеше да излезе като формула)', () => {
  const codes = { ORDINARY: 'ORD', OVERTIME: 'STR', NIGHT: 'NOT', HOLIDAY: 'FES', SUNDAY: 'DOM' };
  assert.equal(CodesSchema.safeParse({ ...codes, AVAILABLE: 'DISP-1' }).success, true);
  assert.equal(CodesSchema.safeParse({ ...codes, AVAILABLE: '-DISP' }).success, false);
  assert.equal(CodesSchema.safeParse({ ...codes, AVAILABLE: '_D' }).success, true);
});
