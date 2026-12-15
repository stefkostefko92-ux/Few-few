import { test, before, after, describe } from 'node:test';
import assert from 'node:assert/strict';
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
import { enablePallets, fillProfile, issued, postVoucher } from './pallet-fixture.js';

/** Палетите на спирката: полетата, върнатите на място и „Pallet da regolare“ (SPEC инв. 100). */

const skip = !enabled && 'нужен е TEST_DATABASE_URL към база *_test';

describe('палетите на спирката (М36)', { skip }, () => {
  let h: Harness;
  let A: SeedCompany;
  let disp = '';

  before(async () => {
    h = await startHarness({}, { now: () => new Date('2026-12-05T10:00:00Z') });
    A = await seedCompany(h, 'alfa');
    await enablePallets(h, A.id);
    disp = await login(h, A.users.DISPATCHER);
  });
  after(async () => {
    await h?.close();
  });

  const voucher = (body: Record<string, unknown>, cookie = disp) => postVoucher(h, cookie, body);
  const profile = () => fillProfile(h, A);

  test('100: the pallet fields of a stop — saved, returned, checked; the commessa carries them to the trip', async () => {
    const bad = [
      { palletType: 'OTHER', palletCount: 3 },
      { palletCount: 3 },
      { palletType: 'EPAL' },
      { palletType: 'EPAL', palletCount: 0 },
      { palletType: 'EPAL', palletCount: 10_001 },
      { palletType: 'EPAL', palletCount: 3, palletsReturned: 1 },
    ];
    for (const extra of bad) {
      const r = await call(h, 'POST', '/api/v1/trips', {
        cookie: disp,
        body: {
          date: '2026-12-05',
          stops: [{ kind: 'DELIVERY', name: 'Bianchi', address: 'Via Emilia 1', ...extra }],
        },
      });
      assert.equal(r.status, 400, JSON.stringify(extra));
    }
    const ok = await call(h, 'POST', '/api/v1/trips', {
      cookie: disp,
      body: {
        date: '2026-12-05',
        stops: [
          {
            kind: 'DELIVERY',
            name: 'Bianchi',
            address: 'Via Emilia 1',
            palletType: 'OTHER',
            palletTypeName: 'Düsseldorfer',
            palletCount: 4,
            palletQuality: 'A',
          },
        ],
      },
    });
    assert.equal(ok.status, 201, JSON.stringify(ok.json));
    const s = (ok.json.trip as { stops: Record<string, unknown>[] }).stops[0]!;
    assert.equal(s.palletTypeName, 'Düsseldorfer');
    assert.equal(s.palletCount, 4);
    assert.equal(s.palletTerms, 'EXCHANGE', 'exchange by default');
    assert.equal(s.palletsReturned, null);

    const customer = await h.db.customer.create({ data: { companyId: A.id, name: 'Bianchi' } });
    const c = await call(h, 'POST', '/api/v1/commesse', {
      cookie: disp,
      body: {
        customerId: customer.id,
        loadDate: '2026-12-05',
        stops: [
          { kind: 'PICKUP', name: 'Magazzino', address: 'Via Po 1' },
          {
            kind: 'DELIVERY',
            name: 'Bianchi',
            address: 'Via Emilia 1',
            palletType: 'EPAL',
            palletCount: 12,
            palletTerms: 'SOLD',
          },
        ],
      },
    });
    assert.equal(c.status, 201, JSON.stringify(c.json));
    const t = await call(h, 'POST', '/api/v1/trips', {
      cookie: disp,
      body: { date: '2026-12-05', commessaIds: [(c.json.commessa as { id: string }).id] },
    });
    assert.equal(t.status, 201, JSON.stringify(t.json));
    const copied = (t.json.trip as { stops: Record<string, unknown>[] }).stops[1]!;
    assert.deepEqual(
      [copied.palletType, copied.palletCount, copied.palletTerms],
      ['EPAL', 12, 'SOLD'],
    );
  });

  test('100: pallets returned on the spot — only on a closed stop with pallets, at most the count', async () => {
    const { stopIds } = await createTrip(h, disp, A.drivers[0]!.id, 2);
    const [plain, stop] = stopIds as [string, string];
    await h.db.stop.update({ where: { id: stop }, data: { palletType: 'EPAL', palletCount: 12 } });
    const put = (id: string, body: unknown, cookie = disp) =>
      call(h, 'PUT', `/api/v1/stops/${id}/pallets`, { cookie, body });
    assert.equal((await put(stop, { palletsReturned: 10 })).json.error, 'STOP_OPEN');
    await h.db.stop.updateMany({
      where: { id: { in: stopIds } },
      data: { status: 'DONE', completedAt: new Date() },
    });
    assert.equal((await put(plain, { palletsReturned: 1 })).json.error, 'NO_PALLETS');
    assert.equal((await put(stop, { palletsReturned: 13 })).status, 400);
    assert.equal((await put(stop, { palletsReturned: 10, x: 1 })).status, 400);
    const viewer = await login(h, A.users.VIEWER);
    assert.equal((await put(stop, { palletsReturned: 10 }, viewer)).status, 403);
    const B = await seedCompany(h, 'beta-ret');
    assert.equal(
      (await put(stop, { palletsReturned: 10 }, await login(h, B.users.DISPATCHER))).status,
      404,
    );
    const r = await put(stop, { palletsReturned: 10 });
    assert.equal(r.status, 200, JSON.stringify(r.json));
    assert.equal((r.json.stop as { palletsReturned: number }).palletsReturned, 10);
    const log = await h.db.auditLog.findFirst({
      where: { companyId: A.id, action: 'stop.pallets.returned' },
    });
    assert.ok(log, 'audited');
  });

  test('100: closed exchange stops with pallets missing and no voucher are to settle; a voucher for the stop takes it off', async () => {
    const { stopIds } = await createTrip(h, disp, A.drivers[0]!.id, 2);
    const stop = stopIds[1]!;
    await h.db.stop.update({
      where: { id: stop },
      data: {
        palletType: 'EPAL',
        palletCount: 12,
        palletTerms: 'EXCHANGE',
        palletsReturned: 9,
        status: 'DONE',
        completedAt: new Date(),
      },
    });
    const list = async () =>
      (
        (await call(h, 'GET', '/api/v1/pallets/to-settle', { cookie: disp })).json.stops as {
          id: string;
          kind: string;
          missing: number;
        }[]
      ).filter((s) => s.id === stop);
    assert.deepEqual(
      (await list()).map((s) => [s.kind, s.missing]),
      [['DELIVERY', 3]],
    );
    await profile();
    const r = await voucher(issued({ stopId: stop, quantity: 3 }));
    assert.equal(r.status, 201, JSON.stringify(r.json));
    assert.deepEqual(await list(), []);
    // Анулираният ваучер не урежда спирката: тя се връща в списъка (ревюто от 06.12.2026).
    const manager = await login(h, A.users.MANAGER);
    const id = (r.json.voucher as { id: string }).id;
    const c = await call(h, 'POST', `/api/v1/pallets/vouchers/${id}/cancel`, {
      cookie: manager,
      body: { reason: 'Quantità sbagliata' },
    });
    assert.equal(c.status, 200, JSON.stringify(c.json));
    assert.deepEqual(
      (await list()).map((s) => s.missing),
      [3],
    );
  });

  test('100: the oldest unsettled stop stays listed behind more than 500 newer settled ones', async () => {
    const { tripId, stopIds } = await createTrip(h, disp, A.drivers[0]!.id, 2);
    const old = stopIds[1]!;
    await h.db.stop.update({
      where: { id: old },
      data: {
        palletType: 'EPAL',
        palletCount: 5,
        palletsReturned: 1,
        status: 'DONE',
        completedAt: new Date('2026-06-01T08:00:00Z'),
      },
    });
    const base = await h.db.stop.findUniqueOrThrow({ where: { id: old } });
    await h.db.stop.createMany({
      data: Array.from({ length: 510 }, (_, i) => ({
        companyId: A.id,
        tripId,
        seq: 100 + i,
        kind: 'DELIVERY' as const,
        name: `Saldato ${i}`,
        address: base.address,
        palletType: 'EPAL' as const,
        palletCount: 4,
        palletTerms: 'EXCHANGE' as const,
        palletsReturned: 4,
        status: 'DONE' as const,
        completedAt: new Date('2026-12-01T08:00:00Z'),
      })),
    });
    // Стойността е към доставката (01.06), не към днес (ал. 6).
    await h.db.palletValue.createMany({
      data: [
        {
          companyId: A.id,
          palletType: 'EPAL',
          valueCents: 1_000,
          publishedOn: new Date('2026-05-15'),
          source: 'EPAL',
        },
        {
          companyId: A.id,
          palletType: 'EPAL',
          valueCents: 1_200,
          publishedOn: new Date('2026-09-15'),
          source: 'EPAL',
        },
      ],
    });
    const r = await call(h, 'GET', '/api/v1/pallets/to-settle', { cookie: disp });
    const rows = r.json.stops as { id: string; indicative: { cents: number } | null }[];
    const ids = rows.map((s) => s.id);
    assert.ok(ids.includes(old), 'the old unsettled stop is still to settle');
    assert.equal(rows.find((s) => s.id === old)?.indicative?.cents, 4_000);
    assert.ok(!ids.some((i) => i !== old && stopIds.includes(i)), 'nothing settled is listed');
  });

  test('100: the editor save checks the pallets like a new stop — 400, never a database error', async () => {
    const { tripId, stopIds } = await createTrip(h, disp, A.drivers[0]!.id, 2);
    const trip = (await call(h, 'GET', `/api/v1/trips/${tripId}`, { cookie: disp })).json.trip as {
      stops: { id: string; seq: number; kind: string; name: string; address: string }[];
    };
    const stops = trip.stops.map(({ id, seq, kind, name, address }) => ({
      id,
      seq,
      kind,
      name,
      address,
    }));
    const save = (extra: Record<string, unknown>, at = 1) =>
      call(h, 'PUT', `/api/v1/trips/${tripId}`, {
        cookie: disp,
        body: {
          date: '2026-12-02',
          stops: stops.map((s, i) => (i === at ? { ...s, ...extra } : s)),
        },
      });
    for (const bad of [
      { palletType: 'EPAL' },
      { palletCount: 3 },
      { palletType: 'OTHER', palletCount: 3 },
      { palletType: 'OTHER', palletTypeName: '  ', palletCount: 3 },
      { palletTerms: 'SOLD' },
    ]) {
      const r = await save(bad);
      assert.equal(r.status, 400, `${JSON.stringify(bad)} → ${r.status}`);
      assert.match(JSON.stringify(r.json), /pallet/i, 'the pallets are what is refused');
    }
    const added = await call(h, 'PUT', `/api/v1/trips/${tripId}`, {
      cookie: disp,
      body: {
        date: '2026-12-02',
        stops: [
          ...stops,
          { seq: 3, kind: 'DELIVERY', name: 'Nuova', address: 'Via Po 2', palletType: 'EPAL' },
        ],
      },
    });
    assert.equal(added.status, 400, 'a new stop is checked too');
    assert.match(JSON.stringify(added.json), /pallet/i);
    const ok = await save({ palletType: 'EPAL', palletCount: 6 });
    assert.equal(ok.status, 200, JSON.stringify(ok.json));
    const s = await h.db.stop.findUniqueOrThrow({ where: { id: stopIds[1]! } });
    assert.equal(s.palletTerms, 'EXCHANGE', 'exchange by default here too');
  });
});
