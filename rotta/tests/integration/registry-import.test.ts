import { test, before, after, describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  enabled,
  startHarness,
  seedCompany,
  login,
  call,
  type Harness,
  type SeedCompany,
} from './harness.js';
import { runRegistryImport } from '../../src/services/registry-import.js';
import { HttpError } from '../../src/http/errors.js';

/** Пренасянето от друг софтуер (SPEC инв. 82): шофьори, камиони, ремаркета, клиенти. */

const skip = !enabled && 'нужен е TEST_DATABASE_URL към база *_test';

interface DryRun {
  dryRun: true;
  columns: { header: string; field: string | null }[];
  create: number;
  existing: number;
  errors: { line: number; field: string; code: string }[];
  preview: { line: number; values: Record<string, string | null>; existing: boolean }[];
}

describe('пренасяне от друг софтуер (М19)', { skip }, () => {
  let h: Harness;
  let A: SeedCompany;
  let B: SeedCompany;
  let mgr: string;
  let disp: string;
  let viewer: string;
  let mgrB: string;

  const send = (cookie: string, kind: string, csv: string, query = '') =>
    call(h, 'POST', `/api/v1/import/${kind}${query}`, {
      cookie,
      raw: Buffer.from(csv, 'utf8'),
      type: 'text/csv',
    });
  const check = async (cookie: string, kind: string, csv: string, extra = '') => {
    const r = await send(cookie, kind, csv, `?dryRun=1${extra}`);
    assert.equal(r.status, 200, JSON.stringify(r.json));
    return r.json as unknown as DryRun;
  };

  before(async () => {
    h = await startHarness();
    A = await seedCompany(h, 'alfa');
    B = await seedCompany(h, 'beta');
    mgr = await login(h, A.users.MANAGER);
    disp = await login(h, A.users.DISPATCHER);
    viewer = await login(h, A.users.VIEWER);
    mgrB = await login(h, B.users.MANAGER);
  });
  after(async () => {
    await h?.close();
  });

  test('82: проверката не записва нищо; колони, нови, „вече има“ и преглед', async () => {
    const csv = 'Targa;Marca;Colore\nFXALFA1;Iveco;blu\nAB 123 CD;Volvo;\nab-123-cd;Scania;\n';
    const d = await check(disp, 'vehicles', csv);
    assert.deepEqual(
      d.columns.map((c) => [c.header, c.field]),
      [
        ['Targa', 'plate'],
        ['Marca', 'description'],
        ['Colore', null],
      ],
    );
    assert.equal(d.existing, 1, 'FXALFA1 е от сийда на фирмата');
    assert.equal(d.create, 1);
    assert.deepEqual(d.errors, [{ line: 4, field: 'plate', code: 'DUPLICATE_IN_FILE' }]);
    assert.deepEqual(
      d.preview.map((p) => [p.values.plate, p.existing]),
      [
        ['FXALFA1', true],
        ['AB 123 CD', false],
      ],
    );
    assert.equal(await h.db.vehicle.count({ where: { companyId: A.id } }), 1, 'нищо не е записано');
  });

  test('82: грешка → 422 IMPORT_ERRORS и нищо не се записва', async () => {
    const r = await send(
      disp,
      'customers',
      'ragione_sociale;email\nAlfa Srl;ok@alfa.it\nBeta;non-mail\n',
    );
    assert.equal(r.status, 422);
    assert.equal(r.json.error, 'IMPORT_ERRORS');
    assert.deepEqual((r.json.errors as unknown[]).length, 1);
    assert.equal(await h.db.customer.count({ where: { companyId: A.id } }), 0);
  });

  test('82: внос на камиони и ремаркета; повторен внос не прави дубликати; одитът е само с броеве', async () => {
    const csv = 'targa;descrizione\nGH 456 JK;Trattore\nLM789NP;Trattore 2\n';
    const first = await send(disp, 'vehicles', csv);
    assert.equal(first.status, 201, JSON.stringify(first.json));
    assert.deepEqual(first.json, { created: 2, existing: 0 });
    const again = await send(disp, 'vehicles', csv);
    assert.deepEqual(again.json, { created: 0, existing: 2 });
    assert.equal(await h.db.vehicle.count({ where: { companyId: A.id } }), 3);

    const trailers = await send(disp, 'trailers', 'Targa rimorchio;Tipo\nXA123BC;Centinato\n');
    assert.equal(trailers.status, 201, JSON.stringify(trailers.json));
    assert.equal(await h.db.trailer.count({ where: { companyId: A.id, plate: 'XA123BC' } }), 1);

    const a = await h.db.auditLog.findFirst({
      where: { companyId: A.id, action: 'import.vehicles' },
      orderBy: { at: 'asc' },
    });
    assert.ok(a, 'одит');
    assert.deepEqual(a.meta, { created: 2, existing: 0 });
    assert.ok(
      !JSON.stringify({ ...a, id: String(a.id) }).includes('GH 456 JK'),
      'без номера в одита',
    );
  });

  test('82: клиентите — по ДДС, CF или име; другата фирма не се брои', async () => {
    await h.db.customer.create({
      data: { companyId: A.id, name: 'Ceramiche Rossi', vatNumber: 'IT01234567890' },
    });
    await h.db.customer.create({ data: { companyId: B.id, name: 'Solo in Beta Srl' } });
    const csv = [
      'Ragione Sociale;P.IVA;Codice Fiscale;Città;Prov.;Nazione',
      'Rossi Ceramiche S.p.A.;01234567890;;Sassuolo;mo;Italia',
      'Solo in Beta Srl;;;Milano;MI;IT',
      'Transports Lyon;FR12345678901;;Lyon;;FR',
    ].join('\n');
    const d = await check(mgr, 'customers', csv);
    assert.deepEqual([d.create, d.existing, d.errors.length], [2, 1, 0]);
    const r = await send(mgr, 'customers', csv);
    assert.equal(r.status, 201, JSON.stringify(r.json));
    const lyon = await h.db.customer.findFirstOrThrow({
      where: { companyId: A.id, name: 'Transports Lyon' },
    });
    assert.equal(lyon.country, 'FR');
    const milano = await h.db.customer.findFirstOrThrow({
      where: { companyId: A.id, name: 'Solo in Beta Srl' },
    });
    assert.equal(milano.province, 'MI');
    assert.equal(milano.country, 'IT');
  });

  test('82: два паралелни вноса на едни и същи клиенти не правят дубликати', async () => {
    const csv = 'ragione_sociale\nParallela Uno\nParallela Due\n';
    const [x, y] = await Promise.all([send(mgr, 'customers', csv), send(disp, 'customers', csv)]);
    assert.deepEqual([x.status, y.status], [201, 201], JSON.stringify([x.json, y.json]));
    assert.equal(
      await h.db.customer.count({ where: { companyId: A.id, name: { startsWith: 'Parallela' } } }),
      2,
    );
    assert.equal(Number(x.json.created) + Number(y.json.created), 2);
  });

  test('82: шофьорите — само регистър, без акаунти; MANAGER и нагоре', async () => {
    const csv =
      'Cognome;Nome;Cellulare;Email\nVerdi;Luca;+39 333 0000001;luca@x.it\nalfa;AUTISTA1;;\n';
    assert.equal((await send(disp, 'drivers', csv, '?dryRun=1')).status, 403);
    const d = await check(mgr, 'drivers', csv);
    assert.deepEqual([d.create, d.existing], [1, 1], 'Autista1 alfa е от сийда');
    assert.equal(
      d.columns[3]!.field,
      null,
      'имейлът не се пренася — акаунтите се правят поотделно',
    );
    const r = await send(mgr, 'drivers', csv);
    assert.equal(r.status, 201, JSON.stringify(r.json));
    const luca = await h.db.driver.findFirstOrThrow({
      where: { companyId: A.id, lastName: 'Verdi' },
    });
    assert.equal(luca.phone, '+39 333 0000001');
    assert.equal(luca.userId, null);
    assert.equal(luca.active, true);
  });

  test('82: лимитът на плана — проверката го казва, вносът връща 409 DRIVER_LIMIT', async () => {
    const active = await h.db.driver.count({ where: { companyId: A.id, active: true } });
    await h.db.company.update({ where: { id: A.id }, data: { maxDrivers: active + 1 } });
    const csv = 'nome;cognome\nNuovo;Uno\nNuovo;Due\n';
    const d = await check(mgr, 'drivers', csv);
    assert.deepEqual(d.errors, [{ line: 0, field: '', code: 'DRIVER_LIMIT' }]);
    const r = await send(mgr, 'drivers', csv);
    assert.equal(r.status, 409);
    assert.equal(r.json.error, 'DRIVER_LIMIT');
    assert.deepEqual([r.json.limit, r.json.active, r.json.adding], [active + 1, active, 2]);
    assert.equal(await h.db.driver.count({ where: { companyId: A.id, lastName: 'Uno' } }), 0);
    await h.db.company.update({ where: { id: A.id }, data: { maxDrivers: null } });
  });

  test('82: ?columns= подменя разпознаването; лош списък → 400 BAD_COLUMNS', async () => {
    const csv = 'Codice;Mezzo;Note\nT9;QR 111 ST;semirimorchio\n';
    const auto = await check(disp, 'trailers', csv);
    assert.deepEqual(auto.errors, [{ line: 0, field: 'plate', code: 'MISSING_COLUMN' }]);
    const mapped = await check(disp, 'trailers', csv, '&columns=,plate,description');
    assert.deepEqual([mapped.create, mapped.errors.length], [1, 0]);
    assert.equal(mapped.preview[0]!.values.description, 'semirimorchio');
    const bad = await send(disp, 'trailers', csv, '?dryRun=1&columns=plate,plate,');
    assert.equal(bad.status, 400);
    assert.equal(bad.json.error, 'BAD_COLUMNS');
  });

  test('82: роли, обхват, празно тяло, непознат вид', async () => {
    assert.equal((await send(viewer, 'vehicles', 'targa\nZZ1\n', '?dryRun=1')).status, 403);
    assert.equal((await send(disp, 'devices', 'x\ny\n', '?dryRun=1')).status, 404);
    assert.equal((await send(disp, 'vehicles', '', '?dryRun=1')).status, 400);
    const b = await check(mgrB, 'vehicles', 'targa\nGH 456 JK\n');
    assert.deepEqual([b.create, b.existing], [1, 0], 'камионът на A не е „вече има“ за B');
  });

  test('82: номер, записан ръчно междувременно → 409 CONFLICT, нищо не се записва', async () => {
    // Ръчното създаване не чака заключването на вноса: записът се появява след „вече има“, преди createMany.
    await h.db.vehicle.create({ data: { companyId: A.id, plate: 'RACE 01' } });
    const mapping = {
      columns: [],
      errors: [],
      records: [
        { line: 2, data: { plate: 'RACE 02' }, identity: { name: 'RACE02', vat: null, cf: null } },
        { line: 3, data: { plate: 'RACE 01' }, identity: { name: 'OTHER', vat: null, cf: null } },
      ],
    };
    await assert.rejects(
      runRegistryImport(h.db, A.id, 'vehicles', mapping, A.users.DISPATCHER.id, new Date()),
      (e: unknown) => e instanceof HttpError && e.status === 409 && e.code === 'CONFLICT',
    );
    assert.equal(await h.db.vehicle.count({ where: { companyId: A.id, plate: 'RACE 02' } }), 0);
  });

  test('82: изтекъл абонамент → 402, нищо не се записва', async () => {
    await h.db.company.update({
      where: { id: A.id },
      data: { trialUntil: new Date(Date.now() - 86_400_000), paidUntil: null },
    });
    const r = await send(disp, 'vehicles', 'targa\nEXP 001\n');
    assert.equal(r.status, 402);
    assert.equal(await h.db.vehicle.count({ where: { companyId: A.id, plate: 'EXP 001' } }), 0);
    await h.db.company.update({
      where: { id: A.id },
      data: { paidUntil: new Date(Date.now() + 30 * 86_400_000) },
    });
  });
});
