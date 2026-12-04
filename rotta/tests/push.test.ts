import { test } from 'node:test';
import assert from 'node:assert/strict';
import { syncMessage, NoopPush } from '../src/push/provider.js';
import { classifyFcmError } from '../src/push/fcm.js';

test('push съобщението няма съдържание — само сигнал за синхронизация (SPEC инв. 34, 54)', () => {
  // FCM вече адресира телефона по Firebase Installation ID (поле `fid`); `token` е остаряло.
  const m = syncMessage('cX9f2kQ1TeyW8bVd0aB3zA', 'HIGH');
  assert.deepEqual(m, {
    message: {
      fid: 'cX9f2kQ1TeyW8bVd0aB3zA',
      data: { t: 'sync' },
      android: { priority: 'HIGH', ttl: '3600s', collapse_key: 'sync' },
    },
  });
  assert.ok(
    !('notification' in m.message),
    'без видим текст: нищо не минава през Google като съдържание',
  );
});

test('87: сигнал без известие е NORMAL; TTL е час — телефон без мрежа го получава при свързване', () => {
  const m = syncMessage('fid-normal-0123456789', 'NORMAL');
  assert.equal(m.message.android.priority, 'NORMAL');
  assert.equal(m.message.android.ttl, '3600s');
  assert.equal(m.message.android.collapse_key, 'sync');
});

test('по подразбиране push е изключен', async () => {
  const p = new NoopPush();
  assert.equal(p.enabled, false);
  await p.send('x', syncMessage('x', 'NORMAL'));
});

const fcmError = (status: number, errorCode?: string, grpc = 'X', field?: string): unknown => ({
  error: {
    code: status,
    status: grpc,
    message: 'nope',
    details: [
      ...(errorCode
        ? [{ '@type': 'type.googleapis.com/google.firebase.fcm.v1.FcmError', errorCode }]
        : []),
      ...(field
        ? [
            {
              '@type': 'type.googleapis.com/google.rpc.BadRequest',
              fieldViolations: [{ field, description: 'Invalid registration token' }],
            },
          ]
        : []),
    ],
  },
});

test('87: мъртъв идентификатор — по кода на FCM, не само по статуса', () => {
  assert.deepEqual(classifyFcmError(404, fcmError(404, 'UNREGISTERED')), {
    kind: 'DEAD_TOKEN',
    code: 'UNREGISTERED',
  });
  // INVALID_ARGUMENT е мъртъв идентификатор само когато FCM посочва полето с него.
  assert.deepEqual(
    classifyFcmError(400, fcmError(400, 'INVALID_ARGUMENT', 'INVALID_ARGUMENT', 'message.fid')),
    { kind: 'DEAD_TOKEN', code: 'INVALID_ARGUMENT' },
  );
  assert.equal(
    classifyFcmError(400, fcmError(400, 'INVALID_ARGUMENT', 'INVALID_ARGUMENT', 'message.token'))
      .kind,
    'DEAD_TOKEN',
  );
  // Идентификатор от друг Firebase проект: телефонът ще се регистрира наново в новия.
  assert.deepEqual(classifyFcmError(403, fcmError(403, 'SENDER_ID_MISMATCH')), {
    kind: 'DEAD_TOKEN',
    code: 'SENDER_ID_MISMATCH',
  });
});

test('87: претоварване и вътрешна грешка — нов опит; без право — грешка в настройката', () => {
  assert.equal(classifyFcmError(429, fcmError(429, 'QUOTA_EXCEEDED')).kind, 'RETRY');
  assert.equal(classifyFcmError(503, fcmError(503, 'UNAVAILABLE')).kind, 'RETRY');
  assert.equal(classifyFcmError(500, fcmError(500, 'INTERNAL')).kind, 'RETRY');
  assert.equal(classifyFcmError(502, 'not json').kind, 'RETRY');
  assert.deepEqual(classifyFcmError(403, fcmError(403, undefined, 'PERMISSION_DENIED')), {
    kind: 'CONFIG',
    code: 'PERMISSION_DENIED',
  });
  assert.deepEqual(classifyFcmError(401, fcmError(401, 'THIRD_PARTY_AUTH_ERROR')), {
    kind: 'CONFIG',
    code: 'THIRD_PARTY_AUTH_ERROR',
  });
});

test('87: грешка в нашето съобщение не трие идентификаторите на всички телефони', () => {
  // Невалиден параметър (напр. ttl) — грешка в настройката, не в телефона.
  assert.deepEqual(
    classifyFcmError(
      400,
      fcmError(400, 'INVALID_ARGUMENT', 'INVALID_ARGUMENT', 'message.android.ttl'),
    ),
    { kind: 'CONFIG', code: 'INVALID_ARGUMENT' },
  );
  assert.equal(classifyFcmError(400, fcmError(400, 'INVALID_ARGUMENT')).kind, 'CONFIG');
  assert.equal(classifyFcmError(400, {}).kind, 'CONFIG');
});

test('87: 404 без тяло е мъртъв идентификатор (UNREGISTERED)', () => {
  assert.equal(classifyFcmError(404, null).kind, 'DEAD_TOKEN');
});

test('87: кодът е къс и без нищо от отговора освен името', () => {
  const r = classifyFcmError(418, { error: { status: 'x'.repeat(500) } });
  assert.ok(r.code.length <= 40);
  assert.match(r.code, /^[A-Z0-9_]+$/);
});
