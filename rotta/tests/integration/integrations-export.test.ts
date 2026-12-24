import { test, before, after, describe } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { encryptSecret } from '../../src/auth/crypto.js';
import { enabled, startHarness, seedCompany, login, type Harness } from './harness.js';
import { enableApi, insertKey } from './api-fixture.js';
import { exportData } from './export-fixture.js';

/**
 * Износът по Data Act (SPEC инв. 27, 67, 104–105): ключовете и адресите без тайните, а изпращанията на уебхуците
 * за 30-те дни, в които се пазят, със събитието, съдържанието и резултата (чл. 2, т. 38 Рег. (ЕС) 2023/2854).
 */

const skip = !enabled && 'нужен е TEST_DATABASE_URL към база *_test';

describe('износът: ключове, адреси и изпращания на уебхуците', { skip }, () => {
  let h: Harness;

  before(async () => {
    h = await startHarness();
  });
  after(async () => {
    await h?.close();
  });

  test('67/105: the deliveries are exported with event, content and outcome; no secret leaves', async () => {
    const A = await seedCompany(h, 'export-int');
    await enableApi(h, A.id, A.users.OWNER.id);
    const key = await insertKey(h, A.id, ['trips:read']);
    const id = randomUUID();
    await h.db.webhookEndpoint.create({
      data: {
        id,
        companyId: A.id,
        url: 'https://erp.example.com/h',
        events: ['trip.created'],
        secretEnc: encryptSecret('whsec_segreto', h.config.settingsKey, id),
      },
    });
    const sent = await h.db.webhookDelivery.create({
      data: {
        companyId: A.id,
        endpointId: id,
        eventId: randomUUID(),
        eventType: 'trip.created',
        data: { tripId: randomUUID(), reference: 'R-1' },
        status: 'FAILED',
        attempts: 7,
        lastError: 'TIMEOUT',
      },
    });

    const data = await exportData(h, await login(h, A.users.OWNER));
    const rows = data.webhookDeliveries as {
      id: string;
      eventType: string;
      data: unknown;
      lastError: string;
    }[];
    const row = rows.find((r) => r.id === sent.id);
    assert.ok(row, 'the delivery is in the export');
    assert.equal(row.eventType, 'trip.created');
    assert.equal(row.lastError, 'TIMEOUT');
    assert.deepEqual(row.data, sent.data);
    const text = JSON.stringify(data);
    assert.ok(!text.includes('secretEnc') && !text.includes('secretHash'));
    assert.ok(!text.includes(key.token.split('.')[1]!), 'no key secret');
    assert.ok(!text.includes('whsec_segreto'), 'no signing secret');
  });
});
