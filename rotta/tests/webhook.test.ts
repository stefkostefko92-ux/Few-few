import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import {
  MAX_DELIVERY_ATTEMPTS,
  WEBHOOK_EVENTS,
  checkWebhookUrl,
  isPublicAddress,
  retryDelayMs,
  signatureHeader,
} from '../src/domain/webhook.js';

/** Уебхуците (SPEC инв. 105): адресът, подписът, повторните опити, публичните IP адреси. */

test('105: събитията са затворен списък', () => {
  assert.deepEqual(
    [...WEBHOOK_EVENTS],
    ['trip.created', 'trip.status_changed', 'stop.status_changed', 'stop.delayed'],
  );
});

test('105: подписът е t=<секунди>,v1=<hex HMAC-SHA256(тайна, "t.тяло")>', () => {
  const h = signatureHeader('whsec_test', '{"a":1}', 1_700_000_000);
  assert.equal(
    h,
    't=1700000000,v1=38877139021993b830af32feea6e18a8da83eb2f6e49ee50bd9e4cf4ca4d3789',
  );
  // Получателят проверява със същата сметка.
  const v1 = createHmac('sha256', 'whsec_test').update('1700000000.{"a":1}').digest('hex');
  assert.ok(h.endsWith(v1));
});

test('105: адресът е само https, без потребител и парола, без вътрешни хостове', () => {
  assert.equal(checkWebhookUrl('https://erp.example.com/hooks/rotta'), null);
  assert.equal(checkWebhookUrl('https://erp.example.com:8443/x?y=1'), null);
  assert.equal(checkWebhookUrl('https://8.8.8.8/x'), null);
  assert.equal(checkWebhookUrl('http://erp.example.com/x'), 'URL_HTTPS');
  assert.equal(checkWebhookUrl('ftp://erp.example.com/x'), 'URL_HTTPS');
  assert.equal(checkWebhookUrl('https://user:pw@erp.example.com/x'), 'URL_CREDENTIALS');
  assert.equal(checkWebhookUrl('not a url'), 'URL_INVALID');
  assert.equal(checkWebhookUrl(`https://erp.example.com/${'a'.repeat(480)}`), 'URL_TOO_LONG');
  for (const host of [
    'localhost',
    'osrm',
    'db.internal',
    '127.0.0.1',
    '10.1.2.3',
    '192.168.0.10',
    '169.254.169.254',
    '[::1]',
    '[fd00::1]',
    '[::ffff:127.0.0.1]',
    'foo.localhost',
    'printer.local',
  ]) {
    assert.equal(checkWebhookUrl(`https://${host}/x`), 'URL_PRIVATE', host);
  }
});

test('105: публичен е само глобален адрес — вътрешните, резервираните и вградените в IPv6 не са', () => {
  const blocked = [
    '0.0.0.0',
    '0.1.2.3',
    '10.0.0.1',
    '100.64.0.1',
    '100.127.255.254',
    '127.0.0.1',
    '169.254.169.254',
    '172.16.0.1',
    '172.31.255.255',
    '192.0.0.8',
    '192.0.2.10',
    '192.168.1.1',
    '198.18.0.1',
    '198.51.100.7',
    '203.0.113.9',
    '224.0.0.1',
    '240.0.0.1',
    '255.255.255.255',
    '::',
    '::1',
    'fe80::1',
    'fc00::1',
    'fd12:3456::1',
    'ff02::1',
    '::ffff:127.0.0.1',
    '::ffff:10.0.0.1',
    '::ffff:7f00:1',
    '64:ff9b::a00:1',
    '2001:db8::1',
    '2002:a00:1::1',
    '2001:0:4136:e378::1',
    '1.2.3',
    'nonsense',
  ];
  for (const ip of blocked) assert.equal(isPublicAddress(ip), false, ip);
  const open = [
    '8.8.8.8',
    '1.1.1.1',
    '100.128.0.1',
    '172.32.0.1',
    '192.169.0.1',
    '2a00:1450:4001:82a::200e',
    '2606:4700:4700::1111',
    '::ffff:8.8.8.8',
  ];
  for (const ip of open) assert.equal(isPublicAddress(ip), true, ip);
});

test('105: повторните опити — 1 min, 5 min, 30 min, 2 h, 8 h, 24 h, после край', () => {
  const min = 60_000;
  assert.equal(MAX_DELIVERY_ATTEMPTS, 7);
  assert.deepEqual([1, 2, 3, 4, 5, 6].map(retryDelayMs), [
    min,
    5 * min,
    30 * min,
    120 * min,
    480 * min,
    1440 * min,
  ]);
  assert.equal(retryDelayMs(7), null);
  assert.equal(retryDelayMs(8), null);
});
