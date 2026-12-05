import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CodesSchema, DEFAULT_CODES, RatesSchema, ratesOf } from '../src/payroll/config.js';
import { trasfertaItemOf } from '../src/payroll/items.js';
import { payrollCsv, type PayrollExport } from '../src/payroll/export/csv.js';
import { payrollXlsx } from '../src/payroll/export/xlsx.js';
import { trasfertaLine } from '../src/payroll/export/pdf-trasferte.js';
import { regimeOf, type TrasfertaDay } from '../src/domain/worktime/trasferta.js';
import { assertWellFormed } from './xsd.js';
import { readZip } from './zip-read.js';

/** Командировките в износа (SPEC инв. 93): перото по лента, ред в CSV, лист „Trasferte“, ред в PDF. */

const day = (date: string, over: Partial<TrasfertaDay> = {}): TrasfertaDay => ({
  date,
  awayMin: 720,
  abroadMin: 0,
  countries: ['IT'],
  overnight: false,
  continues: false,
  band: 'B6_12',
  amountCents: 2380,
  regime: regimeOf(date, false),
  mealProvided: false,
  lodgingProvided: false,
  mealAtBase: false,
  corrected: false,
  warnings: [],
  ...over,
});

const data = (trasferte?: TrasfertaDay[]): PayrollExport => ({
  month: '2026-11',
  drivers: [
    {
      payrollCode: '0042',
      lastName: 'Rossi',
      firstName: 'Mario',
      days: [],
      absences: [],
      ...(trasferte ? { trasferte } : {}),
    },
  ],
  ...(trasferte ? { trasferte: true } : {}),
});

test('93: перото — по лентата, изцяло в Италия или в чужбина; смесен ден и под 6 ч — без перо', () => {
  assert.equal(trasfertaItemOf(day('2026-11-02')), 'TRF_IT_1');
  assert.equal(trasfertaItemOf(day('2026-11-02', { band: 'B18_24', awayMin: 1440 })), 'TRF_IT_3');
  assert.equal(
    trasfertaItemOf(day('2026-11-02', { band: 'B12_18', awayMin: 900, abroadMin: 900 })),
    'TRF_EST_2',
  );
  assert.equal(trasfertaItemOf(day('2026-11-02', { abroadMin: null })), null, 'смесен');
  assert.equal(trasfertaItemOf(day('2026-11-02', { abroadMin: 300 })), null, 'част в чужбина');
  assert.equal(trasfertaItemOf(day('2026-11-02', { band: null, awayMin: 300 })), null);
});

test('93: кодовете и ставките — по подразбиране минават схемата; повредени ставки → само CCNL', () => {
  assert.equal(CodesSchema.safeParse(DEFAULT_CODES).success, true);
  assert.equal(DEFAULT_CODES.TRF_EST_3, 'TRF_EST_3');
  const rates = { it: [2500, 3600, 4500], abroad: [3300, 4600, 6300] };
  assert.equal(RatesSchema.safeParse(rates).success, true);
  assert.equal(RatesSchema.safeParse({ ...rates, it: [2500, 3600] }).success, false);
  assert.equal(RatesSchema.safeParse({ ...rates, it: [2500, 3600, 1.5] }).success, false);
  assert.equal(RatesSchema.safeParse({ ...rates, it: [-1, 3600, 4500] }).success, false);
  assert.deepEqual(ratesOf(rates), rates);
  assert.equal(ratesOf({ it: 'x' }), null);
  assert.equal(ratesOf(null), null);
});

test('93: CSV — ред с часовете извън седалището и кода на перото; смесеният ден — без ред', () => {
  const codes = { ...DEFAULT_CODES, TRF_IT_1: 'T1', TRF_EST_2: 'E2' };
  const csv = payrollCsv(
    data([
      day('2026-11-02'),
      day('2026-11-03', { awayMin: 900, abroadMin: 900, band: 'B12_18', countries: ['FR'] }),
      day('2026-11-04', { abroadMin: null, countries: ['FR', 'IT'], amountCents: null }),
    ]),
    { csvSeparator: ';', decimalComma: true, codes },
  );
  const lines = csv.split('\r\n');
  assert.deepEqual(lines.slice(1), [
    '"0042";"Rossi";"Mario";2026-11-02;"T1";12,00',
    '"0042";"Rossi";"Mario";2026-11-03;"E2";15,00',
  ]);
});

test('93: XLSX — листът „Trasferte“ само при включен модул, с перото и предложението', () => {
  const without = readZip(payrollXlsx(data(), DEFAULT_CODES));
  assert.equal(without.has('xl/worksheets/sheet3.xml'), false);
  assert.ok(!without.get('xl/workbook.xml')?.toString('utf8').includes('Trasferte'));
  const parts = readZip(payrollXlsx(data([day('2026-11-02')]), DEFAULT_CODES));
  for (const [name, p] of parts) {
    if (name.endsWith('.xml') || name.endsWith('.rels')) assertWellFormed(p.toString('utf8'), name);
  }
  assert.match(parts.get('xl/workbook.xml')?.toString('utf8') ?? '', /name="Trasferte"/);
  assert.match(parts.get('[Content_Types].xml')?.toString('utf8') ?? '', /sheet3\.xml/);
  const sheet = parts.get('xl/worksheets/sheet3.xml')?.toString('utf8') ?? '';
  assert.match(sheet, /TRF_IT_1/);
  assert.match(sheet, /<v>23\.8<\/v>/);
  assert.match(sheet, /art\. 51 c\. 5 TUIR/);
});

test('93: PDF — редът носи лентата, сумата и сигналите, без празни части', () => {
  const line = trasfertaLine(
    day('2026-11-02', { overnight: true, corrected: true, warnings: ['NO_SHIFT'] }),
  );
  assert.match(line, /^02\/11 · 12:00 fuori sede · IT · fascia 6–12 h · /);
  assert.match(line, /23,80/);
  assert.match(line, /pernottamento · rettificato · senza orari del turno$/);
  assert.ok(!line.includes(' ·  · '));
  assert.match(trasfertaLine(day('2026-11-03', { band: null, awayMin: 200 })), /sotto le 6 ore/);
});
