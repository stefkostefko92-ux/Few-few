import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseCsv } from '../src/domain/csv-import.js';
import {
  TX_KINDS,
  TX_MAX_ROWS,
  mapTxRows,
  normPlate,
  productOf,
  txColumnsFromParam,
  txFields,
  type TxContext,
} from '../src/domain/vehicle-tx.js';

/** Вносът от картите за гориво и пътните такси (SPEC инв. 103): колони, стойности, грешки, отпечатък. */

const ctx: TxContext = {
  vehicles: new Map([
    [normPlate('AB123CD'), { id: 'v1', plate: 'AB123CD' }],
    [normPlate('EF 456 GH'), { id: 'v2', plate: 'EF 456 GH' }],
  ]),
  today: '2026-12-06',
};
const fields = (r: { columns: { field: string | null }[] }) => r.columns.map((c) => c.field);

test('103: номерът се сравнява без интервали, тирета, точки и малки букви', () => {
  assert.equal(normPlate(' ab-123.cd '), 'AB123CD');
  assert.equal(normPlate('EF 456 GH'), normPlate('ef456gh'));
});

test('103: продуктът — HVO преди дизела, AdBlue, бензин, иначе OTHER', () => {
  assert.equal(productOf('Gasolio autotrazione'), 'DIESEL');
  assert.equal(productOf('DIESEL'), 'DIESEL');
  assert.equal(productOf('Gasolio HVO'), 'HVO');
  assert.equal(productOf('HVO100 diesel'), 'HVO');
  assert.equal(productOf('AdBlue'), 'ADBLUE');
  assert.equal(productOf('Ad Blue sfuso'), 'ADBLUE');
  assert.equal(productOf('Benzina senza piombo'), 'PETROL');
  assert.equal(productOf('Lavaggio'), 'OTHER');
});

test('103: гориво — италиански заглавия, литри в мл, сума в центове, само 4 цифри от картата, без шофьора', () => {
  const r = mapTxRows(
    'FUEL',
    parseCsv(
      'Data;Ora;Targa;Prodotto;Litri;Imponibile;IVA;Paese;Impianto;Numero carta;Autista;Documento\n' +
        '05/12/2026;14:32;ab-123-cd;Gasolio;412,37;612,50;134,75;IT;Q8 Bologna;7083 5512 3456 7890;Mario Rossi;F-1\n',
    ),
    ctx,
  );
  assert.deepEqual(r.errors, []);
  assert.deepEqual(fields(r), [
    'data',
    'ora',
    'targa',
    'prodotto',
    'litri',
    'netto',
    'iva',
    'paese',
    'impianto',
    'carta',
    null,
    'documento',
  ]);
  const [rec] = r.records;
  assert.ok(rec);
  assert.equal(rec.vehicleId, 'v1');
  assert.equal(rec.at.toISOString(), '2026-12-05T13:32:00.000Z', 'часът е в Рим (CET)');
  assert.equal(rec.day, '2026-12-05');
  assert.equal(rec.ml, 412_370);
  assert.equal(rec.product, 'DIESEL');
  assert.equal(rec.netCents, 61_250);
  assert.equal(rec.vatCents, 13_475);
  assert.equal(rec.country, 'IT');
  assert.equal(rec.station, 'Q8 Bologna');
  assert.equal(rec.cardLast4, '7890');
  assert.equal(rec.docNumber, 'F-1');
  assert.ok(!JSON.stringify(rec).includes('Rossi'), 'колоната на шофьора не се внася');
  assert.match(rec.fingerprint, /^[0-9a-f]{64}$/);
});

test('103: дата и час в една колона, ISO дата, лятно време; без час, но с документ — полунощ в Рим', () => {
  const r = mapTxRows(
    'FUEL',
    parseCsv(
      'date_time;plate;product;liters;net;documento\n' +
        '2026-07-01 08:05:30;EF456GH;diesel;100;150.00;\n' +
        '02/07/2026;AB123CD;diesel;50;75;SC-2\n',
    ),
    ctx,
  );
  assert.deepEqual(r.errors, []);
  assert.equal(r.records[0]!.at.toISOString(), '2026-07-01T06:05:30.000Z', 'CEST');
  assert.equal(r.records[0]!.vehicleId, 'v2');
  assert.equal(r.records[1]!.at.toISOString(), '2026-07-01T22:00:00.000Z');
  assert.equal(r.records[1]!.day, '2026-07-02');
  assert.equal(r.records[1]!.country, null);
});

test('103: само сума с ДДС и ДДС → без ДДС = разликата; само сума с ДДС → липсва колоната netto', () => {
  const ok = mapTxRows(
    'TOLL',
    parseCsv(
      'Data;Ora;Targa;Totale;IVA;Entrata;Uscita;Classe\n01/12/2026;09:10;AB123CD;24,40;4,40;Bologna;Milano;5\n',
    ),
    ctx,
  );
  assert.deepEqual(ok.errors, []);
  assert.equal(ok.records[0]!.netCents, 2_000);
  assert.equal(ok.records[0]!.vatCents, 440);
  assert.equal(ok.records[0]!.entry, 'Bologna');
  assert.equal(ok.records[0]!.exit, 'Milano');
  assert.equal(ok.records[0]!.tollClass, '5');
  assert.equal(ok.records[0]!.ml, null);

  const gross = mapTxRows('TOLL', parseCsv('Data;Targa;Totale\n01/12/2026;AB123CD;24,40\n'), ctx);
  assert.deepEqual(gross.records, []);
  assert.deepEqual(gross.errors, [{ line: 0, field: 'netto', code: 'MISSING_COLUMN' }]);
  // ДДС над сумата с ДДС — невалидно, не отрицателна сума.
  const neg = mapTxRows(
    'TOLL',
    parseCsv('Data;Ora;Targa;Totale;IVA\n01/12/2026;09:10;AB123CD;4,00;5,00\n'),
    ctx,
  );
  assert.deepEqual(neg.errors, [{ line: 2, field: 'netto', code: 'INVALID' }]);
});

test('103: гориво без литри или продукт — липсва колона; задължителните за двата вида', () => {
  const r = mapTxRows('FUEL', parseCsv('Data;Targa;Netto\n01/12/2026;AB123CD;10\n'), ctx);
  assert.deepEqual(r.errors, [
    { line: 0, field: 'prodotto', code: 'MISSING_COLUMN' },
    { line: 0, field: 'litri', code: 'MISSING_COLUMN' },
  ]);
  const t = mapTxRows('TOLL', parseCsv('Targa;Netto\nAB123CD;10\n'), ctx);
  assert.deepEqual(t.errors, [{ line: 0, field: 'data', code: 'MISSING_COLUMN' }]);
});

test('103: грешки по ред — непознат камион, бъдеща дата, отрицателна сума, литри, държава, дубликат във файла', () => {
  const r = mapTxRows(
    'FUEL',
    parseCsv(
      'Data;Ora;Targa;Prodotto;Litri;Netto;Paese\n' +
        '01/12/2026;08:00;ZZ999ZZ;Gasolio;10;15;IT\n' +
        '07/12/2026;08:00;AB123CD;Gasolio;10;15;IT\n' +
        '01/12/2026;08:00;AB123CD;Gasolio;10;-15;IT\n' +
        '01/12/2026;08:00;AB123CD;Gasolio;0;15;IT\n' +
        '01/12/2026;08:00;AB123CD;Gasolio;2000,001;15;IT\n' +
        '01/12/2026;08:00;AB123CD;Gasolio;10;15;Francia\n' +
        '01/12/2026;08:00;AB123CD;Gasolio;10;15;ITA\n' +
        '01/12/2026;08:00;AB123CD;Gasolio;10;15;IT\n' +
        '01/12/2026;08:00;AB123CD;Gasolio;10;15;IT\n' +
        '31/02/2026;08:00;AB123CD;Gasolio;10;15;IT\n',
    ),
    ctx,
  );
  assert.deepEqual(r.errors, [
    { line: 2, field: 'targa', code: 'UNKNOWN_VEHICLE' },
    { line: 3, field: 'data', code: 'INVALID' },
    { line: 4, field: 'netto', code: 'INVALID' },
    { line: 5, field: 'litri', code: 'INVALID' },
    { line: 6, field: 'litri', code: 'INVALID' },
    { line: 7, field: 'paese', code: 'INVALID' },
    { line: 9, field: 'targa', code: 'DUPLICATE_IN_FILE' },
    { line: 10, field: 'targa', code: 'DUPLICATE_IN_FILE' },
    { line: 11, field: 'data', code: 'INVALID' },
  ]);
  assert.equal(r.records.length, 1, 'ITA → IT, редът минава');
  assert.equal(r.records[0]!.country, 'IT');
});

test('103: таванът на сумата, дължините и броят на редовете', () => {
  const r = mapTxRows(
    'TOLL',
    parseCsv(
      `Data;Ora;Targa;Netto;Entrata\n01/12/2026;09:00;AB123CD;50000,01;x\n01/12/2026;09:00;AB123CD;1;${'x'.repeat(81)}\n`,
    ),
    ctx,
  );
  assert.deepEqual(r.errors, [
    { line: 2, field: 'netto', code: 'INVALID' },
    { line: 3, field: 'entrata', code: 'INVALID' },
  ]);
  const many = `Data;Targa;Netto\n${'01/12/2026;AB123CD;1\n'.repeat(TX_MAX_ROWS + 1)}`;
  assert.deepEqual(mapTxRows('TOLL', parseCsv(many), ctx).errors, [
    { line: 0, field: '', code: 'TOO_MANY_ROWS' },
  ]);
});

test('103: без час и без номер на документа → ora REQUIRED (два еднакви реда в деня не се различават)', () => {
  const r = mapTxRows(
    'TOLL',
    parseCsv('Data;Targa;Netto;Documento\n01/12/2026;AB123CD;12;\n01/12/2026;AB123CD;12;T-9\n'),
    ctx,
  );
  assert.deepEqual(r.errors, [{ line: 2, field: 'ora', code: 'REQUIRED' }]);
  assert.equal(r.records.length, 1);
  assert.equal(r.records[0]!.docNumber, 'T-9');
});

test('103: дата преди началото на петата година назад → INVALID (срокът ѝ вече е минал)', () => {
  const r = mapTxRows(
    'TOLL',
    parseCsv('Data;Ora;Targa;Netto\n31/12/2020;10:00;AB123CD;12\n01/01/2021;10:00;AB123CD;12\n'),
    ctx,
  );
  assert.deepEqual(r.errors, [{ line: 2, field: 'data', code: 'INVALID' }]);
  assert.equal(r.records[0]!.day, '2021-01-01');
});

test('103: литри „1.250“ — файл със запетая: 1250 l; файл с точка: 1,25 l; неясен файл → INVALID', () => {
  const ml = (rows: string) =>
    mapTxRows('FUEL', parseCsv(`Data;Ora;Targa;Prodotto;Litri;Netto\n${rows}`), ctx);
  const comma = ml('01/12/2026;08:00;AB123CD;Gasolio;1.250;1.875,00\n');
  assert.deepEqual(comma.errors, []);
  assert.equal(comma.records[0]!.ml, 1_250_000);
  const dot = ml('01/12/2026;08:00;AB123CD;Gasolio;45.120;67.50\n');
  assert.deepEqual(dot.errors, []);
  assert.equal(dot.records[0]!.ml, 45_120);
  const unclear = ml('01/12/2026;08:00;AB123CD;Gasolio;1.250;1875\n');
  assert.deepEqual(unclear.errors, [{ line: 2, field: 'litri', code: 'INVALID' }]);
  // Във файл със запетая „45.120“ е 45 120 l — над тавана, грешка, а не тихо 45 l.
  const big = ml('01/12/2026;08:00;AB123CD;Gasolio;45.120;67,50\n');
  assert.deepEqual(big.errors, [{ line: 2, field: 'litri', code: 'INVALID' }]);
});

test('103: отпечатъкът — същият ред дава същия, друг час или сума — друг; номерът на картата не влиза', () => {
  const one = (row: string) =>
    mapTxRows('FUEL', parseCsv(`Data;Ora;Targa;Prodotto;Litri;Netto;Carta\n${row}\n`), ctx)
      .records[0]!.fingerprint;
  const a = one('01/12/2026;10:00;AB123CD;Gasolio;10;15;1111');
  assert.equal(a, one('01/12/2026;10:00;ab 123 cd;GASOLIO;10,000;15,00;2222'));
  assert.notEqual(a, one('01/12/2026;10:01;AB123CD;Gasolio;10;15;1111'));
  assert.notEqual(a, one('01/12/2026;10:00;AB123CD;Gasolio;10;15,01;1111'));
});

test('103: колоните, зададени ръчно; непознат или повторен ключ, друга дължина → null', () => {
  assert.deepEqual(txColumnsFromParam('TOLL', 'data,,targa,netto', 4), [
    'data',
    null,
    'targa',
    'netto',
  ]);
  assert.equal(txColumnsFromParam('TOLL', 'data,targa,litri', 3), null, 'литри само за гориво');
  assert.equal(txColumnsFromParam('TOLL', 'data,data,netto', 3), null);
  assert.equal(txColumnsFromParam('TOLL', 'data,targa', 3), null);
  const r = mapTxRows('TOLL', parseCsv('A;B;C;D;E\n01/12/2026;x;AB123CD;12;10:00\n'), ctx, [
    'data',
    null,
    'targa',
    'netto',
    'ora',
  ]);
  assert.deepEqual(r.errors, []);
  assert.equal(r.records[0]!.netCents, 1_200);
});

test('103: полетата на вноса в уеба са същите като в сървъра и в същия ред', async () => {
  const { readFile } = await import('node:fs/promises');
  const web = await readFile(new URL('../web/src/api/fuelToll.ts', import.meta.url), 'utf8');
  const fields = web.slice(web.indexOf('TX_FIELDS'));
  for (const kind of TX_KINDS) {
    const m = new RegExp(`${kind}:\\s*\\[([^\\]]*)\\]`).exec(fields);
    assert.ok(m, `${kind}: полетата липсват в уеба`);
    const list = [...(m[1] ?? '').matchAll(/'([^']+)'/g)].map((x) => x[1]);
    assert.deepEqual(list, txFields(kind), kind);
  }
});
