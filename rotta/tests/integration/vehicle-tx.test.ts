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

/** Вносът от картите за гориво и пътните такси (SPEC инв. 103): модул, внос, повторения, отмяна, марж. */

const skip = !enabled && 'нужен е TEST_DATABASE_URL към база *_test';

interface DryRun {
  records: number;
  duplicates: number;
  netCents: number;
  ml: number;
  errors: { line: number; field: string; code: string }[];
}

export const enableFuelToll = (h: Harness, companyId: string) =>
  h.db.moduleConsent.create({
    data: { companyId, module: 'FUEL_TOLL', contractVersion: 'test', enabledAt: new Date() },
  });

describe('карти за гориво и пътни такси (инв. 103)', { skip }, () => {
  let h: Harness;
  let A: SeedCompany;
  let B: SeedCompany;
  let mgr = '';
  let disp = '';
  let mgrB = '';
  let plate = '';

  before(async () => {
    h = await startHarness({}, { now: () => new Date('2026-12-06T10:00:00Z') });
    A = await seedCompany(h, 'alfa');
    B = await seedCompany(h, 'beta');
    mgr = await login(h, A.users.MANAGER);
    disp = await login(h, A.users.DISPATCHER);
    mgrB = await login(h, B.users.MANAGER);
    plate = (await h.db.vehicle.findUniqueOrThrow({ where: { id: A.vehicleId } })).plate;
  });
  after(async () => {
    await h?.close();
  });

  const send = (cookie: string, kind: string, csv: string, query = '') =>
    call(h, 'POST', `/api/v1/vehicle-tx/import?kind=${kind}${query}`, {
      cookie,
      raw: Buffer.from(csv, 'utf8'),
      type: 'text/csv',
    });
  const fuelCsv = (rows: string[]) =>
    `Data;Ora;Targa;Prodotto;Litri;Imponibile;IVA;Paese;Impianto;Carta;Autista\n${rows.join('\n')}\n`;

  test('103: off by default → MODULE_OFF after the role check', async () => {
    const r = await send(
      mgr,
      'FUEL',
      fuelCsv([`01/12/2026;08:00;${plate};Gasolio;10;15;3,30;IT;Q8;1234;X`]),
    );
    assert.equal(r.status, 409);
    assert.equal(r.json.error, 'MODULE_OFF');
    for (const path of [
      '/api/v1/vehicle-tx?from=2026-12-01&to=2026-12-31',
      '/api/v1/excise/estimate?year=2026&quarter=4',
    ]) {
      const g = await call(h, 'GET', path, { cookie: mgr });
      assert.equal(g.json.error, 'MODULE_OFF', path);
    }
    assert.equal((await send(disp, 'FUEL', 'x')).status, 403, 'role first');
    await enableFuelToll(h, A.id);
    await enableFuelToll(h, B.id);
  });

  test('103: dry run, then the import; the card keeps 4 digits, no driver; the audit has no amounts', async () => {
    const csv = fuelCsv([
      `01/12/2026;08:00;${plate.toLowerCase()};Gasolio;400,5;600,00;132,00;IT;Q8 Bologna;7083 5512 3456 7890;Mario Rossi`,
      `02/12/2026;09:15;${plate};AdBlue;20;10,00;2,20;IT;Q8 Bologna;7083 5512 3456 7890;Mario Rossi`,
    ]);
    const dry = await send(mgr, 'FUEL', csv, '&dryRun=1');
    assert.equal(dry.status, 200, JSON.stringify(dry.json));
    const d = dry.json as unknown as DryRun;
    assert.deepEqual([d.records, d.duplicates, d.errors], [2, 0, []]);
    assert.deepEqual([d.netCents, d.ml], [61_000, 420_500], 'the sum and the litres to check');
    assert.equal(
      await h.db.vehicleTx.count({ where: { companyId: A.id } }),
      0,
      'dry run writes nothing',
    );

    const r = await send(mgr, 'FUEL', csv);
    assert.equal(r.status, 201, JSON.stringify(r.json));
    assert.equal(r.json.imported, 2);
    assert.equal(r.json.duplicates, 0);
    const rows = await h.db.vehicleTx.findMany({
      where: { companyId: A.id },
      orderBy: { at: 'asc' },
    });
    assert.equal(rows[0]!.ml, 400_500);
    assert.equal(rows[0]!.netCents, 60_000);
    assert.equal(rows[0]!.cardLast4, '7890');
    assert.equal(rows[0]!.product, 'DIESEL');
    assert.equal(rows[0]!.vehicleId, A.vehicleId);
    assert.equal(rows[0]!.purgeAt?.toISOString(), '2032-01-01T00:00:00.000Z', 'end of year + 5');
    assert.ok(!JSON.stringify(rows).includes('Rossi'));
    const log = await h.db.auditLog.findFirstOrThrow({
      where: { companyId: A.id, action: 'vehicle_tx.import' },
    });
    assert.ok(!/600|7890|Q8/.test(JSON.stringify(log.meta)), JSON.stringify(log.meta));
  });

  test('103: the same file again → NOTHING_NEW; one new row among old ones is imported alone', async () => {
    const old = `01/12/2026;08:00;${plate};Gasolio;400,5;600,00;132,00;IT;Q8 Bologna;7083 5512 3456 7890;X`;
    const again = await send(mgr, 'FUEL', fuelCsv([old]));
    assert.equal(again.status, 409);
    assert.equal(again.json.error, 'NOTHING_NEW');
    const mixed = await send(
      mgr,
      'FUEL',
      fuelCsv([old, `03/12/2026;07:00;${plate};Gasolio;100;150;33;IT;Eni;9999;X`]),
    );
    assert.equal(mixed.status, 201, JSON.stringify(mixed.json));
    assert.equal(mixed.json.imported, 1);
    assert.equal(mixed.json.duplicates, 1);
  });

  test('103: a row error rejects the whole file; another company’s plate is UNKNOWN_VEHICLE', async () => {
    const bPlate = (await h.db.vehicle.findUniqueOrThrow({ where: { id: B.vehicleId } })).plate;
    const before = await h.db.vehicleTx.count({ where: { companyId: A.id } });
    const r = await send(
      mgr,
      'FUEL',
      fuelCsv([
        `04/12/2026;07:00;${plate};Gasolio;100;150;33;IT;Eni;1;X`,
        `04/12/2026;07:00;${bPlate};Gasolio;100;150;33;IT;Eni;1;X`,
      ]),
    );
    assert.equal(r.status, 422);
    assert.equal(r.json.error, 'IMPORT_ERRORS');
    assert.deepEqual(r.json.errors, [{ line: 3, field: 'targa', code: 'UNKNOWN_VEHICLE' }]);
    assert.equal(await h.db.vehicleTx.count({ where: { companyId: A.id } }), before);
    // Липсва колона → 422 и при сухия пуск е в errors.
    const dry = await send(mgr, 'TOLL', 'Data;Targa;Totale\n01/12/2026;X;1\n', '&dryRun=1');
    assert.deepEqual((dry.json as unknown as DryRun).errors, [
      { line: 0, field: 'netto', code: 'MISSING_COLUMN' },
    ]);
    assert.equal((await send(mgr, 'BUS', 'x')).status, 400);
    assert.equal((await send(mgr, 'TOLL', '')).status, 400, 'empty body');
  });

  test('103: tolls; the margin by vehicle counts them; overlap with a manual cost of the same kind', async () => {
    const t = await send(
      mgr,
      'TOLL',
      `Data uscita;Ora uscita;Targa;Imponibile;IVA;Entrata;Uscita;Classe\n02/12/2026;18:40;${plate};45,00;9,90;Bologna;Milano;5\n`,
    );
    assert.equal(t.status, 201, JSON.stringify(t.json));
    const trip = await h.db.trip.create({
      data: {
        companyId: A.id,
        date: new Date('2026-12-02'),
        vehicleId: A.vehicleId,
        status: 'COMPLETED',
        priceCents: 100_000,
      },
    });
    await h.db.tripCost.create({
      data: { companyId: A.id, tripId: trip.id, kind: 'TOLL', amountCents: 4_000 },
    });
    const m = await call(h, 'GET', '/api/v1/reports/margin?from=2026-12-01&to=2026-12-31', {
      cookie: mgr,
    });
    assert.equal(m.status, 200, JSON.stringify(m.json));
    const v = (m.json.byVehicle as Record<string, unknown>[]).find(
      (x) => x.vehicleId === A.vehicleId,
    )!;
    assert.equal(v.fuelCardCents, 60_000 + 1_000 + 15_000);
    assert.equal(v.tollCents, 4_500);
    assert.equal(v.dieselMl, 500_500);
    assert.deepEqual(v.overlap, ['TOLL']);
    // Другата фирма не вижда нищо.
    const mb = await call(h, 'GET', '/api/v1/reports/margin?from=2026-12-01&to=2026-12-31', {
      cookie: mgrB,
    });
    assert.ok(
      (mb.json.byVehicle as { fuelCardCents: number }[]).every((x) => x.fuelCardCents === 0),
    );
  });

  test('103: list of imports and transactions; undo deletes its rows; another company → 404', async () => {
    const list = await call(h, 'GET', '/api/v1/vehicle-tx/imports', { cookie: mgr });
    assert.equal(list.status, 200);
    const imports = list.json.imports as {
      id: string;
      kind: string;
      rows: number;
      netCents: number;
    }[];
    assert.equal(imports.length, 3);
    assert.equal(imports.at(-1)!.netCents, 61_000, 'the sum of its transactions');
    const tx = await call(
      h,
      'GET',
      `/api/v1/vehicle-tx?vehicleId=${A.vehicleId}&from=2026-12-01&to=2026-12-31&kind=FUEL`,
      { cookie: mgr },
    );
    assert.equal(tx.status, 200);
    assert.equal((tx.json.tx as unknown[]).length, 3);
    assert.equal(tx.json.truncated, false);
    const first = imports.at(-1)!;
    assert.equal(
      (await call(h, 'DELETE', `/api/v1/vehicle-tx/imports/${first.id}`, { cookie: mgrB })).status,
      404,
    );
    const del = await call(h, 'DELETE', `/api/v1/vehicle-tx/imports/${first.id}`, { cookie: mgr });
    assert.equal(del.status, 200, JSON.stringify(del.json));
    assert.equal(await h.db.vehicleTx.count({ where: { importId: first.id } }), 0);
    assert.ok(
      await h.db.auditLog.findFirst({
        where: { companyId: A.id, action: 'vehicle_tx.import.delete' },
      }),
    );
  });

  test('103: the excise estimate by quarter, with the rates of the platform; CSV with the notice', async () => {
    await h.db.vehicle.update({
      where: { id: A.vehicleId },
      data: { massKg: 18_000, euroClass: 'EURO6' },
    });
    await h.db.exciseRefundRate.create({
      data: {
        fromDate: new Date('2026-10-01'),
        toDate: new Date('2026-12-31'),
        centsPer1000L: 21_418,
        admProtocol: '00642547/RU',
        publishedOn: new Date('2026-09-30'),
        sourceUrl: 'https://www.adm.gov.it/',
      },
    });
    for (const [date, km] of [
      ['2026-09-30', 100_000],
      ['2026-12-04', 104_000],
    ] as const) {
      await h.db.trip.create({
        data: {
          companyId: A.id,
          date: new Date(date),
          vehicleId: A.vehicleId,
          status: 'COMPLETED',
          odometerStartKm: km - 100,
          odometerEndKm: km,
        },
      });
    }
    const r = await call(h, 'GET', '/api/v1/excise/estimate?year=2026&quarter=4', { cookie: mgr });
    assert.equal(r.status, 200, JSON.stringify(r.json));
    assert.equal(r.json.deadline, '2027-02-01', '31.01.2027 is a Sunday');
    const row = (r.json.rows as Record<string, unknown>[])[0]!;
    assert.equal(row.km, 4_000);
    assert.equal(row.dieselMl, 100_000, 'only the second import is left');
    assert.equal(row.estimateCents, 2_142, '100 l × 214,18 €/1000 l');
    assert.equal(
      (await call(h, 'GET', '/api/v1/excise/estimate?year=2026&quarter=5', { cookie: mgr })).status,
      400,
    );
    const csv = await call(h, 'GET', '/api/v1/excise/estimate?year=2026&quarter=4&format=csv', {
      cookie: mgr,
    });
    assert.equal(csv.status, 200);
    const text = csv.body.toString('utf8');
    assert.match(text, /Stima indicativa, non è una dichiarazione né un consiglio fiscale/);
    assert.match(text, /21,42/);
    assert.match(text, /per la compensazione solo tramite E\.D\.I\. dal 1° ottobre 2026/);
    assert.ok(!text.includes('tracciabilità'));
    assert.match(text, /Scadenza indicativa;2027-02-01/);
    assert.match(text, /il dato da dichiarare è la differenza del contachilometri/);
    assert.equal(
      (await call(h, 'GET', '/api/v1/excise/estimate?year=2026&quarter=4', { cookie: disp }))
        .status,
      403,
    );
  });
});
