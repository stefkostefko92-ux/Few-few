import { test, before, after, describe } from 'node:test';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import {
  enabled,
  startHarness,
  seedCompany,
  login,
  call,
  type Harness,
  type SeedCompany,
} from './harness.js';
import { storeImage } from '../../src/services/attachments.js';

/** Данните на превозвача и товарителницата/CMR с данните за eFTI (SPEC инв. 70). */

const skip = !enabled && 'нужен е TEST_DATABASE_URL към база *_test';

describe('документи (М11)', { skip }, () => {
  let h: Harness;
  let A: SeedCompany;
  let B: SeedCompany;
  let tripId = '';
  let pickupId = '';
  let deliveryId = '';

  before(async () => {
    h = await startHarness();
    A = await seedCompany(h, 'alfa');
    B = await seedCompany(h, 'beta');
    const disp = await login(h, A.users.DISPATCHER);
    const r = await call(h, 'POST', '/api/v1/trips', {
      cookie: disp,
      body: {
        date: '2026-12-02',
        reference: 'BO-77',
        vehicleId: A.vehicleId,
        stops: [
          {
            kind: 'PICKUP',
            name: 'Ceramiche Sassuolo',
            address: 'Via Radici 5',
            city: 'Sassuolo',
            postalCode: '41049',
            province: 'MO',
          },
          {
            kind: 'DELIVERY',
            name: 'Entrepôt Lyon',
            address: 'Rue de la République 1',
            city: 'Lyon',
            postalCode: '69001',
            country: 'FR',
            goodsDescription: 'Piastrelle in ceramica',
            packaging: 'Pallet',
            dangerousGoods: null,
            packageCount: 12,
            grossWeightGrams: 8_450_500,
            expectedCents: 12_000,
          },
        ],
      },
    });
    assert.equal(r.status, 201, JSON.stringify(r.json));
    const trip = r.json.trip as { id: string; stops: { id: string }[] };
    tripId = trip.id;
    [pickupId, deliveryId] = trip.stops.map((s) => s.id) as [string, string];
  });
  after(async () => {
    await h?.close();
  });

  test('70: данните на превозвача — ADMIN пише, VIEWER чете; непознато поле → 400', async () => {
    const admin = await login(h, A.users.ADMIN);
    const viewer = await login(h, A.users.VIEWER);
    const body = {
      legalName: 'Trasporti Alfa S.r.l.',
      taxCode: '01234567897',
      address: 'Via Emilia 10',
      postalCode: '40100',
      city: 'Bologna',
      province: 'bo',
      country: 'it',
      phone: '+39 051 000000',
      email: 'ufficio@alfa.test',
      pec: 'alfa@pec.test',
      alboNumber: 'BO/1234567/A',
    };
    const mgr = await login(h, A.users.MANAGER);
    assert.equal(
      (await call(h, 'PUT', '/api/v1/company-profile', { cookie: mgr, body })).status,
      403,
    );
    assert.equal(
      (
        await call(h, 'PUT', '/api/v1/company-profile', {
          cookie: admin,
          body: { ...body, vatNumber: 'IT1' },
        })
      ).status,
      400,
      'ДДС номерът не се пише оттук',
    );
    assert.equal(
      (
        await call(h, 'PUT', '/api/v1/company-profile', {
          cookie: admin,
          body: { ...body, taxCode: 'x' },
        })
      ).status,
      400,
    );
    // Контролни знаци: всички полета с грешка наведнъж, за да ги оцвети уебът (инв. 70).
    const wrong = await call(h, 'PUT', '/api/v1/company-profile', {
      cookie: admin,
      body: {
        ...body,
        taxCode: '0202020202',
        province: 'Milano',
        postalCode: '2009',
        iban: 'IT02 0202 0202 0202 0202 0',
      },
    });
    assert.equal(wrong.status, 400);
    assert.deepEqual(
      [...new Set((wrong.json.issues as string[]).map((i) => i.split(':')[0]))].sort(),
      ['iban', 'postalCode', 'province', 'taxCode'],
    );
    assert.equal(
      (
        await call(h, 'PUT', '/api/v1/company-profile', {
          cookie: admin,
          body: { ...body, iban: 'IT60 X054 2811 1010 0000 0123 456' },
        })
      ).status,
      200,
      'IBAN с интервали е валиден',
    );
    const ok = await call(h, 'PUT', '/api/v1/company-profile', { cookie: admin, body });
    assert.equal(ok.status, 200, JSON.stringify(ok.json));
    const got = await call(h, 'GET', '/api/v1/company-profile', { cookie: viewer });
    const p = got.json.profile as Record<string, unknown>;
    assert.equal(p.province, 'BO');
    assert.equal(p.country, 'IT');
    assert.equal(p.name, 'Trasporti alfa');
    assert.equal(p.iban, 'IT60X0542811101000000123456', 'IBAN без интервалите');
    // Два успешни записа (IBAN-ът и целият профил); отказаните не пишат в одита.
    assert.equal(
      await h.db.auditLog.count({ where: { companyId: A.id, action: 'company.profile' } }),
      2,
    );
  });

  test('70: PDF — три оригинала, CMR при различни държави, подписът на получателя', async () => {
    const png = await sharp({
      create: { width: 300, height: 120, channels: 3, background: '#ffffff' },
    })
      .png()
      .toBuffer();
    await storeImage(h.db, h.config, {
      companyId: A.id,
      stopId: deliveryId,
      kind: 'SIGNATURE',
      raw: png,
      createdByUserId: null,
    });
    const viewer = await login(h, A.users.VIEWER);
    const r = await call(h, 'GET', `/api/v1/stops/${deliveryId}/consignment.pdf`, {
      cookie: viewer,
    });
    assert.equal(r.status, 200, r.body.toString('utf8').slice(0, 200));
    assert.match(r.headers.get('content-type') ?? '', /application\/pdf/);
    assert.equal(r.body.subarray(0, 5).toString(), '%PDF-');
    assert.equal((r.body.toString('latin1').match(/\/Type \/Page\b/g) ?? []).length, 3);
    assert.equal(r.headers.get('cache-control'), 'private, no-store');

    const pick = await call(h, 'GET', `/api/v1/stops/${pickupId}/consignment.pdf`, {
      cookie: viewer,
    });
    assert.equal(pick.status, 409);
    assert.equal(pick.json.error, 'NOT_DELIVERY');
    const other = await call(h, 'GET', `/api/v1/stops/${deliveryId}/consignment.pdf`, {
      cookie: await login(h, B.users.OWNER),
    });
    assert.equal(other.status, 404, 'чужда фирма');
  });

  test('75: картата на деня — координатите на адресите, без шофьора; таблото остава без координати', async () => {
    const viewer = await login(h, A.users.VIEWER);
    await h.db.stop.update({ where: { id: deliveryId }, data: { lat: 45.764, lng: 4.8357 } });
    const r = await call(h, 'GET', '/api/v1/map?date=2026-12-02', { cookie: viewer });
    assert.equal(r.status, 200, JSON.stringify(r.json));
    const stops = (r.json.trips as { stops: { id: string; lat: number | null }[] }[])[0]!.stops;
    assert.deepEqual(
      stops.map((s) => [s.id, s.lat]),
      [
        [pickupId, null],
        [deliveryId, 45.764],
      ],
    );
    assert.ok(!/driver|position|priceCents/i.test(r.body.toString('utf8')));
    assert.equal((await call(h, 'GET', '/api/v1/map?date=x', { cookie: viewer })).status, 400);
    const other = await call(h, 'GET', '/api/v1/map?date=2026-12-02', {
      cookie: await login(h, B.users.OWNER),
    });
    assert.deepEqual(other.json.trips, []);
  });

  test('70: JSON за eFTI платформа — данните по CMR, без шофьора; казва, че не е сертифициран', async () => {
    const disp = await login(h, A.users.DISPATCHER);
    await h.db.trip.update({ where: { id: tripId }, data: { driverId: A.drivers[0]!.id } });
    const r = await call(h, 'GET', `/api/v1/trips/${tripId}/consignments.json`, { cookie: disp });
    assert.equal(r.status, 200, JSON.stringify(r.json));
    assert.match(r.headers.get('content-disposition') ?? '', /attachment; filename="rotta-/);
    assert.equal(r.json.schema, 'rotta.consignments/1');
    assert.match(String(r.json.notice), /eFTI/);
    const list = r.json.consignments as {
      form: string;
      reference: string;
      cashOnDelivery: { amountCents: number; currency: string } | null;
      goods: { grossWeightKg: number };
      vehicle: string;
      carrier: { name: string; alboNumber: string };
      signatures: { consignee: { sha256: string } | null };
      missing: string[];
    }[];
    assert.equal(list.length, 1, 'само доставките');
    const c = list[0]!;
    assert.equal(c.form, 'CMR');
    assert.equal(c.reference, 'BO-77/2');
    assert.deepEqual(c.cashOnDelivery, { amountCents: 12_000, currency: 'EUR' });
    assert.equal(c.goods.grossWeightKg, 8450.5);
    assert.equal(c.vehicle, `FXALFA1`);
    assert.equal(c.carrier.name, 'Trasporti Alfa S.r.l.');
    assert.equal(c.carrier.alboNumber, 'BO/1234567/A');
    assert.match(c.signatures.consignee?.sha256 ?? '', /^[0-9a-f]{64}$/);
    assert.deepEqual(c.missing, []);
    assert.ok(!r.body.toString('utf8').includes('Autista1'), 'без името на шофьора');

    const other = await call(h, 'GET', `/api/v1/trips/${tripId}/consignments.json`, {
      cookie: await login(h, B.users.OWNER),
    });
    assert.equal(other.status, 404);
  });
});
