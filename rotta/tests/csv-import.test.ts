import { test } from 'node:test';
import assert from 'node:assert/strict';
import { IMPORT_TEMPLATE, mapRows, parseCsv, parseCsvLines } from '../src/domain/csv-import.js';

/** Вносът на поръчки от CSV (SPEC инв. 74): парсер, заглавия, групиране, грешки по ред. */

test('74: парсерът — кавички, „;“ или „,“, CRLF, BOM, празни редове', () => {
  assert.deepEqual(parseCsv('﻿a;b;c\r\n1;"x;y";"he said ""hi"""\r\n\r\n2;;3\n'), [
    ['a', 'b', 'c'],
    ['1', 'x;y', 'he said "hi"'],
    ['2', '', '3'],
  ]);
  assert.deepEqual(parseCsv('a,b\n"multi\nline",2'), [
    ['a', 'b'],
    ['multi\nline', '2'],
  ]);
});

test('74: номерът на реда е редът във файла — празните редове и клетките на няколко реда се броят', () => {
  const r = parseCsvLines('a;b\r\n\r\n1;2\n"x\ny";3\n\n4;5');
  assert.deepEqual(r.rows, [
    ['a', 'b'],
    ['1', '2'],
    ['x\ny', '3'],
    ['4', '5'],
  ]);
  assert.deepEqual(r.lines, [1, 3, 4, 7]);
  const t = parseCsvLines(`${IMPORT_TEMPLATE}\n31/02/2026;;;;;;;;Rossi;Via Roma 1;Modena;;;;;;;;;`);
  const errors = mapRows(t.rows, t.lines).errors;
  assert.ok(errors.length > 0);
  assert.deepEqual([...new Set(errors.map((e) => e.line))], [3], 'празният ред 2 се брои');
});

test('74: шаблонът се чете сам; италиански и английски заглавия; групиране по дата + референция', () => {
  const csv = [
    IMPORT_TEMPLATE.trim(),
    '02/12/2026;BO-77;Ceramiche Sassuolo;Ceramiche Sassuolo;Via Radici 5;Sassuolo;41049;MO;Magazzino Rossi;Via Roma 1;Modena;41121;mo;IT;Piastrelle;12;8450,5;120,00;450,00;Citofono 3',
    '02/12/2026;BO-77;Ceramiche Sassuolo;;;;;;Bianchi Srl;Via Po 2;Reggio Emilia;42121;RE;IT;;;;;50,00;',
    '2026-12-03;;;;;;;;Entrepôt Lyon;Rue X 1;Lyon;69001;;FR;;;;;1.250,50;',
  ].join('\n');
  const r = mapRows(parseCsv(csv));
  assert.deepEqual(r.errors, []);
  assert.equal(r.trips.length, 2);
  const [a, b] = r.trips;
  assert.equal(a!.date, '2026-12-02');
  assert.equal(a!.reference, 'BO-77');
  assert.equal(a!.customerName, 'Ceramiche Sassuolo');
  assert.equal(a!.priceCents, 50_000, 'сборът на редовете');
  assert.deepEqual(
    a!.stops.map((s) => [s.kind, s.name, s.province ?? null]),
    [
      ['PICKUP', 'Ceramiche Sassuolo', 'MO'],
      ['DELIVERY', 'Magazzino Rossi', 'MO'],
      ['DELIVERY', 'Bianchi Srl', 'RE'],
    ],
  );
  const d = a!.stops[1]!;
  assert.equal(d.grossWeightGrams, 8_450_500);
  assert.equal(d.expectedCents, 12_000);
  assert.equal(d.packageCount, 12);
  assert.equal(d.notes, 'Citofono 3');
  assert.equal(b!.priceCents, 125_050);
  assert.equal(b!.stops[0]!.country, 'FR');

  const en = mapRows(
    parseCsv('date,delivery_name,delivery_address,price\n2026-12-04,Shop,Main St 1,10.5\n'),
  );
  assert.deepEqual(en.errors, []);
  assert.equal(en.trips[0]!.priceCents, 1_050);
});

test('74: грешките са по ред и поле; непозната колона; таван на редовете', () => {
  const r = mapRows(
    parseCsv(
      'data;consegna_nome;consegna_indirizzo;colli;prezzo;ritiro_nome\n' +
        '31/02/2026;A;Via 1;2;10;\n' +
        '2026-12-02;;Via 1;x;10,999;Solo nome\n',
    ),
  );
  assert.deepEqual(r.errors, [
    { line: 2, field: 'data', code: 'DATE' },
    { line: 3, field: 'consegna_nome', code: 'REQUIRED' },
    { line: 3, field: 'colli', code: 'NUMBER' },
    { line: 3, field: 'prezzo', code: 'AMOUNT' },
    { line: 3, field: 'ritiro_indirizzo', code: 'REQUIRED' },
  ]);
  assert.deepEqual(mapRows(parseCsv('data;boh\n2026-12-02;1')).errors[0], {
    line: 1,
    field: 'boh',
    code: 'UNKNOWN_COLUMN',
  });
  const many = [
    'data;consegna_nome;consegna_indirizzo',
    ...Array.from({ length: 501 }, () => '2026-12-02;A;B'),
  ];
  assert.deepEqual(mapRows(parseCsv(many.join('\n'))).errors, [
    { line: 0, field: '', code: 'TOO_MANY_ROWS' },
  ]);
});

test('74: шаблонът в уеба е същият като в парсера', async () => {
  const { readFile } = await import('node:fs/promises');
  const web = await readFile(new URL('../web/src/api/portal.ts', import.meta.url), 'utf8');
  const joined = [...web.matchAll(/'([^']*)'/g)]
    .map((m) => m[1])
    .filter((s) => s?.includes(';') || s === '\\n')
    .join('');
  assert.equal(joined.replace('\\n', '\n'), IMPORT_TEMPLATE);
});

test('74: ред с друг клиент в същата група е грешка; над 64 колони — отказ (ревю 02.12)', () => {
  const r = mapRows(
    parseCsv(
      'data;riferimento;cliente;consegna_nome;consegna_indirizzo;prezzo\n' +
        '2026-12-02;BO-1;Alfa;A;Via 1;100\n' +
        '2026-12-02;BO-1;Beta;B;Via 2;50\n',
    ),
  );
  assert.deepEqual(r.errors, [{ line: 3, field: 'cliente', code: 'CUSTOMER_MISMATCH' }]);
  assert.deepEqual(r.trips, []);
  const same = mapRows(
    parseCsv(
      'data;riferimento;cliente;consegna_nome;consegna_indirizzo\n' +
        '2026-12-02;BO-1;Alfa;A;Via 1\n' +
        '2026-12-02;BO-1;alfa;B;Via 2\n' +
        '2026-12-02;BO-1;;C;Via 3\n',
    ),
  );
  assert.deepEqual(same.errors, [], 'същият клиент (главни букви) или празно — един курс');
  assert.equal(same.trips[0]!.stops.length, 3);
  const wide = ['data;consegna_nome;consegna_indirizzo' + ';'.repeat(70), '2026-12-02;A;B'].join(
    '\n',
  );
  const started = Date.now();
  assert.deepEqual(mapRows(parseCsv(wide)).errors, [
    { line: 1, field: '', code: 'TOO_MANY_COLUMNS' },
  ]);
  const huge = [
    `data;consegna_nome;consegna_indirizzo${';'.repeat(1_000_000)}`,
    ...Array.from({ length: 500 }, () => '2026-12-02;A;B'),
  ].join('\n');
  mapRows(parseCsv(huge));
  assert.ok(Date.now() - started < 1500, `бавно: ${Date.now() - started} ms`);
});

test('86: metri_pianale и caratteristiche — накрая на шаблона, на доставката; грешна стойност → грешка на реда', () => {
  assert.ok(IMPORT_TEMPLATE.trim().endsWith(';metri_pianale;caratteristiche'));
  const head = 'data;consegna_nome;consegna_indirizzo;metri_pianale;caratteristiche';
  const ok = mapRows(parseCsv(`${head}\n2026-12-08;Rossi;Via Roma 1;6,5;"sponda,trespallet"`));
  assert.deepEqual(ok.errors, []);
  const stop = ok.trips[0]!.stops[0]!;
  assert.equal(stop.loadingDm, 65);
  assert.deepEqual(stop.needs, ['TAIL_LIFT', 'PALLET_JACK']);
  const none = mapRows(parseCsv(`${head}\n2026-12-08;Rossi;Via Roma 1;;`));
  assert.equal(none.trips[0]!.stops[0]!.loadingDm, undefined);
  assert.equal(none.trips[0]!.stops[0]!.needs, undefined);
  const bad = mapRows(parseCsv(`${head}\n2026-12-08;Rossi;Via Roma 1;14;elicottero`));
  assert.deepEqual(bad.trips, []);
  assert.deepEqual(bad.errors, [
    { line: 2, field: 'metri_pianale', code: 'LOADING' },
    { line: 2, field: 'caratteristiche', code: 'NEEDS' },
  ]);
});
