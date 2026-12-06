import { test, before, after, describe } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { encryptSecret } from '../../src/auth/crypto.js';
import {
  enabled,
  startHarness,
  seedCompany,
  login,
  call,
  type Harness,
  type SeedCompany,
} from './harness.js';
import { api, customerOf, enableApi, insertKey, orderBody, reauth } from './api-fixture.js';

/**
 * Ключ и уебхук за един клиент (SPEC инв. 104–105): виждат само каквото вижда порталът на този клиент (инв. 73) —
 * курсовете, в които е възложител (всички спирки), и спирките, на които е клиент (само тях), без камиона.
 */

const skip = !enabled && 'нужен е TEST_DATABASE_URL към база *_test';
const SCOPES = ['trips:read', 'orders:write', 'pod:read'] as const;

describe('публичното API: ключ и уебхук за един клиент (инв. 104–105)', { skip }, () => {
  let h: Harness;
  let A: SeedCompany;
  let B: SeedCompany;
  let admin = '';
  let mine = '';
  let other = '';
  let foreign = '';
  let key = { id: '', token: '' };
  let own = { tripId: '', stops: [] as string[] };
  let shared = { tripId: '', stops: [] as string[] };
  let hidden = { tripId: '', stops: [] as string[] };

  const trip = async (customerId: string, stopCustomers: (string | null)[]) => {
    const t = await h.db.trip.create({
      data: {
        companyId: A.id,
        date: new Date('2026-12-10T00:00:00Z'),
        reference: `R-${randomUUID().slice(0, 6)}`,
        customerId,
        vehicleId: A.vehicleId,
        stops: {
          create: stopCustomers.map((c, i) => ({
            companyId: A.id,
            seq: i + 1,
            kind: i === 0 ? ('PICKUP' as const) : ('DELIVERY' as const),
            customerId: c,
            name: `Punto ${i + 1}`,
            address: `Via Roma ${i + 1}`,
            city: 'Bologna',
            status: i === 0 ? ('PENDING' as const) : ('DONE' as const),
            completedAt: i === 0 ? null : new Date('2026-12-10T10:00:00Z'),
          })),
        },
      },
      include: { stops: { orderBy: { seq: 'asc' } } },
    });
    return { tripId: t.id, stops: t.stops.map((s) => s.id) };
  };

  before(async () => {
    h = await startHarness();
    A = await seedCompany(h, 'alfa');
    B = await seedCompany(h, 'beta');
    admin = await login(h, A.users.ADMIN);
    await enableApi(h, A.id, A.users.OWNER.id);
    mine = (await customerOf(h, A.id, 'Mio Cliente Srl')).id;
    other = (await customerOf(h, A.id, 'Altro Cliente Srl')).id;
    foreign = (await customerOf(h, B.id, 'Cliente di Beta Srl')).id;
    key = await insertKey(h, A.id, [...SCOPES], { customerId: mine });
    own = await trip(mine, [null, other]);
    shared = await trip(other, [null, mine, other]);
    hidden = await trip(other, [null, other]);
  });
  after(async () => {
    await h?.close();
  });

  test('104: office — a key for one customer of the company; a foreign customer → 404; the list names it', async () => {
    const make = async (customerId: string) =>
      call(h, 'POST', '/api/v1/api-keys', {
        cookie: admin,
        body: {
          name: 'Portale',
          scopes: ['trips:read'],
          customerId,
          ...(await reauth(h, A.users.ADMIN)),
        },
      });
    assert.equal((await make(foreign)).status, 404);
    const ok = await make(mine);
    assert.equal(ok.status, 201, JSON.stringify(ok.json));
    assert.deepEqual((ok.json.key as { customer: unknown }).customer, {
      id: mine,
      name: 'Mio Cliente Srl',
    });
    await insertKey(h, A.id, ['trips:read']);
    const list = await call(h, 'GET', '/api/v1/api-keys', { cookie: admin });
    const keys = list.json.keys as { customer: { id: string } | null }[];
    assert.ok(keys.some((k) => k.customer?.id === mine));
    assert.ok(
      keys.some((k) => k.customer === null),
      'the company-wide keys stay as they are',
    );
  });

  test('104: trips — as the customer’s portal: all stops where it orders, only its own elsewhere; no plate', async () => {
    const r = await api(h, 'GET', '/trips?from=2026-12-10&to=2026-12-10', key.token);
    assert.equal(r.status, 200, JSON.stringify(r.json));
    const trips = r.json.trips as {
      id: string;
      customer: unknown;
      vehiclePlate: unknown;
      stops: { id: string }[];
    }[];
    assert.deepEqual(trips.map((t) => t.id).sort(), [own.tripId, shared.tripId].sort());
    const o = trips.find((t) => t.id === own.tripId)!;
    assert.deepEqual(
      o.stops.map((s) => s.id),
      own.stops,
    );
    assert.deepEqual(o.customer, { id: mine, name: 'Mio Cliente Srl' });
    assert.equal(o.vehiclePlate, null);
    const s = trips.find((t) => t.id === shared.tripId)!;
    assert.deepEqual(
      s.stops.map((x) => x.id),
      [shared.stops[1]],
    );
    assert.equal(s.customer, null, 'the other customer who ordered the trip stays hidden');
    assert.equal((await api(h, 'GET', `/trips/${hidden.tripId}`, key.token)).status, 404);
    const one = await api(h, 'GET', `/trips/${shared.tripId}`, key.token);
    assert.deepEqual(
      (one.json.trip as { stops: { id: string }[] }).stops.map((x) => x.id),
      [shared.stops[1]],
    );
  });

  test('104: POD only for its stops; customers only itself', async () => {
    const pod = (id: string) => api(h, 'GET', `/stops/${id}/pod.pdf`, key.token);
    assert.equal((await pod(shared.stops[1]!)).status, 200);
    assert.equal((await pod(shared.stops[2]!)).status, 404);
    assert.equal((await pod(hidden.stops[1]!)).status, 404);
    assert.equal((await pod(own.stops[1]!)).status, 200, 'it ordered the trip');
    const c = await api(h, 'GET', '/customers', key.token);
    assert.deepEqual(c.json.customers, [
      { id: mine, name: 'Mio Cliente Srl', vatNumber: 'IT01234567890' },
    ]);
  });

  test('104: orders — only for itself (403 CUSTOMER_SCOPE otherwise); another customer’s order → 404; externalId is per customer', async () => {
    const wrong = await api(h, 'POST', '/orders', key.token, orderBody(other));
    assert.equal(wrong.status, 403);
    assert.equal(wrong.json.error, 'CUSTOMER_SCOPE');
    const body = orderBody(mine);
    const stopFor = {
      ...body,
      stops: [{ ...body.stops[0]!, customerId: other }, body.stops[1]!],
    };
    const viaStop = await api(h, 'POST', '/orders', key.token, stopFor);
    assert.equal(viaStop.status, 403, 'a stop for another customer is out of scope too');
    const made = await api(h, 'POST', '/orders', key.token, orderBody(mine, 'MIO-1'));
    assert.equal(made.status, 201, JSON.stringify(made.json));

    const wide = await insertKey(h, A.id, ['orders:write']);
    const theirs = await api(h, 'POST', '/orders', wide.token, orderBody(other, 'ALTRO-1'));
    assert.equal(theirs.status, 201);
    const id = (theirs.json.order as { id: string }).id;
    assert.equal((await api(h, 'GET', `/orders/${id}`, key.token)).status, 404);
    const same = await api(h, 'POST', '/orders', key.token, orderBody(mine, 'ALTRO-1'));
    assert.equal(same.status, 201, 'the two customers number their orders separately');
    assert.notEqual((same.json.order as { id: string }).id, id);
    assert.ok(!JSON.stringify(same.json).includes(id), 'nothing about the other order leaks');
    const again = await api(h, 'POST', '/orders', key.token, orderBody(mine, 'ALTRO-1'));
    assert.equal(again.status, 200);
    assert.equal(again.headers.get('idempotent-replayed'), 'true');
  });

  test('104: a customer key sets no price; its stops get its customer; the office’s stops and notes stay hidden', async () => {
    const priced = await api(h, 'POST', '/orders', key.token, {
      ...orderBody(mine),
      priceCents: 1,
    });
    assert.equal(priced.status, 403);
    assert.equal(priced.json.error, 'CUSTOMER_SCOPE');
    const made = await api(h, 'POST', '/orders', key.token, {
      ...orderBody(mine, 'MIO-NOTE'),
      priceCents: null,
    });
    assert.equal(made.status, 201, JSON.stringify(made.json));
    const id = (made.json.order as { id: string }).id;
    const rows = await h.db.commessaStop.findMany({ where: { commessaId: id } });
    assert.deepEqual(
      rows.map((r) => r.customerId),
      [mine, mine],
      'visible to it even in a trip ordered by someone else',
    );
    await h.db.commessa.update({ where: { id }, data: { notes: 'interna: cliente lento' } });
    await h.db.commessaStop.create({
      data: {
        companyId: A.id,
        commessaId: id,
        seq: 3,
        kind: 'DELIVERY',
        customerId: other,
        name: 'Altro destinatario',
        address: 'Via Altra 9',
        city: 'Parma',
      },
    });
    const got = await api(h, 'GET', `/orders/${id}`, key.token);
    assert.equal(got.status, 200);
    const order = got.json.order as { notes: unknown; stops: { name: string }[] };
    assert.equal(order.notes, null, 'the note belongs to the office');
    assert.deepEqual(
      order.stops.map((x) => x.name),
      ['Magazzino', 'Negozio'],
    );
    assert.ok(!JSON.stringify(got.json).includes('Altro destinatario'));
  });

  test('105: a webhook for one customer gets only the events its portal would show', async () => {
    const id = randomUUID();
    await h.db.webhookEndpoint.create({
      data: {
        id,
        companyId: A.id,
        customerId: mine,
        url: 'https://erp.example.com/h',
        events: ['trip.created', 'stop.status_changed'],
        secretEnc: encryptSecret('whsec_x', h.config.settingsKey, id),
      },
    });
    const ownTrip = await trip(mine, [null, null]);
    const theirTrip = await trip(other, [null, mine, other]);
    const at = (s: string) =>
      h.db.stop.update({ where: { id: s }, data: { status: 'PENDING', completedAt: null } });
    await at(theirTrip.stops[1]!);
    await at(theirTrip.stops[2]!);
    const got = await h.db.webhookDelivery.findMany({ where: { endpointId: id } });
    const seen = got.map((d) => {
      const data = d.data as { tripId: string; stopId?: string };
      return `${d.eventType}:${data.stopId ?? data.tripId}`;
    });
    assert.deepEqual(
      seen.sort(),
      [`stop.status_changed:${theirTrip.stops[1]}`, `trip.created:${ownTrip.tripId}`].sort(),
    );
  });

  test('105: office — a webhook for a customer of another company → 404', async () => {
    const r = await call(h, 'POST', '/api/v1/webhooks', {
      cookie: admin,
      body: {
        url: 'https://erp.example.com/c',
        events: ['trip.created'],
        customerId: foreign,
        ...(await reauth(h, A.users.ADMIN)),
      },
    });
    assert.equal(r.status, 404);
  });
});
