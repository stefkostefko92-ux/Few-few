import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { PayrollConfig } from '@prisma/client';
import { decryptAbsence, encryptAbsence, encryptFile } from '../src/auth/crypto.js';
import { computeWorktime } from '../src/domain/worktime/compute.js';
import {
  ABSENCE_KINDS,
  absenceProblem,
  fullDayMin,
  isWorkDay,
} from '../src/domain/worktime/absence.js';
import { CodesSchema, DEFAULT_CODES, codesOf, settingsOfRow } from '../src/payroll/config.js';
import { parseSnapshot } from '../src/payroll/snapshot.js';
import { payrollCsv, type PayrollExport } from '../src/payroll/export/csv.js';
import { payrollXlsx } from '../src/payroll/export/xlsx.js';
import { readZip } from './zip-read.js';
import { base, day, shift } from './worktime-fixture.js';

/** Отсъствията (SPEC инв. 92): денят, правилата на записа, шифроването на вида и износът с кода на вида. */

const KEY = Buffer.alloc(32, 7).toString('base64');
const full = (id: string, fromDate: string, toDate: string) => ({
  id,
  fromDate,
  toDate,
  minutes: null,
});

test('92: цял ден — само работните дни без празниците; минутите са седмичните / работните дни', () => {
  // 7–13.12.2026: понеделник–неделя, 8.12 е празник (Immacolata).
  const r = computeWorktime(
    base({ month: '2026-12', absences: [full('a1', '2026-12-07', '2026-12-13')] }),
  );
  const got = Object.fromEntries(
    ['07', '08', '09', '10', '11', '12', '13'].map((d) => [d, day(r, `2026-12-${d}`).absenceMin]),
  );
  assert.deepEqual(got, { '07': 468, '08': 0, '09': 468, '10': 468, '11': 468, '12': 0, '13': 0 });
  assert.deepEqual(
    r.absences.map((a) => [a.id, a.date, a.minutes]),
    [
      ['a1', '2026-12-07', 468],
      ['a1', '2026-12-09', 468],
      ['a1', '2026-12-10', 468],
      ['a1', '2026-12-11', 468],
    ],
  );
  assert.equal(r.totals.absenceMin, 4 * 468);
  // Сметката на часовете не се мени: без работа няма обикновени минути.
  assert.equal(day(r, '2026-12-07').ordinaryMin, 0);

  const six = computeWorktime(
    base({
      month: '2026-12',
      config: { ...base().config, workDaysPerWeek: 6 },
      absences: [full('a1', '2026-12-07', '2026-12-13')],
    }),
  );
  assert.equal(day(six, '2026-12-12').absenceMin, 390, 'съботата е работен ден при 6 дни');
  assert.equal(day(six, '2026-12-13').absenceMin, 0, 'неделята — никога');
});

test('92: част от деня — минутите на записа; работа в ден с цяло отсъствие е сигнал', () => {
  const r = computeWorktime(
    base({
      month: '2026-12',
      punches: [...shift('2026-12-15', '06:00', '10:00'), ...shift('2026-12-16', '06:00', '09:00')],
      absences: [
        { id: 'p1', fromDate: '2026-12-15', toDate: '2026-12-15', minutes: 120 },
        full('f1', '2026-12-16', '2026-12-16'),
      ],
    }),
  );
  const partial = day(r, '2026-12-15');
  assert.equal(partial.absenceMin, 120);
  assert.equal(partial.workMin, 240);
  assert.ok(!partial.warnings.includes('ABSENCE_WITH_WORK'));
  const both = day(r, '2026-12-16');
  assert.equal(both.absenceMin, 468);
  assert.equal(both.workMin, 180, 'работата остава — кое как се плаща, решава консултантът');
  assert.ok(both.warnings.includes('ABSENCE_WITH_WORK'));
});

test('92: седмицата от предния месец не влиза в сумите и в списъка на месеца', () => {
  // 1.12.2026 е вторник: понеделник 30.11 е в обхвата на сметката, но не е ден от месеца.
  const r = computeWorktime(
    base({ month: '2026-12', absences: [full('x', '2026-11-30', '2026-12-01')] }),
  );
  assert.deepEqual(
    r.absences.map((a) => a.date),
    ['2026-12-01'],
  );
  assert.equal(r.totals.absenceMin, 468);
  assert.ok(!r.days.some((d) => d.date === '2026-11-30'));
});

test('92: работните дни и минутите на цял ден', () => {
  assert.equal(fullDayMin(2340, 5), 468);
  assert.equal(fullDayMin(2340, 6), 390);
  assert.equal(fullDayMin(2000, 6), 333, 'закръглено');
  assert.equal(isWorkDay('2026-12-12', 5, null), false, 'събота при 5 дни');
  assert.equal(isWorkDay('2026-12-12', 6, null), true);
  assert.equal(isWorkDay('2026-12-25', 6, null), false, 'Коледа');
  assert.equal(isWorkDay('2026-12-14', 5, '12-14'), false, 'патронният празник');
});

test('92: правилата на записа — периодът, частта от деня, протоколът', () => {
  const ok = {
    kind: 'FERIE' as const,
    fromDate: '2026-12-07',
    toDate: '2026-12-11',
    minutes: null,
    protocol: null,
  };
  assert.equal(absenceProblem(ok), null);
  assert.equal(absenceProblem({ ...ok, toDate: '2026-12-06' }), 'INVALID_RANGE');
  assert.equal(absenceProblem({ ...ok, toDate: '2027-12-08' }), 'INVALID_RANGE', 'над 366 дни');
  assert.equal(absenceProblem({ ...ok, fromDate: '2026-02-30' }), 'INVALID_RANGE');
  assert.equal(absenceProblem({ ...ok, minutes: 120 }), 'MINUTES_NOT_ALLOWED', 'няколко дни');
  assert.equal(
    absenceProblem({ ...ok, kind: 'PERMESSO', toDate: ok.fromDate, minutes: 120 }),
    null,
  );
  assert.equal(
    absenceProblem({ ...ok, kind: 'MALATTIA', toDate: ok.fromDate, minutes: 120 }),
    'MINUTES_NOT_ALLOWED',
    'болничният е цял ден',
  );
  assert.equal(
    absenceProblem({ ...ok, kind: 'PERMESSO', toDate: ok.fromDate, minutes: 10 }),
    'MINUTES_NOT_ALLOWED',
  );
  assert.equal(absenceProblem({ ...ok, protocol: 'ABC123' }), 'PROTOCOL_NOT_ALLOWED');
  assert.equal(absenceProblem({ ...ok, kind: 'MALATTIA', protocol: 'ABC123' }), null);
  assert.equal(absenceProblem({ ...ok, kind: 'INFORTUNIO', protocol: 'a b' }), 'INVALID_PROTOCOL');
  assert.deepEqual(
    [...ABSENCE_KINDS],
    ['FERIE', 'PERMESSO', 'EX_FESTIVITA', 'MALATTIA', 'INFORTUNIO', 'CONGEDO', 'ALTRO'],
  );
});

test('92: видът е шифрован с ключ по фирма, отделен от файловете; AAD = id на записа', () => {
  const company = randomUUID();
  const id = randomUUID();
  const box = encryptAbsence('MALATTIA', KEY, company, id);
  assert.ok(!box.includes('MALATTIA'));
  assert.notEqual(box, encryptAbsence('MALATTIA', KEY, company, id), 'случаен IV');
  assert.equal(decryptAbsence(box, KEY, company, id), 'MALATTIA');
  assert.throws(() => decryptAbsence(box, KEY, company, randomUUID()), 'чужд запис');
  assert.throws(() => decryptAbsence(box, KEY, randomUUID(), id), 'чужда фирма');
  // Ключът на файловете на същата фирма не отваря отсъствие.
  const asFile = encryptFile(Buffer.from('MALATTIA'), KEY, company, id).toString('base64');
  assert.throws(() => decryptAbsence(asFile, KEY, company, id));
});

const emptyDay = (date: string) => ({
  date,
  source: null,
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
});

test('92: CSV и XLSX — ред по ден на отсъствие с кода на вида', () => {
  const codes = { ...DEFAULT_CODES, FERIE: 'FER', MALATTIA: 'MAL' };
  const data: PayrollExport = {
    month: '2026-12',
    drivers: [
      {
        payrollCode: '0042',
        lastName: 'Rossi',
        firstName: 'Mario',
        days: [
          { ...emptyDay('2026-12-07'), absenceMin: 468 },
          { ...emptyDay('2026-12-09'), absenceMin: 120, workMin: 300, ordinaryMin: 300 },
        ],
        absences: [
          { date: '2026-12-07', minutes: 468, kind: 'MALATTIA' },
          { date: '2026-12-09', minutes: 120, kind: 'FERIE' },
        ],
      },
    ],
  };
  const csv = payrollCsv(data, { csvSeparator: ';', decimalComma: true, codes });
  assert.deepEqual(csv.split('\r\n').slice(1), [
    `"0042";"Rossi";"Mario";2026-12-07;"MAL";7,80`,
    `"0042";"Rossi";"Mario";2026-12-09;"ORDINARY";5,00`,
    `"0042";"Rossi";"Mario";2026-12-09;"FER";2,00`,
  ]);
  const voci = readZip(payrollXlsx(data, codes)).get('xl/worksheets/sheet2.xml')?.toString('utf8');
  assert.ok(voci?.includes('MAL') && voci.includes('FER'));
});

test('92: стара снимка без отсъствия се чете — нула минути и празен списък', () => {
  const day0 = { ...emptyDay('2026-11-02') } as Record<string, unknown>;
  delete day0.absenceMin;
  const totals = Object.fromEntries(
    [
      'drivingMin',
      'otherWorkMin',
      'availableMin',
      'breakMin',
      'workMin',
      'ordinaryMin',
      'overtimeMin',
      'nightMin',
      'holidayMin',
      'sundayMin',
    ].map((k) => [k, 0]),
  );
  const s = parseSnapshot(
    JSON.stringify({
      schema: 1,
      month: '2026-11',
      version: 1,
      closedAt: '2026-12-01T00:00:00.000Z',
      driver: { id: 'd', firstName: 'M', lastName: 'R', payrollCode: null },
      config: {},
      result: { month: '2026-11', days: [day0], weeks: [], totals, warnings: [] },
    }),
  );
  assert.equal(s.result.days[0]?.absenceMin, 0);
  assert.equal(s.result.totals.absenceMin, 0);
  assert.deepEqual(s.result.absences, []);
});

test('92: стари кодове без видовете — своите остават, видовете са по подразбиране', () => {
  const row = {
    companyId: randomUUID(),
    ccnl: 'LOGISTICA_TRASPORTO_MERCI',
    weeklyNormalMin: 2340,
    nightFromMin: 1320,
    nightToMin: 360,
    patronDay: null,
    useTacho: true,
    useApp: true,
    csvSeparator: ';',
    decimalComma: true,
    codes: {
      ORDINARY: 'O1',
      OVERTIME: 'S1',
      NIGHT: 'N1',
      HOLIDAY: 'F1',
      SUNDAY: 'D1',
      AVAILABLE: 'A1',
    },
    workDaysPerWeek: 5,
    enabledAt: new Date(),
    enabledById: null,
    contractVersion: '2026-12.5',
    absencesEnabledAt: null,
    absencesEnabledById: null,
    absencesContractVersion: null,
    trasferteEnabledAt: null,
    trasferteEnabledById: null,
    trasferteContractVersion: null,
    trasfertaRates: null,
    infoContact: null,
    infoDpo: null,
    infoConsultant: null,
    infoNoticeUrl: null,
    attendanceDisciplinary: false,
    attendanceDisciplinarySince: null,
    updatedAt: new Date(),
    updatedById: null,
  } satisfies PayrollConfig;
  const s = settingsOfRow(row);
  assert.equal(s.codes.ORDINARY, 'O1');
  assert.equal(s.codes.FERIE, 'FERIE');
  assert.equal(s.codes.MALATTIA, 'MALATTIA');
  assert.equal(s.absences, false);
  assert.equal(s.workDaysPerWeek, 5);
  assert.equal(settingsOfRow({ ...row, absencesEnabledAt: new Date() }).absences, true);
  assert.equal(
    settingsOfRow({ ...row, enabledAt: null, absencesEnabledAt: new Date() }).absences,
    false,
    'без Presenze няма и отсъствия',
  );
});

test('92: кодовете по подразбиране минават собствената схема; лош ключ не трие другите', () => {
  // Иначе записът на настройките с тях дава 400, а четенето ги губи всичките (EX_FESTIVITA е 12 знака).
  assert.equal(CodesSchema.safeParse(DEFAULT_CODES).success, true);
  const c = codesOf({ ...DEFAULT_CODES, FERIE: 'FER', EX_FESTIVITA: 'TOO-LONG-CODE' });
  assert.equal(c.FERIE, 'FER');
  assert.equal(c.EX_FESTIVITA, DEFAULT_CODES.EX_FESTIVITA);
});
