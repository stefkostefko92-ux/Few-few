import { test, before, after, describe } from 'node:test';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import {
  enabled,
  startHarness,
  seedCompany,
  login,
  call,
  createTrip,
  type Harness,
  type SeedCompany,
} from './harness.js';
import type { MailMessage } from '../../src/mail/smtp.js';
import { remindDeadlines } from '../../src/services/deadlines.js';
import { addDays, romeDate } from '../../src/domain/deadlines.js';
import { runPendingJobs } from '../../src/jobs/runner.js';
import { readTarGz } from '../../src/export/tar.js';

/** Сервизът (SPEC инв. 94): сроковете по километри, маржът по камион и износът. */

const skip = !enabled && 'нужен е TEST_DATABASE_URL към база *_test';

describe('сервиз — километри, марж, износ (М31)', { skip }, () => {
  let h: Harness;
  let A: SeedCompany;
  let mgr: string;
  let trailerId: string;
  const today = romeDate(new Date());
  const sent: MailMessage[] = [];
  const send = async (m: MailMessage) => {
    sent.push(m);
    return true;
  };
  const odometer = (km: number | null) =>
    h.db.vehicle.update({ where: { id: A.vehicleId }, data: { odometerKm: km } });
  const deadline = (body: object) => call(h, 'POST', '/api/v1/deadlines', { cookie: mgr, body });

  before(async () => {
    h = await startHarness();
    A = await seedCompany(h, 'kma');
    mgr = await login(h, A.users.MANAGER);
    trailerId = (await h.db.trailer.create({ data: { companyId: A.id, plate: 'XB222CC' } })).id;
  });
  after(async () => {
    await h?.close();
  });

  test('94: TAGLIANDO за камион и ремарке, не за шофьор; километри само за камион', async () => {
    const far = addDays(today, 300);
    const ok = await deadline({
      kind: 'TAGLIANDO',
      vehicleId: A.vehicleId,
      dueOn: far,
      dueKm: 212_400,
    });
    assert.equal(ok.status, 201, JSON.stringify(ok.json));
    assert.equal((await deadline({ kind: 'TAGLIANDO', trailerId, dueOn: far })).status, 201);
    assert.equal(
      (await deadline({ kind: 'TAGLIANDO', driverId: A.drivers[0]!.id, dueOn: far })).json.error,
      'KIND_SUBJECT',
    );
    assert.equal(
      (await deadline({ kind: 'TAGLIANDO', trailerId, dueOn: far, dueKm: 50_000 })).json.error,
      'KM_VEHICLE_ONLY',
    );
    assert.equal(
      (await deadline({ kind: 'PATENTE', driverId: A.drivers[0]!.id, dueOn: far, repeatKm: 1000 }))
        .json.error,
      'KM_VEHICLE_ONLY',
    );
    assert.equal(
      (await deadline({ kind: 'REVISIONE', vehicleId: A.vehicleId, dueOn: far, dueKm: 10_000_000 }))
        .status,
      400,
    );
    await odometer(211_600);
    const items = (await call(h, 'GET', '/api/v1/deadlines', { cookie: mgr })).json.items as {
      kind: string;
      dueKm: number | null;
      kmLeft: number | null;
      subject: { type: string };
    }[];
    const truck = items.find((i) => i.kind === 'TAGLIANDO' && i.subject.type === 'VEHICLE');
    assert.equal(truck?.kmLeft, 800);
    const trailer = items.find((i) => i.kind === 'TAGLIANDO' && i.subject.type === 'TRAILER');
    assert.equal(trailer?.kmLeft, null);
    const sum = await call(h, 'GET', '/api/v1/deadlines/summary', { cookie: mgr });
    assert.deepEqual(sum.json, { overdue: 0, soon: 1 }, 'кое дойде първо — 800 км преди датата');
  });

  test('94: напомнянето по километри — 1000 преди и при достигането, по веднъж, в същото писмо', async () => {
    const d = await h.db.deadline.findFirstOrThrow({
      where: { companyId: A.id, kind: 'TAGLIANDO', vehicleId: A.vehicleId },
    });
    sent.length = 0;
    assert.equal(await remindDeadlines({ db: h.db, send }), 1);
    assert.match(sent[0]!.text, /Tagliando/);
    assert.match(sent[0]!.text, /800 km/);
    assert.equal(
      (await h.db.deadline.findUniqueOrThrow({ where: { id: d.id } })).remindedKmStage,
      1000,
    );
    sent.length = 0;
    assert.equal(await remindDeadlines({ db: h.db, send }), 0, 'същият праг — веднъж');
    await odometer(212_450);
    assert.equal(await remindDeadlines({ db: h.db, send }), 1);
    assert.match(sent[0]!.text, /superati di 50 km/);
    const after = await h.db.deadline.findUniqueOrThrow({ where: { id: d.id } });
    assert.equal(after.remindedKmStage, 0);
    assert.equal(after.remindedStage, null, 'датата е далеч — праговете по дата не се пипат');
    const moved = await call(h, 'PATCH', `/api/v1/deadlines/${d.id}`, {
      cookie: mgr,
      body: { dueKm: 242_000 },
    });
    assert.equal(moved.status, 200, JSON.stringify(moved.json));
    assert.equal(
      (await h.db.deadline.findUniqueOrThrow({ where: { id: d.id } })).remindedKmStage,
      null,
      'нов dueKm нулира праговете',
    );

    // Промяна, докато писмото тръгва: старият праг не се записва върху новия dueKm.
    await odometer(241_500);
    const racing = async (m: MailMessage) => {
      await h.db.deadline.update({ where: { id: d.id }, data: { dueKm: 260_000 } });
      return send(m);
    };
    assert.equal(await remindDeadlines({ db: h.db, send: racing }), 1);
    const raced = await h.db.deadline.findUniqueOrThrow({ where: { id: d.id } });
    assert.equal(raced.dueKm, 260_000);
    assert.equal(raced.remindedKmStage, null, 'новият праг си има свое напомняне');
  });

  test('94: „Fatto“ — км от последното показание; без показание → NO_ODOMETER; без повторение → NOT_REPEATING', async () => {
    const d = await h.db.deadline.findFirstOrThrow({
      where: { companyId: A.id, kind: 'TAGLIANDO', vehicleId: A.vehicleId },
    });
    const done = (id: string) => call(h, 'POST', `/api/v1/deadlines/${id}/done`, { cookie: mgr });
    assert.equal((await done(d.id)).json.error, 'NOT_REPEATING');
    await call(h, 'PATCH', `/api/v1/deadlines/${d.id}`, {
      cookie: mgr,
      body: { repeatKm: 30_000, repeatDays: 365 },
    });
    await odometer(null);
    assert.equal((await done(d.id)).json.error, 'NO_ODOMETER');
    await odometer(212_450);
    await h.db.deadline.update({
      where: { id: d.id },
      data: { remindedStage: 30, remindedKmStage: 0 },
    });
    const r = await done(d.id);
    assert.equal(r.status, 200, JSON.stringify(r.json));
    assert.deepEqual(r.json, { dueOn: addDays(today, 365), dueKm: 242_450 });
    const row = await h.db.deadline.findUniqueOrThrow({ where: { id: d.id } });
    assert.equal(row.dueKm, 242_450);
    assert.equal(row.remindedStage, null);
    assert.equal(row.remindedKmStage, null);

    // Еднократен праг по км (без repeatKm): „Fatto“ го приключва, вместо да остане просрочен завинаги.
    await call(h, 'PATCH', `/api/v1/deadlines/${d.id}`, {
      cookie: mgr,
      body: { repeatKm: null, dueKm: 200_000 },
    });
    const once = await done(d.id);
    assert.equal(once.status, 200, JSON.stringify(once.json));
    assert.deepEqual(once.json, { dueOn: addDays(today, 365), dueKm: null });
    const after = await h.db.deadline.findUniqueOrThrow({ where: { id: d.id } });
    assert.equal(after.dueKm, null);
    assert.equal(after.remindedKmStage, null);
  });

  test('94: маржът по камион — курсовете, сервизът в периода; ремаркетата отделно; CSV-то същото', async () => {
    const disp = await login(h, A.users.DISPATCHER);
    const t1 = await createTrip(h, disp, A.drivers[0]!.id);
    const t2 = await createTrip(h, disp, A.drivers[1]!.id);
    await h.db.trip.update({
      where: { id: t1.tripId },
      data: { vehicleId: A.vehicleId, priceCents: 90_000 },
    });
    await h.db.trip.update({ where: { id: t2.tripId }, data: { priceCents: 10_000 } });
    await h.db.tripCost.create({
      data: { companyId: A.id, tripId: t1.tripId, kind: 'FUEL', amountCents: 30_000 },
    });
    const other = await h.db.vehicle.create({ data: { companyId: A.id, plate: 'GG777HH' } });
    const rec = (data: {
      vehicleId?: string;
      trailerId?: string;
      performedOn: Date;
      costCents: number;
    }) =>
      h.db.maintenanceRecord.create({
        data: { companyId: A.id, kind: 'RIPARAZIONE', description: 'x', ...data },
      });
    await rec({ vehicleId: A.vehicleId, performedOn: new Date('2026-12-01'), costCents: 20_000 });
    await rec({ vehicleId: A.vehicleId, performedOn: new Date('2026-11-30'), costCents: 99_000 });
    await rec({ vehicleId: other.id, performedOn: new Date('2026-12-02'), costCents: 5_000 });
    await rec({ trailerId, performedOn: new Date('2026-12-02'), costCents: 3_000 });
    const q = '/api/v1/reports/margin?from=2026-12-01&to=2026-12-31';
    const r = await call(h, 'GET', q, { cookie: mgr });
    assert.equal(r.status, 200, JSON.stringify(r.json));
    const by = r.json.byVehicle as {
      vehicleId: string | null;
      plate: string;
      trips: number;
      maintenanceCents: number;
      marginCents: number;
    }[];
    assert.deepEqual(
      by.map((v) => [v.plate, v.trips, v.maintenanceCents, v.marginCents]),
      [
        ['FXKMA1', 1, 20_000, 40_000],
        ['—', 1, 0, 10_000],
        ['GG777HH', 0, 5_000, -5_000],
      ],
      'записът от ноември не влиза',
    );
    assert.deepEqual(r.json.trailers, [{ trailerId, plate: 'XB222CC', maintenanceCents: 3_000 }]);
    assert.equal(
      (r.json.totals as { marginCents: number }).marginCents,
      70_000,
      'по курс — без сервиза',
    );
    const csv = await call(h, 'GET', `${q}&format=csv`, { cookie: mgr });
    assert.match(csv.body.toString('utf8'), /^\uFEFFData;Riferimento;Cliente;Ricavo;/);
    assert.ok(!csv.body.toString('utf8').includes('GG777HH'), 'CSV-то е по курс');
  });

  test('94: износът по Data Act съдържа записите и снимките', async () => {
    const created = await call(h, 'POST', '/api/v1/maintenance', {
      cookie: mgr,
      body: {
        vehicleId: A.vehicleId,
        kind: 'FRENI',
        performedOn: today,
        description: 'Pastiglie anteriori',
      },
    });
    const id = (created.json.item as { id: string }).id;
    const raw = await sharp({ create: { width: 8, height: 8, channels: 3, background: '#f00' } })
      .jpeg()
      .toBuffer();
    const p = await call(h, 'POST', `/api/v1/maintenance/${id}/photos`, {
      cookie: mgr,
      raw,
      type: 'image/jpeg',
    });
    assert.equal(p.status, 201);
    const owner = await login(h, A.users.OWNER);
    const ex = await call(h, 'POST', '/api/v1/exports', { cookie: owner, body: {} });
    await runPendingJobs({ db: h.db, config: h.config });
    const st = await call(h, 'GET', `/api/v1/exports/${String(ex.json.id)}`, { cookie: owner });
    const dl = await call(h, 'POST', `/api/v1/exports/${String(ex.json.id)}/download`, {
      cookie: owner,
      body: { token: String(st.json.downloadToken) },
    });
    const files = readTarGz(dl.body);
    const data = JSON.parse(files.find((f) => f.name === 'data.json')!.data.toString('utf8')) as {
      maintenanceRecords: { id: string }[];
    };
    assert.ok(data.maintenanceRecords.some((m) => m.id === id));
    assert.ok(
      files.some((f) => f.name === `files/${String(p.json.id)}.webp`),
      'снимката',
    );
  });
});
