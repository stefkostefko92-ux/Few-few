import { test, before, after, describe } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import sharp from 'sharp';
import {
  enabled,
  startHarness,
  seedCompany,
  login,
  call,
  activateDevice,
  createTrip,
  type Harness,
  type SeedCompany,
} from './harness.js';

/**
 * Инв. 23: снимката от телефона носи своя идентификатор (`clientId`). Повторена заявка (OkHttp повтаря след
 * прекъсната връзка, телефонът — на следващия кръг) не създава втори файл, а връща първия.
 */
const skip = !enabled && 'нужен е TEST_DATABASE_URL към база *_test';

describe('снимка от телефона — повторената заявка не я дублира', { skip }, () => {
  let h: Harness;
  let A: SeedCompany;
  let dispA: string;

  before(async () => {
    h = await startHarness();
    A = await seedCompany(h, 'alfa');
    dispA = await login(h, A.users.DISPATCHER);
  });
  after(async () => {
    await h?.close();
  });

  test('23: същият clientId от същото устройство → същият файл; без clientId — както досега', async () => {
    const d = await activateDevice(h, dispA, A.drivers[0]!.id);
    const t = await createTrip(h, dispA, A.drivers[0]!.id);
    const jpeg = await sharp({ create: { width: 32, height: 24, channels: 3, background: '#3a3' } })
      .jpeg()
      .toBuffer();
    const clientId = randomUUID();
    const up = (q: string) =>
      call(h, 'POST', `/api/driver/v1/attachments?stopId=${t.stopIds[0]}&kind=PHOTO${q}`, {
        bearer: d.accessToken,
        raw: jpeg,
        type: 'image/jpeg',
      });
    const first = await up(`&clientId=${clientId}`);
    assert.equal(first.status, 201);
    const again = await up(`&clientId=${clientId}`);
    assert.equal(again.status, 200, 'повторът е успех, не грешка');
    assert.equal(again.json.id, first.json.id);
    // Две паралелни заявки с нов clientId: една снимка.
    const raced = randomUUID();
    const both = await Promise.all([up(`&clientId=${raced}`), up(`&clientId=${raced}`)]);
    assert.deepEqual(both.map((r) => r.status).sort(), [200, 201]);
    assert.equal(both[0]!.json.id, both[1]!.json.id);
    assert.equal((await up('')).status, 201);
    assert.equal(
      await h.db.attachment.count({ where: { stopId: t.stopIds[0]! } }),
      3,
      'clientId ×2 + raced + без clientId',
    );
    assert.equal((await up('&clientId=not-a-uuid')).status, 400);
  });

  test('23: clientId е на устройството — друго устройство със същия получава свой файл', async () => {
    const d1 = await activateDevice(h, dispA, A.drivers[1]!.id);
    const t = await createTrip(h, dispA, A.drivers[1]!.id);
    const jpeg = await sharp({ create: { width: 16, height: 16, channels: 3, background: '#33a' } })
      .jpeg()
      .toBuffer();
    const clientId = randomUUID();
    const send = (bearer: string) =>
      call(
        h,
        'POST',
        `/api/driver/v1/attachments?stopId=${t.stopIds[0]}&kind=SCAN&clientId=${clientId}`,
        {
          bearer,
          raw: jpeg,
          type: 'image/jpeg',
        },
      );
    assert.equal((await send(d1.accessToken)).status, 201);
    const d2 = await activateDevice(h, dispA, A.drivers[1]!.id);
    assert.equal((await send(d2.accessToken)).status, 201);
  });
});
