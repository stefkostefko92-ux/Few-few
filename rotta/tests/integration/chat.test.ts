import { test, before, after, describe } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import {
  enabled,
  startHarness,
  seedCompany,
  login,
  call,
  activateDevice,
  createTrip,
  enableTracking,
  type DeviceTokens,
  type Harness,
  type SeedCompany,
} from './harness.js';
import { purgeExpired } from '../../src/services/maintenance.js';

/** Чатът с диспечера (SPEC инв. 51–53). */

const skip = !enabled && 'нужен е TEST_DATABASE_URL към база *_test';

interface Msg {
  id: string;
  body: string;
  fromDriver: boolean;
  createdAt: string;
  readByDriverAt: string | null;
  readByOfficeAt: string | null;
}

describe('чат с диспечера (М5)', { skip }, () => {
  let h: Harness;
  let A: SeedCompany;
  let B: SeedCompany;
  let disp: string;
  let viewer: string;
  let dispB: string;
  let dev: DeviceTokens;
  let driverId: string;

  before(async () => {
    h = await startHarness();
    A = await seedCompany(h, 'alfa');
    B = await seedCompany(h, 'beta');
    disp = await login(h, A.users.DISPATCHER);
    viewer = await login(h, A.users.VIEWER);
    dispB = await login(h, B.users.DISPATCHER);
    driverId = A.drivers[0]!.id;
    dev = await activateDevice(h, disp, driverId);
  });
  after(async () => {
    await h?.close();
  });

  const send = (body: string, opId = randomUUID()) =>
    call(h, 'POST', '/api/driver/v1/sync', {
      bearer: dev.accessToken,
      origin: null,
      body: { ops: [{ opId, type: 'CHAT_SEND', body, sentAt: new Date().toISOString() }] },
    });

  test('52: офисът пише на шофьора — push сигнал, без текста в одита и логовете', async () => {
    const secret = 'Al cancello 3, chiedi di Franco';
    const r = await call(h, 'POST', `/api/v1/chats/${driverId}`, {
      cookie: disp,
      body: { body: secret },
    });
    assert.equal(r.status, 201, JSON.stringify(r.json));
    const job = await h.db.job.findFirst({ where: { kind: 'PUSH_SYNC' }, orderBy: { id: 'desc' } });
    // Съобщението от офиса винаги е известие на телефона: HIGH (инв. 87).
    assert.deepEqual(job?.payload, { driverId, urgent: true });
    const a = await h.db.auditLog.findFirst({ where: { companyId: A.id, action: 'chat.send' } });
    assert.ok(a, 'одит');
    assert.ok(!JSON.stringify(a.meta ?? null).includes('cancello'), 'без текста в одита');
    assert.ok(!h.logs.join('\n').includes('cancello'), 'без текста в логовете');

    const phone = await call(h, 'GET', '/api/driver/v1/chat', { bearer: dev.accessToken });
    assert.equal(phone.status, 200);
    const got = phone.json.messages as Msg[];
    assert.equal(got.at(-1)?.body, secret);
    assert.equal(got.at(-1)?.fromDriver, false);
    const stored = await h.db.message.findFirstOrThrow({ where: { body: secret } });
    assert.ok(stored.readByDriverAt, 'телефонът го прочете');
    assert.ok(
      Math.abs(stored.purgeAt.getTime() - stored.createdAt.getTime() - 90 * 86_400_000) < 1000,
      'изтрива се след 90 дни',
    );
  });

  test('53: шофьорът пише без мрежа — идемпотентно по opId; офисът вижда непрочетено', async () => {
    const opId = randomUUID();
    const first = await send('Arrivo tra 10 minuti', opId);
    assert.equal(first.status, 200);
    const r1 = (first.json.results as { status: string; messageId: string }[])[0];
    assert.equal(r1?.status, 'APPLIED');
    assert.ok(r1?.messageId, 'id-то на съобщението за телефона');
    const again = await send('Arrivo tra 10 minuti', opId);
    const r2 = (again.json.results as { status: string; messageId: string }[])[0];
    assert.equal(r2?.status, 'APPLIED');
    assert.equal(r2?.messageId, r1?.messageId, 'повторът дава същото id');
    assert.equal(
      await h.db.message.count({ where: { body: 'Arrivo tra 10 minuti' } }),
      1,
      'повторът не дублира',
    );

    const list = await call(h, 'GET', '/api/v1/chats', { cookie: disp });
    const row = (list.json.chats as { driverId: string; unread: number }[]).find(
      (c) => c.driverId === driverId,
    );
    assert.equal(row?.unread, 1);

    const asViewer = await call(h, 'GET', `/api/v1/chats/${driverId}`, { cookie: viewer });
    assert.equal(asViewer.status, 200, 'VIEWER чете');
    const thread = await call(h, 'GET', `/api/v1/chats/${driverId}`, { cookie: disp });
    const msgs = thread.json.messages as Msg[];
    assert.deepEqual(
      msgs.map((m) => m.body),
      ['Al cancello 3, chiedi di Franco', 'Arrivo tra 10 minuti'],
    );
    const after = await call(h, 'GET', '/api/v1/chats', { cookie: disp });
    assert.equal(
      (after.json.chats as { driverId: string; unread: number }[]).find(
        (c) => c.driverId === driverId,
      )?.unread,
      0,
      'прочетено от офиса',
    );
  });

  test('51–52: празно, твърде дълго, чужда фирма, неактивен шофьор, VIEWER не пише', async () => {
    const empty = await call(h, 'POST', `/api/v1/chats/${driverId}`, {
      cookie: disp,
      body: { body: '   ' },
    });
    assert.equal(empty.status, 400);
    const long = await call(h, 'POST', `/api/v1/chats/${driverId}`, {
      cookie: disp,
      body: { body: 'x'.repeat(2001) },
    });
    assert.equal(long.status, 400);
    const foreign = await call(h, 'POST', `/api/v1/chats/${driverId}`, {
      cookie: dispB,
      body: { body: 'ciao' },
    });
    assert.equal(foreign.status, 404);
    const foreignRead = await call(h, 'GET', `/api/v1/chats/${driverId}`, { cookie: dispB });
    assert.equal(foreignRead.status, 404);
    const asViewer = await call(h, 'POST', `/api/v1/chats/${driverId}`, {
      cookie: viewer,
      body: { body: 'ciao' },
    });
    assert.equal(asViewer.status, 403);
    const inactive = await h.db.driver.create({
      data: { companyId: A.id, firstName: 'Ex', lastName: 'Autista', active: false },
    });
    const toInactive = await call(h, 'POST', `/api/v1/chats/${inactive.id}`, {
      cookie: disp,
      body: { body: 'ciao' },
    });
    assert.equal(toInactive.status, 404);
    const tooLong = await send('y'.repeat(2001));
    assert.equal(tooLong.status, 400);
  });

  test('53: телефонът вижда само своите съобщения; „after“ дава новите (и повторените — по id)', async () => {
    const other = await activateDevice(h, disp, A.drivers[1]!.id);
    await call(h, 'POST', `/api/v1/chats/${A.drivers[1]!.id}`, {
      cookie: disp,
      body: { body: 'Solo per Autista2' },
    });
    const mine = await call(h, 'GET', '/api/driver/v1/chat', { bearer: dev.accessToken });
    assert.ok(!(mine.json.messages as Msg[]).some((m) => m.body === 'Solo per Autista2'));
    const theirs = await call(h, 'GET', '/api/driver/v1/chat', { bearer: other.accessToken });
    assert.deepEqual(
      (theirs.json.messages as Msg[]).map((m) => m.body),
      ['Solo per Autista2'],
    );
    const last = (mine.json.messages as Msg[]).at(-1)!;
    await call(h, 'POST', `/api/v1/chats/${driverId}`, { cookie: disp, body: { body: 'Nuovo' } });
    const newer = await call(
      h,
      'GET',
      `/api/driver/v1/chat?after=${encodeURIComponent(last.createdAt)}`,
      {
        bearer: dev.accessToken,
      },
    );
    const bodies = (newer.json.messages as Msg[]).map((m) => m.body);
    assert.equal(bodies.at(-1), 'Nuovo');
    assert.ok(!bodies.includes('Solo per Autista2'));
    // Before the cursor and unchanged since: never again.
    const ids = new Set((newer.json.messages as Msg[]).map((m) => m.id));
    for (const m of mine.json.messages as Msg[]) {
      const changed = m.readByOfficeAt !== null && m.readByOfficeAt > last.createdAt;
      if (m.createdAt <= last.createdAt && !changed) assert.ok(!ids.has(m.id), m.body);
    }
  });

  test('53: „прочетено“ от офиса стига до телефона и след курсора; отговорът носи курсора', async () => {
    const sent = await send('Sono al cancello 3');
    assert.equal(sent.status, 200);
    const first = await call(h, 'GET', '/api/driver/v1/chat', { bearer: dev.accessToken });
    const cursor = String(first.json.cursor);
    assert.ok(!Number.isNaN(Date.parse(cursor)), 'курсор ISO');
    assert.ok(Date.parse(cursor) <= Date.now(), 'курсорът е по часа на сървъра');
    const mine = (first.json.messages as Msg[]).find((m) => m.body === 'Sono al cancello 3');
    assert.equal(mine?.readByOfficeAt, null);

    // The office opens the conversation after the phone's pull: the read mark must still reach the phone.
    await new Promise((r) => setTimeout(r, 20));
    await h.db.message.update({
      where: { id: mine!.id },
      data: { readByOfficeAt: new Date(Date.parse(cursor) + 15_000) },
    });
    const next = await call(h, 'GET', `/api/driver/v1/chat?after=${encodeURIComponent(cursor)}`, {
      bearer: dev.accessToken,
    });
    const again = (next.json.messages as Msg[]).find((m) => m.id === mine!.id);
    assert.ok(again?.readByOfficeAt, 'прочетеното се връща с новия час');
  });

  test('51: след 90 дни съобщенията изчезват', async () => {
    await h.db.message.updateMany({
      where: { companyId: A.id },
      data: { purgeAt: new Date(Date.now() - 1000) },
    });
    const out = await purgeExpired(h.db, new Date());
    assert.ok((out.messages ?? 0) > 0);
    assert.equal(await h.db.message.count({ where: { companyId: A.id } }), 0);
  });

  test('54: спирка, променена от офиса, вдига версията на курса и праща сигнал на шофьора', async () => {
    const t = await createTrip(h, disp, driverId);
    const version = async () =>
      (await h.db.trip.findUniqueOrThrow({ where: { id: t.tripId } })).version;
    const pushes = () =>
      h.db.job.count({
        where: { kind: 'PUSH_SYNC', payload: { path: ['driverId'], equals: driverId } },
      });
    const v0 = await version();
    const p0 = await pushes();

    const patched = await call(h, 'PATCH', `/api/v1/stops/${t.stopIds[0]}`, {
      cookie: disp,
      body: { name: 'Cliente spostato' },
    });
    assert.equal(patched.status, 200, JSON.stringify(patched.json));
    assert.equal(await version(), v0 + 1, 'промяната на спирка е промяна на курса за телефона');
    assert.equal(await pushes(), p0 + 1);

    const added = await call(h, 'POST', `/api/v1/trips/${t.tripId}/stops`, {
      cookie: disp,
      body: { kind: 'DELIVERY', name: 'Cliente nuovo', address: 'Via Emilia 1' },
    });
    assert.equal(added.status, 201, JSON.stringify(added.json));
    assert.equal(await version(), v0 + 2);
    assert.equal(await pushes(), p0 + 2);
  });

  test('54: курс, започнат или приключен от самия шофьор, не е промяна за телефона (без версия, без сигнал)', async () => {
    await enableTracking(h, A.id);
    const t = await createTrip(h, disp, driverId, 1);
    const before = await h.db.trip.findUniqueOrThrow({ where: { id: t.tripId } });
    const pushes = () =>
      h.db.job.count({
        where: { kind: 'PUSH_SYNC', payload: { path: ['driverId'], equals: driverId } },
      });
    const p0 = await pushes();
    const start = await call(h, 'POST', '/api/driver/v1/tracking/start', {
      bearer: dev.accessToken,
      origin: null,
      body: { tripId: t.tripId },
    });
    assert.equal(start.status, 200, JSON.stringify(start.json));
    const done = await call(h, 'POST', '/api/driver/v1/sync', {
      bearer: dev.accessToken,
      origin: null,
      body: {
        ops: [
          {
            opId: randomUUID(),
            type: 'STOP_COMPLETE',
            stopId: t.stopIds[0],
            completedAt: new Date().toISOString(),
          },
        ],
      },
    });
    assert.equal(done.status, 200);
    const after = await h.db.trip.findUniqueOrThrow({ where: { id: t.tripId } });
    assert.equal(after.status, 'COMPLETED');
    assert.equal(after.version, before.version, 'версията е за промените на офиса');
    assert.equal(await pushes(), p0);
  });
});
