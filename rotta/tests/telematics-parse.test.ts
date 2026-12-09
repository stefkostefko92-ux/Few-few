import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  classifyGeotabError,
  classifyWebfleetError,
  geotabServer,
  parseGeotabStatus,
  parseGeotabUnits,
  parseWebfleetPositions,
  parseWebfleetUnits,
  pollDue,
} from '../src/domain/telematics.js';

/**
 * Разборът на отговорите на Webfleet и Geotab (SPEC инв. 109): от доставчика остават само номерът на уреда,
 * координатите и часът; всичко друго (шофьор, телефон, скорост, гориво) не излиза от разбора.
 */

test('Webfleet: микроградуси → градуси, часът по ISO 8601, само A, V и L', () => {
  const out = parseWebfleetPositions([
    {
      objectuid: 'u-1',
      latitude_mdeg: 45464211,
      longitude_mdeg: 9191383,
      pos_time: '2026-12-06T09:00:00Z',
      status: 'A',
      drivername: 'Mario Rossi',
      drivertelmobile: '+39 333 0000000',
    },
    {
      objectuid: 'u-2',
      latitude_mdeg: 41902783,
      longitude_mdeg: 12496366,
      pos_time: '2026-12-06T09:01:00Z',
      status: 'L',
    },
    {
      objectuid: 'u-3',
      latitude_mdeg: 41902783,
      longitude_mdeg: 12496366,
      pos_time: '2026-12-06T09:01:00Z',
      status: '0',
    },
    {
      objectuid: 'u-4',
      latitude_mdeg: 41902783,
      longitude_mdeg: 12496366,
      pos_time: '2026-12-06T09:01:00Z',
    },
  ]);
  assert.deepEqual(out, [
    { unit: 'u-1', lat: 45.464211, lng: 9.191383, at: new Date('2026-12-06T09:00:00Z') },
    { unit: 'u-2', lat: 41.902783, lng: 12.496366, at: new Date('2026-12-06T09:01:00Z') },
  ]);
  // Нищо от шофьора не минава през разбора.
  assert.equal(JSON.stringify(out).includes('Rossi'), false);
});

test('Webfleet: без координати, извън обхвата, 0/0 или без час → пробата отпада', () => {
  const out = parseWebfleetPositions([
    { objectuid: 'a', pos_time: '2026-12-06T09:00:00Z', status: 'A' },
    {
      objectuid: 'b',
      latitude_mdeg: 95000000,
      longitude_mdeg: 9000000,
      pos_time: '2026-12-06T09:00:00Z',
      status: 'A',
    },
    {
      objectuid: 'c',
      latitude_mdeg: 0,
      longitude_mdeg: 0,
      pos_time: '2026-12-06T09:00:00Z',
      status: 'A',
    },
    { objectuid: 'd', latitude_mdeg: 45000000, longitude_mdeg: 9000000, status: 'A' },
    {
      objectuid: 'e',
      latitude_mdeg: 45000000,
      longitude_mdeg: 9000000,
      pos_time: 'вчера',
      status: 'A',
    },
    {
      latitude_mdeg: 45000000,
      longitude_mdeg: 9000000,
      pos_time: '2026-12-06T09:00:00Z',
      status: 'A',
    },
  ]);
  assert.deepEqual(out, []);
});

test('Webfleet: отговор, който не е масив, не е списък с позиции', () => {
  assert.equal(parseWebfleetPositions({ errorCode: 1106 }), null);
  assert.equal(parseWebfleetPositions('1106, Authentication failed'), null);
});

test('Webfleet: уредите — само номер, име и uid', () => {
  assert.deepEqual(
    parseWebfleetUnits([
      { objectno: 'TR01', objectname: 'Scania FG123AB', objectuid: 'u-1', drivername: 'Mario' },
      { objectno: 'TR02', objectuid: 'u-2' },
      { objectname: 'без uid' },
    ]),
    [
      { unit: 'u-1', name: 'Scania FG123AB', number: 'TR01', plate: null },
      { unit: 'u-2', name: 'TR02', number: 'TR02', plate: null },
    ],
  );
});

test('Webfleet: грешките по кода — вход, „няма данни“, всичко друго', () => {
  assert.equal(
    classifyWebfleetError('1106, Authentication failed. check account/username/password.'),
    'AUTH_FAILED',
  );
  assert.equal(classifyWebfleetError('1143, API key is invalid'), 'AUTH_FAILED');
  assert.equal(classifyWebfleetError({ errorCode: 1130, errorMsg: 'blocked' }), 'AUTH_FAILED');
  assert.equal(classifyWebfleetError('63, Document contains no data'), 'EMPTY');
  assert.equal(classifyWebfleetError('8011, request quota reached'), 'UNAVAILABLE');
  assert.equal(classifyWebfleetError('<html>'), 'BAD_RESPONSE');
});

test('Geotab: DeviceStatusInfo → уред, координати, час; шофьорът и скоростта не излизат', () => {
  const out = parseGeotabStatus([
    {
      device: { id: 'b12' },
      driver: { id: 'd1', name: 'Mario' },
      latitude: 45.4642,
      longitude: 9.19,
      dateTime: '2026-12-06T09:00:00.000Z',
      speed: 80,
    },
    { device: { id: 'b13' }, latitude: 0, longitude: 0, dateTime: '2026-12-06T09:00:00.000Z' },
    { device: { id: 'b14' }, latitude: 'NaN', longitude: 9, dateTime: '2026-12-06T09:00:00.000Z' },
    { device: 'b15', latitude: 45, longitude: 9, dateTime: '2026-12-06T09:00:00.000Z' },
  ]);
  assert.deepEqual(out, [
    { unit: 'b12', lat: 45.4642, lng: 9.19, at: new Date('2026-12-06T09:00:00.000Z') },
  ]);
  assert.equal(parseGeotabStatus({ a: 1 }), null);
});

test('Geotab: уредите — id, име и регистрационен номер', () => {
  assert.deepEqual(
    parseGeotabUnits([
      { id: 'b12', name: 'Camion 12', licensePlate: 'FG123AB', serialNumber: 'G9…' },
      { id: 'b13' },
    ]),
    [
      { unit: 'b12', name: 'Camion 12', number: null, plate: 'FG123AB' },
      { unit: 'b13', name: 'b13', number: null, plate: null },
    ],
  );
});

test('Geotab: грешките по вида на изключението', () => {
  const err = (type: string) => ({
    error: {
      message: 'x',
      name: 'JSONRPCError',
      data: { type },
      errors: [{ name: type, message: 'x' }],
    },
  });
  assert.equal(classifyGeotabError(err('InvalidUserException')), 'AUTH_FAILED');
  assert.equal(classifyGeotabError(err('OverLimitException')), 'RATE_LIMITED');
  assert.equal(classifyGeotabError(err('DbUnavailableException')), 'UNAVAILABLE');
  assert.equal(
    classifyGeotabError({ error: { errors: [{ name: 'InvalidUserException' }] } }),
    'AUTH_FAILED',
  );
  assert.equal(classifyGeotabError({ result: [] }), 'BAD_RESPONSE');
});

test('Geotab: `path` е само „ThisServer“ или <име>.geotab.com — никакъв друг адрес', () => {
  const base = 'https://my.geotab.com/apiv1';
  assert.equal(geotabServer('ThisServer', base), base);
  assert.equal(geotabServer('my3.geotab.com', base), 'https://my3.geotab.com/apiv1');
  assert.equal(geotabServer('MY3.Geotab.com', base), 'https://my3.geotab.com/apiv1');
  for (const bad of [
    'evil.com',
    'my.geotab.com.evil.com',
    'https://my3.geotab.com',
    'a.b.geotab.com',
    'my3.geotab.com:8443',
    'my3.geotab.com/x',
    '',
    '127.0.0.1',
    '-x.geotab.com',
  ]) {
    assert.equal(geotabServer(bad, base), null, bad);
  }
});

test('кога е ред на фирмата: не по-често от max(120 s, честотата), след спиране — никога, след лимит — след 5 мин', () => {
  const now = new Date('2026-12-06T10:00:00Z');
  const ago = (s: number) => new Date(now.getTime() - s * 1000);
  assert.equal(pollDue({ lastPollAt: null, pausedAt: null, backoffUntil: null }, 300, now), true);
  assert.equal(
    pollDue({ lastPollAt: ago(119), pausedAt: null, backoffUntil: null }, 60, now),
    false,
  );
  assert.equal(
    pollDue({ lastPollAt: ago(120), pausedAt: null, backoffUntil: null }, 60, now),
    true,
  );
  assert.equal(
    pollDue({ lastPollAt: ago(200), pausedAt: null, backoffUntil: null }, 300, now),
    false,
  );
  assert.equal(
    pollDue({ lastPollAt: ago(300), pausedAt: null, backoffUntil: null }, 300, now),
    true,
  );
  assert.equal(
    pollDue({ lastPollAt: null, pausedAt: ago(1), backoffUntil: null }, 300, now),
    false,
  );
  assert.equal(
    pollDue(
      { lastPollAt: ago(900), pausedAt: null, backoffUntil: new Date(now.getTime() + 1000) },
      300,
      now,
    ),
    false,
  );
});
