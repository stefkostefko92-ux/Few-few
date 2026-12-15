import { test } from 'node:test';
import assert from 'node:assert/strict';
import { webfleetPositions, webfleetUnits, WEBFLEET_URL } from '../src/telematics/webfleet.js';
import { geotabPositions, geotabUnits, GEOTAB_URL } from '../src/telematics/geotab.js';

/**
 * Клиентите на доставчиците (SPEC инв. 109): само четене, фиксиран адрес, без пренасочване, данните за вход
 * никога в адреса; грешката носи само вида.
 */

interface Seen {
  url: URL;
  init: RequestInit;
  body: unknown;
}

function fakeFetch(replies: (Response | Error)[]) {
  const seen: Seen[] = [];
  const f = async (input: string | URL | Request, init: RequestInit = {}): Promise<Response> => {
    const url = new URL(String(input));
    seen.push({ url, init, body: typeof init.body === 'string' ? JSON.parse(init.body) : null });
    const next = replies.shift();
    if (!next) throw new Error('неочаквана заявка');
    if (next instanceof Error) throw next;
    return next;
  };
  return { seen, fetch: f as typeof fetch };
}

const json = (v: unknown, status = 200) =>
  new Response(JSON.stringify(v), { status, headers: { 'content-type': 'application/json' } });
const text = (v: string, status = 200) => new Response(v, { status });

const WF = { account: 'acme', username: 'rotta-api', password: 'p@ss:word', apiKey: 'k-123' };

test('Webfleet: GET към csv.webfleet.com/extern, Basic Auth, само нужните колони, без парола в адреса', async () => {
  const f = fakeFetch([json([])]);
  const out = await webfleetPositions(WEBFLEET_URL, WF, { fetch: f.fetch });
  assert.deepEqual(out, { ok: true, value: [] });
  const r = f.seen[0];
  assert.ok(r);
  assert.equal(r.url.origin + r.url.pathname, 'https://csv.webfleet.com/extern');
  assert.equal(r.init.method, 'GET');
  assert.equal(r.init.redirect, 'error');
  assert.deepEqual(Object.fromEntries(r.url.searchParams), {
    lang: 'en',
    account: 'acme',
    apikey: 'k-123',
    action: 'showObjectReportExtern',
    outputformat: 'json',
    useUTF8: 'true',
    useISO8601: 'true',
    columnfilter: 'objectuid,latitude_mdeg,longitude_mdeg,pos_time,status',
  });
  const headers = new Headers(r.init.headers);
  assert.equal(
    headers.get('authorization'),
    `Basic ${Buffer.from('rotta-api:p@ss:word').toString('base64')}`,
  );
  assert.equal(r.url.href.includes('p%40ss') || r.url.href.includes('p@ss'), false);
});

test('Webfleet: списъкът с уредите иска само номер, име и uid', async () => {
  const f = fakeFetch([json([{ objectno: 'TR01', objectname: 'Scania', objectuid: 'u-1' }])]);
  const out = await webfleetUnits(WEBFLEET_URL, WF, { fetch: f.fetch });
  assert.deepEqual(out, {
    ok: true,
    value: [{ unit: 'u-1', name: 'Scania', number: 'TR01', plate: null }],
  });
  assert.equal(f.seen[0]?.url.searchParams.get('columnfilter'), 'objectno,objectname,objectuid');
  assert.equal(f.seen[0]?.url.searchParams.get('action'), 'showObjectReportExtern');
});

test('Webfleet: отказан вход, „няма данни“, лимит, мрежа, 5xx и прекалено голям отговор', async () => {
  const run = async (reply: Response | Error) =>
    webfleetPositions(WEBFLEET_URL, WF, { fetch: fakeFetch([reply]).fetch });
  assert.deepEqual(await run(text('1106, Authentication failed.')), {
    ok: false,
    error: 'AUTH_FAILED',
  });
  assert.deepEqual(await run(text('63, Document contains no data')), { ok: true, value: [] });
  assert.deepEqual(await run(text('', 429)), { ok: false, error: 'RATE_LIMITED' });
  assert.deepEqual(await run(new TypeError('fetch failed')), { ok: false, error: 'UNAVAILABLE' });
  assert.deepEqual(await run(text('oops', 503)), { ok: false, error: 'UNAVAILABLE' });
  assert.deepEqual(await run(text('x'.repeat(5 * 1024 * 1024 + 1))), {
    ok: false,
    error: 'BAD_RESPONSE',
  });
});

const GEO = { database: 'acme_db', username: 'rotta@acme.it', password: 'secret' };
const AUTH = {
  result: {
    path: 'my3.geotab.com',
    credentials: { database: 'acme_db', userName: 'rotta@acme.it', sessionId: 'S1' },
  },
};

test('Geotab: Authenticate към my.geotab.com, после Get към сървъра от path със сесията, без паролата', async () => {
  const f = fakeFetch([
    json(AUTH),
    json({
      result: [
        { device: { id: 'b1' }, latitude: 45, longitude: 9, dateTime: '2026-12-06T09:00:00Z' },
      ],
    }),
  ]);
  const out = await geotabPositions(GEOTAB_URL, GEO, null, { fetch: f.fetch });
  assert.ok(out.ok);
  assert.deepEqual(out.value.positions, [
    { unit: 'b1', lat: 45, lng: 9, at: new Date('2026-12-06T09:00:00Z') },
  ]);
  assert.deepEqual(out.value.session, { server: 'https://my3.geotab.com/apiv1', sessionId: 'S1' });
  const [auth, get] = f.seen;
  assert.ok(auth && get);
  assert.equal(auth.url.href, 'https://my.geotab.com/apiv1');
  assert.equal(auth.init.method, 'POST');
  assert.equal(auth.init.redirect, 'error');
  assert.deepEqual(auth.body, {
    method: 'Authenticate',
    params: { database: 'acme_db', userName: 'rotta@acme.it', password: 'secret' },
  });
  assert.equal(get.url.href, 'https://my3.geotab.com/apiv1');
  assert.deepEqual(get.body, {
    method: 'Get',
    params: {
      typeName: 'DeviceStatusInfo',
      credentials: { database: 'acme_db', userName: 'rotta@acme.it', sessionId: 'S1' },
    },
  });
  assert.equal(JSON.stringify(get.body).includes('secret'), false);
});

test('Geotab: пазената сесия се ползва повторно; изтекла — един нов Authenticate', async () => {
  const session = { server: 'https://my3.geotab.com/apiv1', sessionId: 'OLD' };
  const reuse = fakeFetch([json({ result: [] })]);
  const a = await geotabPositions(GEOTAB_URL, GEO, session, { fetch: reuse.fetch });
  assert.deepEqual(a, { ok: true, value: { positions: [], session } });
  assert.equal(reuse.seen.length, 1);

  const invalid = { error: { name: 'JSONRPCError', errors: [{ name: 'InvalidUserException' }] } };
  const again = fakeFetch([json(invalid), json(AUTH), json({ result: [] })]);
  const b = await geotabPositions(GEOTAB_URL, GEO, session, { fetch: again.fetch });
  assert.deepEqual(b, {
    ok: true,
    value: { positions: [], session: { server: 'https://my3.geotab.com/apiv1', sessionId: 'S1' } },
  });
  assert.deepEqual(
    again.seen.map((s) => (s.body as { method: string }).method),
    ['Get', 'Authenticate', 'Get'],
  );

  // Отказан и новият вход → AUTH_FAILED, без трети опит.
  const denied = fakeFetch([json(invalid), json(invalid)]);
  assert.deepEqual(await geotabPositions(GEOTAB_URL, GEO, session, { fetch: denied.fetch }), {
    ok: false,
    error: 'AUTH_FAILED',
  });
  assert.equal(denied.seen.length, 2);
});

test('Geotab: path към чужд адрес → BAD_RESPONSE и нито една заявка натам', async () => {
  const f = fakeFetch([json({ result: { ...AUTH.result, path: 'evil.example.com' } })]);
  assert.deepEqual(await geotabPositions(GEOTAB_URL, GEO, null, { fetch: f.fetch }), {
    ok: false,
    error: 'BAD_RESPONSE',
  });
  assert.equal(f.seen.length, 1);
});

test('Geotab: уредите — Get Device; лимит → RATE_LIMITED', async () => {
  const f = fakeFetch([
    json(AUTH),
    json({ result: [{ id: 'b1', name: 'Camion', licensePlate: 'FG1' }] }),
  ]);
  const out = await geotabUnits(GEOTAB_URL, GEO, null, { fetch: f.fetch });
  assert.ok(out.ok);
  assert.deepEqual(out.value.units, [{ unit: 'b1', name: 'Camion', number: null, plate: 'FG1' }]);
  assert.equal((f.seen[1]?.body as { params: { typeName: string } }).params.typeName, 'Device');

  const over = { error: { name: 'JSONRPCError', errors: [{ name: 'OverLimitException' }] } };
  const g = fakeFetch([json(over)]);
  assert.deepEqual(await geotabUnits(GEOTAB_URL, GEO, null, { fetch: g.fetch }), {
    ok: false,
    error: 'RATE_LIMITED',
  });
});
