import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer, type IncomingMessage } from 'node:http';
import type { AddressInfo } from 'node:net';
import { TRUCK_FACTOR } from '../src/routing/osrm.js';
import { osrmTable, RoutingError } from '../src/routing/osrm-table.js';

/** Матрицата на OSRM (SPEC инв. 99): адресът, времето по TRUCK_FACTOR, null → NO_ROUTE, грешка → ROUTING_FAILED. */

async function serve(answer: (req: IncomingMessage) => { status: number; body: unknown }) {
  const urls: string[] = [];
  const server = createServer((req, res) => {
    urls.push(req.url ?? '');
    const a = answer(req);
    res.writeHead(a.status, { 'content-type': 'application/json' });
    res.end(JSON.stringify(a.body));
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()));
  const { port } = server.address() as AddressInfo;
  return {
    url: `http://127.0.0.1:${port}/`,
    urls,
    close: () => new Promise<void>((r) => server.close(() => r())),
  };
}

const pts = [
  { lat: 44.5, lng: 10.9 },
  { lat: 45.46, lng: 9.19 },
];

test('99: the table asks for durations and distances; times are for a truck', async () => {
  const s = await serve(() => ({
    status: 200,
    body: {
      code: 'Ok',
      durations: [
        [0, 1000],
        [1010, 0],
      ],
      distances: [
        [0, 170_000.4],
        [171_000, 0],
      ],
    },
  }));
  const m = await osrmTable(s.url, pts);
  assert.equal(s.urls[0], '/table/v1/driving/10.9,44.5;9.19,45.46?annotations=duration,distance');
  assert.deepEqual(m.distanceM, [
    [0, 170_000],
    [171_000, 0],
  ]);
  assert.deepEqual(m.durationS[0], [0, Math.round(1000 * TRUCK_FACTOR)]);
  await s.close();
});

test('99: no road between two points → NO_ROUTE; OSRM down or odd → ROUTING_FAILED', async () => {
  const noRoad = await serve(() => ({
    status: 200,
    body: {
      code: 'Ok',
      durations: [
        [0, null],
        [5, 0],
      ],
      distances: [
        [0, null],
        [5, 0],
      ],
    },
  }));
  await assert.rejects(osrmTable(noRoad.url, pts), (e: unknown) => {
    assert.ok(e instanceof RoutingError);
    assert.equal(e.code, 'NO_ROUTE');
    return true;
  });
  await noRoad.close();
  const down = await serve(() => ({ status: 400, body: { code: 'TooBig' } }));
  await assert.rejects(osrmTable(down.url, pts), (e: unknown) => {
    assert.ok(e instanceof RoutingError);
    assert.equal(e.code, 'ROUTING_FAILED');
    assert.doesNotMatch(e.message, /44\.5|10\.9/, 'no coordinates in the error');
    return true;
  });
  await down.close();
  const odd = await serve(() => ({ status: 200, body: { code: 'Ok', durations: [[0]] } }));
  await assert.rejects(osrmTable(odd.url, pts), RoutingError);
  await odd.close();
});
