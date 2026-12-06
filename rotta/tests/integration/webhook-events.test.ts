import { test, before, after, describe } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { encryptSecret } from '../../src/auth/crypto.js';
import {
  enabled,
  startHarness,
  seedCompany,
  login,
  createTrip,
  type Harness,
  type SeedCompany,
} from './harness.js';
import { disableApi, enableApi } from './api-fixture.js';

/**
 * Събитията на уебхуците (SPEC инв. 105): тригерът в базата пише доставка в същата транзакция като промяната, за
 * всеки активен адрес, абониран за събитието — по всеки път на запис.
 */

const skip = !enabled && 'нужен е TEST_DATABASE_URL към база *_test';
const ALL = ['trip.created', 'trip.status_changed', 'stop.status_changed', 'stop.delayed'];

describe('уебхуци: събитията от тригера (инв. 105)', { skip }, () => {
  let h: Harness;
  let A: SeedCompany;
  let B: SeedCompany;
  let disp = '';
  let dispB = '';
  let all = '';
  let delayedOnly = '';
  let stopped = '';

  const endpoint = async (companyId: string, events: string[], active = true) => {
    const id = randomUUID();
    await h.db.webhookEndpoint.create({
      data: {
        id,
        companyId,
        url: 'https://erp.example.com/h',
        events,
        secretEnc: encryptSecret('whsec_x', h.config.settingsKey, id),
        active,
        ...(active ? {} : { disabledAt: new Date(), disabledReason: 'MANUAL' }),
      },
    });
    return id;
  };
  const of = (endpointId: string) =>
    h.db.webhookDelivery.findMany({ where: { endpointId }, orderBy: { createdAt: 'asc' } });

  before(async () => {
    h = await startHarness();
    A = await seedCompany(h, 'alfa');
    B = await seedCompany(h, 'beta');
    disp = await login(h, A.users.DISPATCHER);
    dispB = await login(h, B.users.DISPATCHER);
    await enableApi(h, A.id, A.users.OWNER.id);
    all = await endpoint(A.id, ALL);
    delayedOnly = await endpoint(A.id, ['stop.delayed']);
    stopped = await endpoint(A.id, ALL, false);
  });
  after(async () => {
    await h?.close();
  });

  test('105: a trip from the office → trip.created for the subscribed active endpoint only, without names', async () => {
    const t = await createTrip(h, disp, A.drivers[0]!.id);
    const d = await of(all);
    assert.equal(d.length, 1);
    assert.equal(d[0]!.eventType, 'trip.created');
    assert.equal(d[0]!.status, 'PENDING');
    assert.deepEqual(d[0]!.data, {
      tripId: t.tripId,
      reference: null,
      date: '2026-12-02',
      status: 'PLANNED',
    });
    assert.equal((await of(delayedOnly)).length, 0);
    assert.equal((await of(stopped)).length, 0);
  });

  test('105: trip status, stop status and a new ETA — one event each; RETURN and other fields none', async () => {
    const t = await createTrip(h, disp, A.drivers[0]!.id);
    const before = (await of(all)).length;
    await h.db.trip.update({ where: { id: t.tripId }, data: { status: 'IN_PROGRESS' } });
    await h.db.trip.update({ where: { id: t.tripId }, data: { notes: 'solo note' } });
    const done = new Date('2026-12-02T09:15:00.000Z');
    const stopId = t.stopIds[1]!;
    await h.db.stop.update({
      where: { id: stopId },
      data: { status: 'DONE', completedAt: done, outcomeCode: 'OK' },
    });
    await h.db.stop.update({ where: { id: stopId }, data: { notes: 'cancello' } });
    const eta = new Date('2026-12-02T11:00:00.000Z');
    await h.db.stop.update({ where: { id: t.stopIds[0]! }, data: { delayEtaAt: eta } });
    await h.db.stop.update({ where: { id: t.stopIds[0]! }, data: { delayEtaAt: eta } });

    const ret = await h.db.stop.create({
      data: {
        companyId: A.id,
        tripId: t.tripId,
        seq: 3,
        kind: 'RETURN',
        name: 'Sede',
        address: 'Via 1',
      },
    });
    await h.db.stop.update({
      where: { id: ret.id },
      data: { status: 'DONE', completedAt: done, delayEtaAt: eta },
    });

    const d = (await of(all)).slice(before);
    assert.deepEqual(
      d.map((x) => x.eventType),
      ['trip.status_changed', 'stop.status_changed', 'stop.delayed'],
    );
    assert.deepEqual(d[0]!.data, {
      tripId: t.tripId,
      reference: null,
      date: '2026-12-02',
      status: 'IN_PROGRESS',
    });
    assert.deepEqual(d[1]!.data, {
      tripId: t.tripId,
      stopId,
      seq: 2,
      kind: 'DELIVERY',
      status: 'DONE',
      completedAt: '2026-12-02T09:15:00.000Z',
      outcomeCode: 'OK',
    });
    assert.deepEqual(d[2]!.data, {
      tripId: t.tripId,
      stopId: t.stopIds[0],
      seq: 1,
      etaAt: '2026-12-02T11:00:00.000Z',
    });
    // Едно събитие — едно id за всички адреси.
    const delayed = await of(delayedOnly);
    assert.equal(delayed.length, 1);
    assert.equal(delayed[0]!.eventId, d[2]!.eventId);
    assert.notEqual(delayed[0]!.id, d[2]!.id);
  });

  test('105: module off and a company without the module → no deliveries; back on → deliveries again', async () => {
    const before = (await of(all)).length;
    await disableApi(h, A.id);
    await createTrip(h, disp, A.drivers[0]!.id);
    assert.equal((await of(all)).length, before);
    await enableApi(h, A.id, A.users.OWNER.id);
    await createTrip(h, disp, A.drivers[0]!.id);
    assert.equal((await of(all)).length, before + 1);

    const bHook = await endpoint(B.id, ALL);
    await createTrip(h, dispB, B.drivers[0]!.id);
    assert.equal((await of(bHook)).length, 0);
  });

  test('105: the event is in the same transaction — a rolled back change leaves no delivery', async () => {
    const before = (await of(all)).length;
    await assert.rejects(
      h.db.$transaction(async (tx) => {
        await tx.trip.create({ data: { companyId: A.id, date: new Date('2026-12-05') } });
        throw new Error('rollback');
      }),
    );
    assert.equal((await of(all)).length, before);
  });
});
