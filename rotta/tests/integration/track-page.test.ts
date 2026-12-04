import { test, before, after, describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  enabled,
  startHarness,
  seedCompany,
  login,
  call,
  createTrip,
  type Harness,
  type SeedCompany,
} from './harness.js';

/**
 * Линкът за клиента в браузъра (SPEC инв. 28): страница на езика на клиента, не суров JSON. Само статус и ETA —
 * без координати, шофьор и номер; JSON остава за `Accept: application/json`.
 */

const skip = !enabled && 'нужен е TEST_DATABASE_URL към база *_test';
const html = { accept: 'text/html,application/xhtml+xml' };

describe('линкът за клиента — страница (инв. 28)', { skip }, () => {
  let h: Harness;
  let A: SeedCompany;
  let token = '';

  before(async () => {
    h = await startHarness();
    A = await seedCompany(h, 'alfa');
    const disp = await login(h, A.users.DISPATCHER);
    const { tripId } = await createTrip(h, disp, A.drivers[0]!.id);
    await call(h, 'PATCH', `/api/v1/trips/${tripId}`, {
      cookie: disp,
      body: { vehicleId: A.vehicleId },
    });
    await h.db.company.update({ where: { id: A.id }, data: { name: 'Trasporti <Alfa>' } });
    const l = await call(h, 'POST', `/api/v1/trips/${tripId}/tracking-link`, { cookie: disp });
    token = String(l.json.token);
  });
  after(async () => {
    await h?.close();
  });

  test('28: браузърът получава страница — италиански, с фирмата, без координати, шофьор и номер', async () => {
    const r = await fetch(`${h.base}/t/${token}`, { headers: html });
    assert.equal(r.status, 200);
    assert.match(r.headers.get('content-type') ?? '', /text\/html/);
    assert.match(r.headers.get('content-security-policy') ?? '', /default-src 'none'/);
    assert.equal(r.headers.get('cache-control'), 'no-store');
    assert.equal(r.headers.get('referrer-policy'), 'no-referrer');
    const page = await r.text();
    assert.match(page, /<html lang="it">/);
    assert.match(page, /Stato della spedizione/);
    assert.match(page, /Bologna/);
    assert.match(page, /Trasporti &lt;Alfa&gt;/, 'името на фирмата е екранирано');
    assert.match(page, /<meta name="robots" content="noindex, nofollow">/);
    assert.match(page, /http-equiv="refresh"/, 'страницата се опреснява сама');
    const vehicle = await h.db.vehicle.findUniqueOrThrow({ where: { id: A.vehicleId } });
    for (const leak of ['Autista1', vehicle.plate, 'Via Roma', '"lat"', '"lng"']) {
      assert.ok(!page.includes(leak), `изтича: ${leak}`);
    }
  });

  test('28: езикът е по ?lang=, а API-то пак получава JSON', async () => {
    const en = await (await fetch(`${h.base}/t/${token}?lang=en`, { headers: html })).text();
    assert.match(en, /<html lang="en">/);
    assert.match(en, /Shipment status/);
    const bg = await (await fetch(`${h.base}/t/${token}?lang=bg`, { headers: html })).text();
    assert.match(bg, /Състояние на пратката/);
    const json = await call(h, 'GET', `/t/${token}`, { origin: null });
    assert.equal(json.status, 200);
    assert.equal(json.json.status, 'PLANNED');
  });

  test('28: невалиден линк в браузъра — страница „Link non valido“ с 404', async () => {
    const r = await fetch(`${h.base}/t/${'x'.repeat(22)}`, { headers: html });
    assert.equal(r.status, 404);
    assert.match(r.headers.get('content-type') ?? '', /text\/html/);
    assert.match(await r.text(), /Link non valido/);
    const api = await call(h, 'GET', `/t/${'x'.repeat(22)}`, { origin: null });
    assert.equal(api.status, 404);
    assert.equal(api.json.error, 'NOT_FOUND');
  });
});
