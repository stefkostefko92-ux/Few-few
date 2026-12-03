import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseCsv, parseCsvLines } from '../src/domain/csv-import.js';
import {
  REGISTRY_FIELDS,
  REGISTRY_KINDS,
  REGISTRY_MAX_ROWS,
  columnsFromParam,
  createMatcher,
  mapRegistryRows,
  registryTemplate,
} from '../src/domain/registry-import.js';

/** Пренасянето на регистрите от друг софтуер (SPEC инв. 82): колони, стойности, дубликати, граници. */

const fieldsOf = (r: { columns: { field: string | null }[] }) => r.columns.map((c) => c.field);

test('82: шаблонът на всеки вид се чете сам — всяка колона е поле', () => {
  for (const kind of REGISTRY_KINDS) {
    const header = registryTemplate(kind).trim().split(';');
    const r = mapRegistryRows(kind, parseCsv(`${registryTemplate(kind)}x\n`));
    assert.equal(r.columns.length, header.length, kind);
    assert.ok(
      r.columns.every((c) => c.field !== null),
      `${kind}: ${JSON.stringify(r.columns)}`,
    );
    assert.equal(new Set(fieldsOf(r)).size, header.length, `${kind}: без повторени полета`);
  }
});

test('82: заглавията от чужди износи — главни букви, ударения, точки, английски; непознатото се пропуска', () => {
  const customers = mapRegistryRows(
    'customers',
    parseCsv(
      'Ragione Sociale;P.IVA;Cod. Fiscale;Codice Destinatario;PEC;E-mail;Telefono;Indirizzo;C.A.P.;Città;Prov.;Nazione;Note interne\n' +
        'Alfa Srl;IT 01234567890;;abc1234;alfa@pec.it;info@alfa.it;051 123;Via Roma 1;40100;Bologna;bo;Italia;cliente storico',
    ),
  );
  assert.deepEqual(fieldsOf(customers), [
    'name',
    'vatNumber',
    'taxCode',
    'sdiCode',
    'pec',
    'email',
    'phone',
    'address',
    'postalCode',
    'city',
    'province',
    'country',
    null,
  ]);
  assert.deepEqual(customers.errors, []);
  const c = customers.records[0]!.data;
  assert.equal(c.name, 'Alfa Srl');
  assert.equal(c.vatNumber, 'IT01234567890', 'без интервали');
  assert.equal(c.sdiCode, 'ABC1234');
  assert.equal(c.province, 'BO');
  assert.equal(c.country, 'IT', '„Italia“ → IT');
  assert.equal(c.taxCode, undefined, 'празната клетка не е стойност');

  const drivers = mapRegistryRows(
    'drivers',
    parseCsv('Cognome;Nome;Cellulare\nRossi;Mario;+39 333 1234567'),
  );
  assert.deepEqual(fieldsOf(drivers), ['lastName', 'firstName', 'phone']);
  assert.deepEqual(drivers.records[0]!.data, {
    firstName: 'Mario',
    lastName: 'Rossi',
    phone: '+39 333 1234567',
  });
  const english = mapRegistryRows(
    'drivers',
    parseCsv('First name,Last name,Phone,Language\nAna,Popescu,,RO'),
  );
  assert.deepEqual(fieldsOf(english), ['firstName', 'lastName', 'phone', 'locale']);
  assert.equal(english.records[0]!.data.locale, 'ro');

  const trucks = mapRegistryRows(
    'vehicles',
    parseCsv('Targa;Marca;Modello\nab 123 cd;Iveco;S-Way'),
  );
  assert.deepEqual(
    fieldsOf(trucks),
    ['plate', 'description', null],
    'втора колона за същото поле — пропусната',
  );
  assert.equal(trucks.records[0]!.data.plate, 'AB 123 CD');
  assert.equal(trucks.records[0]!.data.description, 'Iveco');
});

test('82: всеки ред минава схемата на ръчното създаване; задължителното липсва — грешка по ред и поле', () => {
  const r = mapRegistryRows(
    'customers',
    parseCsv(
      'ragione_sociale;email;nazione;codice_fiscale\nAlfa;non-una-mail;IT;\n;ok@alfa.it;IT;\nBeta;;Germania;RSSMRA80A01H501U',
    ),
  );
  assert.deepEqual(r.errors, [
    { line: 2, field: 'email', code: 'INVALID' },
    { line: 3, field: 'name', code: 'REQUIRED' },
    { line: 4, field: 'country', code: 'INVALID' },
  ]);
  const d = mapRegistryRows(
    'drivers',
    parseCsv('nome;cognome;lingua\nMario;;it\nLuca;Bianchi;klingon'),
  );
  assert.deepEqual(d.errors, [
    { line: 2, field: 'lastName', code: 'REQUIRED' },
    { line: 3, field: 'locale', code: 'INVALID' },
  ]);
  assert.equal(d.records.length, 0, 'ред с грешка не е запис');
});

test('82: липсва колоната за задължително поле — грешка на файла', () => {
  assert.deepEqual(mapRegistryRows('drivers', parseCsv('nome;telefono\nMario;1')).errors, [
    { line: 0, field: 'lastName', code: 'MISSING_COLUMN' },
  ]);
  assert.deepEqual(mapRegistryRows('trailers', parseCsv('descrizione\nCentinato')).errors, [
    { line: 0, field: 'plate', code: 'MISSING_COLUMN' },
  ]);
});

test('82: граници — празен файл, само заглавие, над 64 колони, над 2000 реда', () => {
  assert.deepEqual(mapRegistryRows('vehicles', []).errors, [{ line: 0, field: '', code: 'EMPTY' }]);
  assert.deepEqual(mapRegistryRows('vehicles', parseCsv('targa\n')).errors, [
    { line: 0, field: '', code: 'EMPTY' },
  ]);
  const wide = [Array.from({ length: 65 }, (_, i) => `c${i}`), ['x']];
  assert.deepEqual(mapRegistryRows('vehicles', wide).errors, [
    { line: 1, field: '', code: 'TOO_MANY_COLUMNS' },
  ]);
  const long = [['targa'], ...Array.from({ length: REGISTRY_MAX_ROWS + 1 }, (_, i) => [`AA${i}`])];
  assert.deepEqual(mapRegistryRows('vehicles', long).errors, [
    { line: 0, field: '', code: 'TOO_MANY_ROWS' },
  ]);
});

test('82: дубликат в същия файл — номерът без интервали и главни букви; клиентът по ДДС, CF или име', () => {
  const t = mapRegistryRows('vehicles', parseCsv('targa\nAB 123 CD\nab-123-cd\nXY987ZZ'));
  assert.deepEqual(t.errors, [{ line: 3, field: 'plate', code: 'DUPLICATE_IN_FILE' }]);
  const c = mapRegistryRows(
    'customers',
    parseCsv(
      [
        'ragione_sociale;partita_iva;codice_fiscale',
        'Alfa Srl;IT01234567890;',
        'Alfa S.r.l.;01234567890;', // същият ДДС без „IT“
        'Gamma;;GMMXXX80A01H501U',
        'Gamma Logistica;;gmmxxx80a01h501u', // същият CF
        'Delta;11111111111;',
        'Delta;22222222222;', // същото име, друг ДДС — друг клиент
        'delta  ;;', // същото име без ДДС — същият
      ].join('\n'),
    ),
  );
  assert.deepEqual(
    c.errors.map((e) => e.line),
    [3, 5, 8],
  );
  assert.ok(c.errors.every((e) => e.code === 'DUPLICATE_IN_FILE'));
  const d = mapRegistryRows(
    'drivers',
    parseCsv('nome;cognome\nMario;Rossi\nMARIO; rossi \nMaria;Rossi'),
  );
  assert.deepEqual(d.errors, [{ line: 3, field: 'lastName', code: 'DUPLICATE_IN_FILE' }]);
});

test('82: грешките и прегледът носят реда във файла, не поредния номер на записа', () => {
  const f = parseCsvLines('targa;descrizione\n\nAB 123 CD;"Iveco\nS-Way"\nab-123-cd;\n');
  const r = mapRegistryRows('vehicles', f.rows, undefined, f.lines);
  assert.deepEqual(r.errors, [{ line: 5, field: 'plate', code: 'DUPLICATE_IN_FILE' }]);
  assert.deepEqual(
    r.records.map((x) => x.line),
    [3],
  );
});

test('82: codice fiscale от 11 цифри на фирма е нейният ДДС номер — същият клиент', () => {
  const f = parseCsv(
    'ragione_sociale;partita_iva;codice_fiscale\nAlfa Srl;IT01234567890;\nAlfa Trasporti;;01234567890\n',
  );
  assert.deepEqual(mapRegistryRows('customers', f).errors, [
    { line: 3, field: 'name', code: 'DUPLICATE_IN_FILE' },
  ]);
  const m = createMatcher('customers', [
    { vatNumber: null, taxCode: '02345678901', name: 'Beta' },
    { vatNumber: '03456789012', taxCode: null, name: 'Gamma' },
  ]);
  const rec = (vat: string, cf: string) =>
    mapRegistryRows(
      'customers',
      parseCsv(`ragione_sociale;partita_iva;codice_fiscale\nAltro nome;${vat};${cf}`),
    ).records[0]!;
  assert.equal(m.has(rec('IT02345678901', '')), true, 'ДДС = записания CF');
  assert.equal(m.has(rec('', '03456789012')), true, 'CF = записания ДДС');
  assert.equal(m.has(rec('', 'RSSMRA80A01H501U')), false, 'CF на лице не е ДДС');
});

test('82: вече съществуващите — по същото правило като в файла', () => {
  const m = createMatcher('customers', [
    { vatNumber: 'IT01234567890', taxCode: null, name: 'Alfa Srl' },
    { vatNumber: null, taxCode: null, name: 'Beta Trasporti' },
    { vatNumber: '99999999999', taxCode: null, name: 'Omega' },
  ]);
  const rec = (data: { name: string; vatNumber?: string; taxCode?: string }) =>
    mapRegistryRows(
      'customers',
      parseCsv(
        `ragione_sociale;partita_iva;codice_fiscale\n${data.name};${data.vatNumber ?? ''};${data.taxCode ?? ''}`,
      ),
    ).records[0]!;
  assert.equal(m.has(rec({ name: 'Altro nome', vatNumber: '01234567890' })), true, 'ДДС без „IT“');
  assert.equal(
    m.has(rec({ name: 'BETA  trasporti', vatNumber: '12345678901' })),
    true,
    'име, без разминаване',
  );
  assert.equal(
    m.has(rec({ name: 'Omega', vatNumber: '88888888888' })),
    false,
    'същото име, друг ДДС',
  );
  assert.equal(m.has(rec({ name: 'Nuovo' })), false);

  const v = createMatcher('vehicles', [{ plate: 'AB123CD' }]);
  const plate = (p: string) => mapRegistryRows('vehicles', parseCsv(`targa\n${p}`)).records[0]!;
  assert.equal(v.has(plate('ab 123 cd')), true);
  assert.equal(v.has(plate('AB123CE')), false);

  const dr = createMatcher('drivers', [{ firstName: 'Mario', lastName: 'Rossi' }]);
  const person = (f: string, l: string) =>
    mapRegistryRows('drivers', parseCsv(`nome;cognome\n${f};${l}`)).records[0]!;
  assert.equal(dr.has(person('MARIO', 'rossi')), true);
  assert.equal(dr.has(person('Mario', 'Rossini')), false);
});

test('82: ?columns= подменя разпознаването по позиция; непознат, повторен или с друга дължина — отказ', () => {
  assert.deepEqual(columnsFromParam('vehicles', 'plate,,description', 3), [
    'plate',
    null,
    'description',
  ]);
  assert.equal(columnsFromParam('vehicles', 'plate,colore,description', 3), null);
  assert.equal(columnsFromParam('vehicles', 'plate,plate,', 3), null);
  assert.equal(columnsFromParam('vehicles', 'plate', 3), null);
  assert.equal(columnsFromParam('drivers', 'firstName,lastName', 2)?.length, 2);
  const r = mapRegistryRows('vehicles', parseCsv('Codice;Mezzo;Note\nT1;GH 456 JK;trattore'), [
    null,
    'plate',
    'description',
  ]);
  assert.deepEqual(r.errors, []);
  assert.deepEqual(r.records[0]!.data, { plate: 'GH 456 JK', description: 'trattore' });
  assert.deepEqual(
    r.columns.map((c) => c.header),
    ['Codice', 'Mezzo', 'Note'],
  );
});

test('82: шаблоните и полетата в уеба са същите като в сървъра', async () => {
  const { readFile } = await import('node:fs/promises');
  const web = await readFile(new URL('../web/src/import/templates.ts', import.meta.url), 'utf8');
  for (const kind of REGISTRY_KINDS) {
    const m = new RegExp(`${kind}:\\s*'([^']*)\\\\n'`).exec(web);
    assert.ok(m, `${kind} липсва в уеба`);
    assert.equal(`${m[1]}\n`, registryTemplate(kind), kind);
  }
  const fields = web.slice(web.indexOf('REGISTRY_FIELDS'));
  for (const kind of REGISTRY_KINDS) {
    const m = new RegExp(`${kind}:\\s*\\[([^\\]]*)\\]`).exec(fields);
    assert.ok(m, `${kind}: полетата липсват в уеба`);
    const list = [...(m[1] ?? '').matchAll(/'([^']+)'/g)].map((x) => x[1]);
    assert.deepEqual(list, [...REGISTRY_FIELDS[kind]], kind);
  }
});
