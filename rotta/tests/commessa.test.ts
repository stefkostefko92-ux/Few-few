import { test } from 'node:test';
import assert from 'node:assert/strict';
import { commessaCode, commessaState } from '../src/domain/commessa.js';
import { mapRows, parseCsvLines } from '../src/domain/csv-import.js';
import { importCommesse } from '../src/services/order-import.js';

/** Commesse (SPEC инв. 84): състоянието се смята, номерът, вносът. */

const open = { status: 'OPEN' as const, tripId: null };
const linked = { status: 'OPEN' as const, tripId: 't1' };

test('84: състоянието — от статуса, курса и спирките, без записано състояние', () => {
  assert.equal(commessaState(open, null, []), 'DA_PIANIFICARE');
  assert.equal(commessaState({ status: 'CANCELLED', tripId: null }, null, []), 'ANNULLATA');
  assert.equal(
    commessaState(linked, { status: 'PLANNED' }, [{ status: 'PENDING' }, { status: 'PENDING' }]),
    'PIANIFICATA',
  );
  assert.equal(
    commessaState(linked, { status: 'IN_PROGRESS' }, [{ status: 'PENDING' }]),
    'IN_CORSO',
  );
  assert.equal(
    commessaState(linked, { status: 'PLANNED' }, [{ status: 'DONE' }, { status: 'PENDING' }]),
    'IN_CORSO',
    'приключена спирка значи, че работата е започнала',
  );
  assert.equal(
    commessaState(linked, { status: 'IN_PROGRESS' }, [{ status: 'DONE' }, { status: 'FAILED' }]),
    'CHIUSA',
  );
  assert.equal(commessaState(linked, { status: 'COMPLETED' }, [{ status: 'DONE' }]), 'CHIUSA');
});

test('84: отказана commessa е ANNULLATA и ако все още сочи курс', () => {
  assert.equal(
    commessaState({ status: 'CANCELLED', tripId: 't1' }, { status: 'PLANNED' }, []),
    'ANNULLATA',
  );
});

test('84: commessa без курс е DA_PIANIFICARE, дори ако курсът е подаден', () => {
  assert.equal(
    commessaState(open, { status: 'IN_PROGRESS' }, [{ status: 'DONE' }]),
    'DA_PIANIFICARE',
  );
});

test('84: номерът — N/ГГГГ', () => {
  assert.equal(commessaCode(42, 2026), '42/2026');
  assert.equal(commessaCode(1, 2027), '1/2027');
});

const HEADER =
  'data;riferimento;cliente;ritiro_nome;ritiro_indirizzo;consegna_nome;consegna_indirizzo;consegna_citta;prezzo';

function parse(lines: string[]) {
  const csv = parseCsvLines([HEADER, ...lines].join('\n'));
  return mapRows(csv.rows, csv.lines);
}

test('84: вносът — клиентът е задължителен, редовете с еднаква дата и референция са една commessa', () => {
  const { trips, errors } = parse([
    '2026-12-04;ORD-1;Ceramiche;Ceramiche;Via Radici 5;Rossi;Via Roma 1;Modena;100,00',
    '2026-12-04;ORD-1;Ceramiche;;;Bianchi;Via Po 2;Reggio;50,50',
    '2026-12-05;ORD-2;;;;Verdi;Via Emilia 3;Parma;',
  ]);
  assert.deepEqual(errors, []);
  const out = importCommesse(trips, new Map([['ceramiche', 'c1']]));
  assert.deepEqual(out.errors, [{ line: 4, field: 'cliente', code: 'REQUIRED' }]);
  assert.equal(out.commesse.length, 2);
  const first = out.commesse[0]!;
  assert.equal(first.customerId, 'c1');
  assert.equal(first.loadDate, '2026-12-04');
  assert.equal(first.reference, 'ORD-1');
  assert.equal(first.priceCents, 15_050, 'цената е сборът, в цели центове');
  assert.deepEqual(
    first.stops.map((s) => s.kind),
    ['PICKUP', 'DELIVERY', 'DELIVERY'],
  );
});

test('84: вносът — непознат клиент е CUSTOMER_NOT_FOUND на реда си', () => {
  const { trips } = parse(['2026-12-04;ORD-9;Sconosciuto;;;Rossi;Via Roma 1;Modena;']);
  const out = importCommesse(trips, new Map());
  assert.deepEqual(out.errors, [{ line: 2, field: 'cliente', code: 'CUSTOMER_NOT_FOUND' }]);
});

test('84: вносът — спирка, която не минава схемата на курса, е грешка по поле', () => {
  const long = 'x'.repeat(301);
  const { trips } = parse([`2026-12-04;ORD-3;Ceramiche;;;Rossi;${long};Modena;`]);
  const out = importCommesse(trips, new Map([['ceramiche', 'c1']]));
  assert.deepEqual(out.errors, [{ line: 2, field: 'address', code: 'INVALID' }]);
});
