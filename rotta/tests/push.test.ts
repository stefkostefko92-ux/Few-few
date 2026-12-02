import { test } from 'node:test';
import assert from 'node:assert/strict';
import { syncMessage, NoopPush } from '../src/push/provider.js';

test('push съобщението няма съдържание — само сигнал за синхронизация (SPEC инв. 34, 54)', () => {
  const m = syncMessage('device-token-123');
  assert.deepEqual(m, {
    message: {
      token: 'device-token-123',
      data: { t: 'sync' },
      android: { priority: 'HIGH', ttl: '300s', collapse_key: 'sync' },
    },
  });
  assert.ok(
    !('notification' in m.message),
    'без видим текст: нищо не минава през Google като съдържание',
  );
});

test('по подразбиране push е изключен', async () => {
  const p = new NoopPush();
  assert.equal(p.enabled, false);
  await p.send('x', syncMessage('x'));
});
