import { test, before, after, describe } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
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
import { addDays, romeDate } from '../../src/domain/deadlines.js';
import { filePath } from '../../src/services/attachments.js';

/** Сервизът (SPEC инв. 94): записите, ролите, сигналът на шофьора и снимките. */

const skip = !enabled && 'нужен е TEST_DATABASE_URL към база *_test';

describe('сервиз — записи и снимки (М31)', { skip }, () => {
  let h: Harness;
  let A: SeedCompany;
  let B: SeedCompany;
  let mgr: string;
  let trailerId: string;
  const today = romeDate(new Date());
  const add = (body: object, cookie = mgr) =>
    call(h, 'POST', '/api/v1/maintenance', { cookie, body });
  const photo = () =>
    sharp({ create: { width: 12, height: 12, channels: 3, background: '#357' } })
      .jpeg()
      .toBuffer();

  before(async () => {
    h = await startHarness();
    A = await seedCompany(h, 'manua');
    B = await seedCompany(h, 'manub');
    mgr = await login(h, A.users.MANAGER);
    trailerId = (await h.db.trailer.create({ data: { companyId: A.id, plate: 'XA111BB' } })).id;
  });
  after(async () => {
    await h?.close();
  });

  test('94: MANAGER пише и чете, DISPATCHER не; един субект от същата фирма; датата и км', async () => {
    const disp = await login(h, A.users.DISPATCHER);
    const body = {
      vehicleId: A.vehicleId,
      kind: 'TAGLIANDO',
      performedOn: today,
      description: 'Tagliando 30.000 km, filtri e olio',
      workshop: 'Officina Rossi',
      costCents: 48_000,
      odometerKm: 182_400,
    };
    assert.equal((await add(body, disp)).status, 403);
    assert.equal(
      (await call(h, 'GET', '/api/v1/maintenance', { cookie: disp })).status,
      403,
      'сумите са за MANAGER+',
    );
    const ok = await add(body);
    assert.equal(ok.status, 201, JSON.stringify(ok.json));
    const id = (ok.json.item as { id: string }).id;
    assert.equal((await add({ ...body, trailerId })).status, 400, 'точно един субект — не и двата');
    const { vehicleId: _v, ...none } = body;
    assert.equal((await add(none)).status, 400, 'и не без субект');
    assert.equal((await add({ ...body, vehicleId: B.vehicleId })).status, 404, 'чужд камион');
    assert.equal(
      (await add({ ...body, performedOn: addDays(today, 1) })).json.error,
      'FUTURE_DATE',
    );
    const { vehicleId: _w, ...noVehicle } = body;
    assert.equal(
      (await add({ ...noVehicle, trailerId, kind: 'GOMME' })).json.error,
      'KM_VEHICLE_ONLY',
    );
    assert.equal(
      (await add({ ...body, description: '' })).status,
      400,
      'описанието е задължително',
    );
    assert.equal((await add({ ...body, costCents: 5_000_001 })).status, 400, 'таван 50 000 €');
    assert.equal((await add({ ...body, driverId: A.drivers[0]!.id })).status, 400, 'без шофьор');
    const trailerRec = await add({
      trailerId,
      kind: 'GOMME',
      performedOn: addDays(today, -3),
      description: 'Due pneumatici asse 2',
    });
    assert.equal(trailerRec.status, 201, JSON.stringify(trailerRec.json));

    const vehicle = await h.db.vehicle.findUniqueOrThrow({ where: { id: A.vehicleId } });
    assert.equal(vehicle.odometerKm, null, 'показанието е от курсовете, не от сервиза');

    const list = async (q: string, cookie = mgr) =>
      (await call(h, 'GET', `/api/v1/maintenance${q}`, { cookie })).json.items as {
        id: string;
        kind: string;
        subject: { type: string; plate: string };
        costCents: number | null;
        photos: string[];
      }[];
    assert.deepEqual(
      (await list('')).map((i) => [i.kind, i.subject.type, i.subject.plate]),
      [
        ['TAGLIANDO', 'VEHICLE', 'FXMANUA1'],
        ['GOMME', 'TRAILER', 'XA111BB'],
      ],
      'най-новите първи',
    );
    assert.equal((await list(`?vehicleId=${A.vehicleId}`)).length, 1);
    assert.equal((await list(`?trailerId=${trailerId}`)).length, 1);
    assert.equal((await list(`?from=${today}&to=${today}`)).length, 1, 'периодът');
    assert.equal(
      (await list('', await login(h, B.users.MANAGER))).length,
      0,
      'нищо от друга фирма',
    );

    const patch = (b: object) =>
      call(h, 'PATCH', `/api/v1/maintenance/${id}`, { cookie: mgr, body: b });
    assert.equal((await patch({ costCents: 51_000, workshop: null })).status, 200);
    assert.equal((await patch({ vehicleId: A.vehicleId })).status, 400, 'субектът не се сменя');
    assert.equal((await patch({ performedOn: addDays(today, 2) })).json.error, 'FUTURE_DATE');
    const row = await h.db.maintenanceRecord.findUniqueOrThrow({ where: { id } });
    assert.equal(row.costCents, 51_000);
    assert.equal(row.workshop, null);

    const audits = await h.db.auditLog.findMany({
      where: { companyId: A.id, action: { startsWith: 'maintenance.' } },
    });
    assert.deepEqual(audits.map((a) => a.action).sort(), [
      'maintenance.create',
      'maintenance.create',
      'maintenance.update',
    ]);
    const meta = JSON.stringify(audits.map((a) => a.meta));
    assert.ok(!meta.includes('Tagliando 30') && !meta.includes('48000'), 'без описание и сума');
  });

  test('94: от сигнала — само проверката, един запис на сигнал, сигналът остава отворен', async () => {
    const disp = await login(h, A.users.DISPATCHER);
    const t = await createTrip(h, disp, A.drivers[0]!.id);
    await h.db.trip.update({ where: { id: t.tripId }, data: { vehicleId: A.vehicleId } });
    const report = (
      kind: 'CHECKLIST' | 'DELAY',
      companyId = A.id,
      tripId = t.tripId,
      driverId = A.drivers[0]!.id,
    ) =>
      h.db.report.create({
        data: {
          companyId,
          driverId,
          tripId,
          kind,
          sourceKey: `${kind}:${Math.random()}`,
          meta: {},
          reportedAt: new Date(),
        },
      });
    const check = await report('CHECKLIST');
    const delay = await report('DELAY');
    const tB = await createTrip(h, await login(h, B.users.DISPATCHER), B.drivers[0]!.id);
    const foreign = await report('CHECKLIST', B.id, tB.tripId, B.drivers[0]!.id);
    const body = (reportId: string) => ({
      vehicleId: A.vehicleId,
      kind: 'RIPARAZIONE',
      performedOn: today,
      description: 'Luce di posizione posteriore',
      reportId,
    });
    assert.equal((await add(body(delay.id))).json.error, 'REPORT_KIND');
    assert.equal((await add(body(foreign.id))).status, 404);
    const ok = await add(body(check.id));
    assert.equal(ok.status, 201, JSON.stringify(ok.json));
    assert.equal((await add(body(check.id))).json.error, 'REPORT_LINKED');
    const after = await h.db.report.findUniqueOrThrow({ where: { id: check.id } });
    assert.equal(after.takenAt, null, 'записът не поема сигнала');
    const reports = await call(h, 'GET', '/api/v1/reports?status=open', { cookie: disp });
    const mine = (
      reports.json.reports as {
        id: string;
        maintenanceId: string | null;
        trip: { vehicle: { id: string; plate: string } | null };
      }[]
    ).find((r) => r.id === check.id);
    assert.equal(mine?.maintenanceId, (ok.json.item as { id: string }).id);
    assert.equal(mine?.trip.vehicle?.id, A.vehicleId, 'камионът на курса за „Crea intervento“');
    const recId = (ok.json.item as { id: string }).id;
    assert.equal(
      (
        await call(h, 'PATCH', `/api/v1/maintenance/${recId}`, {
          cookie: mgr,
          body: { reportId: null },
        })
      ).status,
      400,
      'сигналът не се сменя',
    );
  });

  test('94: снимки — до 5, WebP без EXIF, само през записа; триенето трие и файла', async () => {
    const rec = await add({
      vehicleId: A.vehicleId,
      kind: 'SINISTRO',
      performedOn: today,
      description: 'Specchietto destro',
    });
    const id = (rec.json.item as { id: string }).id;
    const up = (cookie = mgr) =>
      photo().then((raw) =>
        call(h, 'POST', `/api/v1/maintenance/${id}/photos`, { cookie, raw, type: 'image/jpeg' }),
      );
    assert.equal((await up(await login(h, A.users.DISPATCHER))).status, 403);
    const ids: string[] = [];
    for (let i = 0; i < 5; i++) {
      const r = await up();
      assert.equal(r.status, 201, JSON.stringify(r.json));
      ids.push(String(r.json.id));
    }
    assert.equal((await up()).json.error, 'TOO_MANY_PHOTOS');
    const got = await call(h, 'GET', `/api/v1/maintenance/${id}/photos/${ids[0]}`, { cookie: mgr });
    assert.equal(got.status, 200);
    assert.equal((await sharp(got.body).metadata()).format, 'webp');
    assert.equal(
      (await call(h, 'GET', `/api/v1/attachments/${ids[0]}`, { cookie: mgr })).status,
      404,
      'не през общия път за файлове',
    );
    const mgrB = await login(h, B.users.MANAGER);
    assert.equal(
      (await call(h, 'GET', `/api/v1/maintenance/${id}/photos/${ids[0]}`, { cookie: mgrB })).status,
      404,
    );
    const list = await call(h, 'GET', `/api/v1/maintenance?vehicleId=${A.vehicleId}`, {
      cookie: mgr,
    });
    const item = (list.json.items as { id: string; photos: string[] }[]).find((x) => x.id === id);
    assert.deepEqual(item?.photos.slice().sort(), ids.slice().sort());

    const path = (p: string) => filePath(h.config.mediaDir, A.id, p);
    assert.ok(existsSync(path(ids[0]!)));
    const del = await call(h, 'DELETE', `/api/v1/maintenance/${id}/photos/${ids[0]}`, {
      cookie: mgr,
    });
    assert.equal(del.status, 200);
    assert.ok(!existsSync(path(ids[0]!)), 'файлът е изтрит');
    assert.equal(
      (await call(h, 'DELETE', `/api/v1/maintenance/${id}`, { cookie: mgr })).status,
      200,
    );
    for (const p of ids) assert.ok(!existsSync(path(p)), `файлът ${p} е изтрит със записа`);
    assert.equal(await h.db.attachment.count({ where: { id: { in: ids } } }), 0);
    const actions = (
      await h.db.auditLog.findMany({ where: { companyId: A.id, entityId: id } })
    ).map((a) => a.action);
    assert.ok(actions.includes('maintenance.photo.add'));
    assert.ok(actions.includes('maintenance.delete'));
  });
});
