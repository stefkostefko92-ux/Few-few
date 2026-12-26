import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseCsv } from '../src/domain/csv-import.js';
import { mapRegistryRows } from '../src/domain/registry-import.js';
import { TruckBody } from '../src/domain/registry-schemas.js';

/** Камионите при пренасянето: масата (инв. 90) и класът Евро (инв. 103) по избор, в разпространените записи. */

test('103: Euro class and mass from common spellings; empty stays absent', () => {
  const csv = [
    'Targa;Massa complessiva;Classe Euro',
    'AA111AA;18.000;Euro 6',
    'BB222BB;7500 kg;EURO V',
    'CC333CC;;euro4',
    'DD444DD;26000;0',
    'EE555EE;;',
  ].join('\n');
  const r = mapRegistryRows('vehicles', parseCsv(csv));
  assert.deepEqual(r.errors, []);
  assert.deepEqual(
    r.columns.map((c) => c.field),
    ['plate', 'massKg', 'euroClass'],
  );
  assert.deepEqual(
    r.records.map((x) => [x.data.plate, x.data.massKg, x.data.euroClass]),
    [
      ['AA111AA', 18_000, 'EURO6'],
      ['BB222BB', 7_500, 'EURO5'],
      ['CC333CC', undefined, 'EURO4'],
      ['DD444DD', 26_000, 'EURO0'],
      ['EE555EE', undefined, undefined],
    ],
  );
});

test('103: wrong Euro class or mass is a row error, not a guess', () => {
  const csv = [
    'targa;massa_kg;classe_euro',
    'AA111AA;18,5;Euro 6',
    'BB222BB;7500;Euro 7',
    'CC333CC;100;6',
  ].join('\n');
  const r = mapRegistryRows('vehicles', parseCsv(csv));
  assert.deepEqual(r.errors, [
    { line: 2, field: 'massKg', code: 'INVALID' },
    { line: 3, field: 'euroClass', code: 'INVALID' },
    { line: 4, field: 'massKg', code: 'INVALID' },
  ]);
});

test('103: the truck form takes the Euro class (or null); trailers do not', () => {
  assert.equal(TruckBody.parse({ plate: 'AA111AA', euroClass: 'EURO6' }).euroClass, 'EURO6');
  assert.equal(TruckBody.parse({ plate: 'AA111AA', euroClass: null }).euroClass, null);
  assert.equal(TruckBody.safeParse({ plate: 'AA111AA', euroClass: 'EURO7' }).success, false);
  assert.equal(TruckBody.safeParse({ plate: 'AA111AA', euroClass: 'euro6' }).success, false);
  const t = mapRegistryRows('trailers', parseCsv('targa;classe_euro\nAA111AA;Euro 6\n'));
  assert.deepEqual(
    t.columns.map((c) => c.field),
    ['plate', null],
  );
});
