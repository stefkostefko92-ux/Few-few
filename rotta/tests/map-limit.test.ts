import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { mapLimit } from '../src/services/limit.js';
import { routedMeters } from '../src/services/tariffs.js';

/** „Applica tariffa“ (SPEC инв. 98): до N заявки наведнъж, редът се пази; общият срок спира OSRM. */

test('98: mapLimit keeps the order and never runs more than the limit at once', async () => {
  let running = 0;
  let peak = 0;
  const out = await mapLimit([5, 1, 4, 2, 3, 0, 6], 3, async (n, i) => {
    running++;
    peak = Math.max(peak, running);
    await new Promise((r) => setTimeout(r, n * 3));
    running--;
    return `${i}:${n}`;
  });
  assert.deepEqual(out, ['0:5', '1:1', '2:4', '3:2', '4:3', '5:0', '6:6']);
  assert.equal(peak, 3);
  assert.deepEqual(await mapLimit([], 4, async () => 1), []);
});

test('98: a hanging OSRM gives “km unknown” when the caller deadline runs out', async () => {
  const server = createServer(() => {
    // Никога не отговаря.
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()));
  const { port } = server.address() as AddressInfo;
  const stops = [
    {
      kind: 'PICKUP' as const,
      country: 'IT',
      province: 'MO',
      grossWeightGrams: null,
      needs: [],
      lat: 44.5,
      lng: 10.9,
    },
    {
      kind: 'DELIVERY' as const,
      country: 'IT',
      province: 'MI',
      grossWeightGrams: null,
      needs: [],
      lat: 45.4,
      lng: 9.2,
    },
  ];
  const started = Date.now();
  const km = await routedMeters(`http://127.0.0.1:${port}`, stops, AbortSignal.timeout(80));
  assert.equal(km, null);
  assert.ok(Date.now() - started < 2_000, 'stopped by the deadline, not by the 10 s timeout');
  const ctrl = new AbortController();
  ctrl.abort();
  assert.equal(await routedMeters(`http://127.0.0.1:${port}`, stops, ctrl.signal), null);
  server.closeAllConnections();
  await new Promise<void>((r) => server.close(() => r()));
});
