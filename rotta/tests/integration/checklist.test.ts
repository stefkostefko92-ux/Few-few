import { test, before, after, describe } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import {
  enabled,
  startHarness,
  seedCompany,
  login,
  call,
  activateDevice,
  createTrip,
  type DeviceTokens,
  type Harness,
  type SeedCompany,
} from './harness.js';

/** Чеклист преди тръгване (SPEC инв. 58). */

const skip = !enabled && 'нужен е TEST_DATABASE_URL към база *_test';

interface Template {
  id: string;
  required: boolean;
  items: { id: string; seq: number; text: string; critical: boolean }[];
}
interface OpResult {
  opId: string;
  status: string;
}

describe('чеклист (М6)', { skip }, () => {
  let h: Harness;
  let A: SeedCompany;
  let B: SeedCompany;
  let mgr: string;
  let disp: string;
  let viewer: string;
  let mgrB: string;
  let dev: DeviceTokens;
  let other: DeviceTokens;
  let driverId: string;

  before(async () => {
    h = await startHarness();
    A = await seedCompany(h, 'alfa');
    B = await seedCompany(h, 'beta');
    mgr = await login(h, A.users.MANAGER);
    disp = await login(h, A.users.DISPATCHER);
    viewer = await login(h, A.users.VIEWER);
    mgrB = await login(h, B.users.MANAGER);
    driverId = A.drivers[0]!.id;
    dev = await activateDevice(h, disp, driverId);
    other = await activateDevice(h, disp, A.drivers[1]!.id);
  });
  after(async () => {
    await h?.close();
  });

  const items = [
    { text: 'Pneumatici e luci a posto', critical: true },
    { text: 'Documenti del mezzo a bordo', critical: false },
    { text: 'Cinghie e teli per il carico', critical: false },
  ];
  const put = (cookie: string, body: unknown) =>
    call(h, 'PUT', '/api/v1/checklist', { cookie, body });
  const submit = (
    d: DeviceTokens,
    tripId: string,
    t: Template,
    over: Record<string, unknown> = {},
    opId = randomUUID(),
  ) =>
    call(h, 'POST', '/api/driver/v1/sync', {
      bearer: d.accessToken,
      origin: null,
      body: {
        ops: [
          {
            opId,
            type: 'CHECKLIST_SUBMIT',
            tripId,
            templateId: t.id,
            answers: t.items.map((i, n) => ({
              itemId: i.id,
              ok: n !== 0,
              ...(n === 0 ? { note: 'Luce posteriore sinistra rotta' } : {}),
            })),
            submittedAt: new Date().toISOString(),
            ...over,
          },
        ],
      },
    });

  test('58: шаблонът — MANAGER+ го пише, по-ниските само четат; лош вход 400; нов PUT — нова версия', async () => {
    assert.equal((await put(disp, { required: true, items })).status, 403);
    for (const bad of [
      { required: true, items: [{ text: '', critical: false }] },
      {
        required: true,
        items: Array.from({ length: 41 }, (_, i) => ({ text: `Q${i}`, critical: false })),
      },
      { required: true, items: [{ text: 'x'.repeat(201), critical: false }] },
      { required: 'yes', items },
    ]) {
      assert.equal((await put(mgr, bad)).status, 400, JSON.stringify(bad).slice(0, 60));
    }
    const first = await put(mgr, { required: true, items });
    assert.equal(first.status, 200, JSON.stringify(first.json));
    const t1 = first.json.template as Template;
    assert.deepEqual(
      t1.items.map((i) => [i.seq, i.text, i.critical]),
      items.map((i, n) => [n + 1, i.text, i.critical]),
    );
    const seen = await call(h, 'GET', '/api/v1/checklist', { cookie: viewer });
    assert.equal((seen.json.template as Template).id, t1.id);
    const foreign = await call(h, 'GET', '/api/v1/checklist', { cookie: mgrB });
    assert.equal(foreign.json.template, null, 'чужда фирма не вижда шаблона');

    const second = await put(mgr, { required: false, items: items.slice(0, 2) });
    const t2 = second.json.template as Template;
    assert.notEqual(t2.id, t1.id);
    const phone = await call(h, 'GET', '/api/driver/v1/checklist', { bearer: dev.accessToken });
    assert.equal((phone.json.template as Template).id, t2.id);
    assert.equal(
      await h.db.auditLog.count({ where: { companyId: A.id, action: 'checklist.update' } }),
      2,
    );
  });

  test('58: попълване — проблемите се броят, едно на курс, само собствен курс, всички въпроси', async () => {
    const t = (await call(h, 'GET', '/api/driver/v1/checklist', { bearer: dev.accessToken })).json
      .template as Template;
    const trip = await createTrip(h, disp, driverId);

    const foreign = await submit(other, trip.tripId, t);
    assert.equal((foreign.json.results as OpResult[])[0]!.status, 'NOT_FOUND');
    const partial = await submit(dev, trip.tripId, t, {
      answers: [{ itemId: t.items[0]!.id, ok: true }],
    });
    assert.equal((partial.json.results as OpResult[])[0]!.status, 'CONFLICT');

    const opId = randomUUID();
    const ok = await submit(dev, trip.tripId, t, {}, opId);
    assert.equal(ok.status, 200, JSON.stringify(ok.json));
    assert.equal((ok.json.results as OpResult[])[0]!.status, 'APPLIED');
    const again = await submit(dev, trip.tripId, t, {}, opId);
    assert.equal((again.json.results as OpResult[])[0]!.status, 'APPLIED', 'същият opId');
    const second = await submit(dev, trip.tripId, t);
    assert.equal((second.json.results as OpResult[])[0]!.status, 'CONFLICT', 'второ попълване');

    const run = await h.db.checklistRun.findFirstOrThrow({ where: { tripId: trip.tripId } });
    assert.equal(run.issues, 1);
    assert.equal(
      await h.db.auditLog.count({ where: { action: 'checklist.submit', entityId: run.id } }),
      1,
    );

    const detail = await call(h, 'GET', `/api/v1/trips/${trip.tripId}/checklist`, {
      cookie: viewer,
    });
    assert.equal(detail.status, 200);
    const answers = (
      detail.json.run as { answers: { text: string; ok: boolean; note: string | null }[] }
    ).answers;
    assert.deepEqual(answers[0], {
      text: 'Pneumatici e luci a posto',
      critical: true,
      ok: false,
      note: 'Luce posteriore sinistra rotta',
    });
    const otherCompany = await call(h, 'GET', `/api/v1/trips/${trip.tripId}/checklist`, {
      cookie: mgrB,
    });
    assert.equal(otherCompany.status, 404);

    const board = await call(h, 'GET', '/api/v1/board?date=2026-12-02', { cookie: disp });
    const row = (board.json.trips as { id: string; checklist: { issues: number } | null }[]).find(
      (x) => x.id === trip.tripId,
    );
    assert.equal(row?.checklist?.issues, 1);
    const phoneTrips = await call(h, 'GET', '/api/driver/v1/trips', { bearer: dev.accessToken });
    const mine = (
      phoneTrips.json.trips as { id: string; checklist: { issues: number } | null }[]
    ).find((x) => x.id === trip.tripId);
    assert.equal(mine?.checklist?.issues, 1);
  });

  test('58: две попълвания едновременно — едното минава, другото CONFLICT, никога 500', async () => {
    const t = (await call(h, 'GET', '/api/driver/v1/checklist', { bearer: dev.accessToken })).json
      .template as Template;
    for (let i = 0; i < 4; i++) {
      const trip = await createTrip(h, disp, driverId);
      const [a, b] = await Promise.all([submit(dev, trip.tripId, t), submit(dev, trip.tripId, t)]);
      assert.deepEqual([a.status, b.status], [200, 200], JSON.stringify([a.json, b.json]));
      const got = [a, b].map((r) => (r.json.results as OpResult[])[0]!.status).sort();
      assert.deepEqual(got, ['APPLIED', 'CONFLICT']);
    }
  });

  test('58: по стар шаблон също става; чужд шаблон — NOT_FOUND; празен списък — без чеклист', async () => {
    const old = (await call(h, 'GET', '/api/driver/v1/checklist', { bearer: dev.accessToken })).json
      .template as Template;
    await put(mgr, { required: true, items });
    const trip = await createTrip(h, disp, driverId);
    const r = await submit(dev, trip.tripId, old);
    assert.equal((r.json.results as OpResult[])[0]!.status, 'APPLIED');

    const foreignTemplate = (await put(mgrB, { required: true, items })).json.template as Template;
    const trip2 = await createTrip(h, disp, driverId);
    const f = await submit(dev, trip2.tripId, foreignTemplate);
    assert.equal((f.json.results as OpResult[])[0]!.status, 'NOT_FOUND');

    await put(mgr, { required: true, items: [] });
    const none = await call(h, 'GET', '/api/driver/v1/checklist', { bearer: dev.accessToken });
    assert.equal(none.json.template, null);
  });
});
