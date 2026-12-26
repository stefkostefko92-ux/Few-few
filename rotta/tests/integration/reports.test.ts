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
  ORIGIN,
  type DeviceTokens,
  type Harness,
  type SeedCompany,
} from './harness.js';
import { runPendingJobs } from '../../src/jobs/runner.js';
import { readTarGz } from '../../src/export/tar.js';

/** Сигналите на шофьора в офиса — „Segnalazioni“ (SPEC инв. 81). */

const skip = !enabled && 'нужен е TEST_DATABASE_URL към база *_test';

interface Report {
  id: string;
  kind: 'DELAY' | 'CHECKLIST' | 'STOP_FAILED';
  driver: { id: string; name: string };
  trip: { id: string; reference: string | null };
  stop: { id: string; name: string; city: string | null } | null;
  meta: Record<string, unknown>;
  note: string | null;
  failedItems?: { text: string; critical: boolean; note: string | null }[];
  reportedAt: string;
  takenAt: string | null;
  takenBy: string | null;
}
interface Page {
  reports: Report[];
  next: string | null;
}

describe('сигналите в офиса (М18)', { skip }, () => {
  let h: Harness;
  let A: SeedCompany;
  let B: SeedCompany;
  let mgr: string;
  let disp: string;
  let viewer: string;
  let dispB: string;
  let dev: DeviceTokens;
  let driverId: string;
  let trip: { tripId: string; stopIds: string[] };
  const events: { type: string; data: Record<string, unknown> }[] = [];
  const ac = new AbortController();

  const sync = (ops: Record<string, unknown>[]) =>
    call(h, 'POST', '/api/driver/v1/sync', { bearer: dev.accessToken, body: { ops } });
  const list = async (cookie: string, q = '?status=open'): Promise<Page & { status: number }> => {
    const r = await call(h, 'GET', `/api/v1/reports${q}`, { cookie });
    return { ...(r.json as unknown as Page), status: r.status };
  };

  before(async () => {
    h = await startHarness();
    A = await seedCompany(h, 'alfa');
    B = await seedCompany(h, 'beta');
    mgr = await login(h, A.users.MANAGER);
    disp = await login(h, A.users.DISPATCHER);
    viewer = await login(h, A.users.VIEWER);
    dispB = await login(h, B.users.DISPATCHER);
    driverId = A.drivers[0]!.id;
    dev = await activateDevice(h, disp, driverId);
    trip = await createTrip(h, disp, driverId, 4);
    // Офисът слуша събитията на живо.
    const res = await fetch(`${h.base}/api/v1/events`, {
      headers: { origin: ORIGIN, cookie: disp },
      signal: ac.signal,
    });
    assert.equal(res.status, 200);
    const reader = res.body!.getReader();
    const decoder = new TextDecoder();
    let buf = '';
    void (async () => {
      try {
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          buf += decoder.decode(value, { stream: true });
          let i: number;
          while ((i = buf.indexOf('\n\n')) >= 0) {
            const chunk = buf.slice(0, i);
            buf = buf.slice(i + 2);
            const type = /^event: (.+)$/m.exec(chunk)?.[1];
            const data = /^data: (.+)$/m.exec(chunk)?.[1];
            if (type && data)
              events.push({ type, data: JSON.parse(data) as Record<string, unknown> });
          }
        }
      } catch {
        // abort
      }
    })();
  });
  after(async () => {
    ac.abort();
    await h?.close();
  });

  const waitFor = async (pred: () => boolean): Promise<void> => {
    for (let i = 0; i < 50 && !pred(); i++) await new Promise((r) => setTimeout(r, 20));
    assert.ok(pred(), 'събитието не дойде');
  };

  test('81: закъснение → отворен сигнал с причина, минути и бележка; повторената операция не дублира', async () => {
    const op = {
      opId: randomUUID(),
      type: 'STOP_DELAY',
      stopId: trip.stopIds[1],
      reason: 'TRAFFIC',
      minutes: 40,
      note: 'Coda in A14',
      reportedAt: new Date(Date.now() - 60_000).toISOString(),
    };
    assert.equal((await sync([op])).status, 200);
    assert.equal((await sync([op])).status, 200, 'същият opId');
    const page = await list(disp);
    assert.equal(page.status, 200);
    assert.equal(page.reports.length, 1);
    const r = page.reports[0]!;
    assert.equal(r.kind, 'DELAY');
    assert.equal(r.driver.id, driverId);
    assert.ok(r.driver.name.length > 0);
    assert.equal(r.trip.id, trip.tripId);
    assert.equal(r.stop?.id, trip.stopIds[1]);
    assert.equal(r.stop?.name, 'Cliente 2');
    assert.equal(r.meta.reason, 'TRAFFIC');
    assert.equal(r.meta.minutes, 40);
    assert.equal(typeof r.meta.etaAt, 'string');
    assert.equal(r.note, 'Coda in A14');
    assert.equal(r.takenAt, null);
    await waitFor(() => events.some((e) => e.type === 'report' && e.data.reportId === r.id));
    const ev = events.find((e) => e.type === 'report')!;
    assert.deepEqual(Object.keys(ev.data).sort(), ['reportId', 'type'], 'само сигнал, без данни');
  });

  test('81: неуспешна спирка → сигнал с изхода; свършената не прави сигнал', async () => {
    const at = new Date(Date.now() - 30_000).toISOString();
    const r = await sync([
      { opId: randomUUID(), type: 'STOP_COMPLETE', stopId: trip.stopIds[0], completedAt: at },
      {
        opId: randomUUID(),
        type: 'STOP_FAIL',
        stopId: trip.stopIds[2],
        completedAt: at,
        outcomeCode: 'REFUSED',
        note: 'Merce danneggiata',
      },
    ]);
    assert.equal(r.status, 200);
    const page = await list(disp);
    assert.deepEqual(
      page.reports.map((x) => x.kind),
      ['STOP_FAILED', 'DELAY'],
      'най-новите първи',
    );
    assert.equal(page.reports[0]!.meta.outcomeCode, 'REFUSED');
    assert.equal(page.reports[0]!.note, 'Merce danneggiata');
  });

  test('81: проверка с „no“ → сигнал с отговорите „no“; проверка без „no“ — без сигнал', async () => {
    const put = await call(h, 'PUT', '/api/v1/checklist', {
      cookie: mgr,
      body: {
        required: false,
        items: [
          { text: 'Pneumatici e luci a posto', critical: true },
          { text: 'Documenti a bordo', critical: false },
        ],
      },
    });
    assert.equal(put.status, 200, JSON.stringify(put.json));
    const t = put.json.template as { id: string; items: { id: string }[] };
    const second = await createTrip(h, disp, driverId, 2);
    const submit = (tripId: string, okAll: boolean) =>
      sync([
        {
          opId: randomUUID(),
          type: 'CHECKLIST_SUBMIT',
          tripId,
          templateId: t.id,
          answers: t.items.map((i, n) => ({
            itemId: i.id,
            ok: okAll || n !== 0,
            ...(!okAll && n === 0 ? { note: 'Luce posteriore rotta' } : {}),
          })),
          submittedAt: new Date().toISOString(),
        },
      ]);
    assert.equal((await submit(second.tripId, true)).status, 200);
    assert.equal((await submit(trip.tripId, false)).status, 200);
    const page = await list(disp);
    const c = page.reports.filter((x) => x.kind === 'CHECKLIST');
    assert.equal(c.length, 1, 'само проверката с „no“');
    assert.equal(c[0]!.trip.id, trip.tripId);
    assert.equal(c[0]!.stop, null);
    assert.equal(c[0]!.meta.issues, 1);
    assert.equal(c[0]!.meta.critical, 1);
    assert.deepEqual(c[0]!.failedItems, [
      { text: 'Pneumatici e luci a posto', critical: true, note: 'Luce posteriore rotta' },
    ]);
  });

  test('81: обхват и роли — VIEWER чете, друга фирма не вижда нищо, без сесия 401', async () => {
    assert.equal((await list(viewer)).status, 200);
    assert.equal((await list(viewer)).reports.length, 3);
    assert.equal((await list(dispB)).reports.length, 0);
    const anon = await fetch(`${h.base}/api/v1/reports`, { headers: { origin: ORIGIN } });
    assert.equal(anon.status, 401);
    const sum = await call(h, 'GET', '/api/v1/reports/summary', { cookie: viewer });
    assert.equal(sum.status, 200);
    assert.equal(sum.json.open, 3);
    assert.equal((await list(disp, '?status=bad')).status, 400);
  });

  test('81: „Prendo in carico“ — DISPATCHER+, веднъж, с кого и кога; одит; сигнал към офиса', async () => {
    const open = (await list(disp)).reports;
    const id = open[open.length - 1]!.id;
    const take = (cookie: string, rid = id) =>
      call(h, 'POST', `/api/v1/reports/${rid}/take`, { cookie, body: {} });
    assert.equal((await take(viewer)).status, 403);
    assert.equal((await take(dispB)).status, 404);
    const before = events.length;
    const ok = await take(disp);
    assert.equal(ok.status, 200, JSON.stringify(ok.json));
    const again = await take(mgr);
    assert.equal(again.status, 409);
    assert.equal(again.json.error, 'ALREADY_TAKEN');
    await waitFor(() =>
      events.slice(before).some((e) => e.type === 'report' && e.data.reportId === id),
    );
    const takeEvent = events.slice(before).find((e) => e.data.reportId === id)!;
    assert.equal(takeEvent.data.taken, true, 'поемането не е нов сигнал');

    const opened = await list(disp);
    assert.equal(opened.reports.length, 2);
    assert.ok(!opened.reports.some((r) => r.id === id));
    const taken = await list(disp, '?status=taken');
    assert.equal(taken.reports.length, 1);
    assert.equal(taken.reports[0]!.id, id);
    assert.ok(taken.reports[0]!.takenAt);
    assert.ok(taken.reports[0]!.takenBy && taken.reports[0]!.takenBy.length > 0);
    const audit = await h.db.auditLog.findMany({
      where: { companyId: A.id, action: 'report.take' },
    });
    assert.equal(audit.length, 1);
    assert.equal(audit[0]!.entityId, id);
    const sum = await call(h, 'GET', '/api/v1/reports/summary', { cookie: disp });
    assert.equal(sum.json.open, 2);
  });

  test('81: страниците — курсор, най-много 100; износът по Data Act ги съдържа', async () => {
    const first = await list(disp, '?status=open&limit=1');
    assert.equal(first.reports.length, 1);
    assert.ok(first.next);
    const second = await list(disp, `?status=open&limit=1&cursor=${first.next}`);
    assert.equal(second.reports.length, 1);
    assert.notEqual(second.reports[0]!.id, first.reports[0]!.id);
    assert.equal((await list(disp, '?status=open&limit=101')).status, 400);
    assert.equal((await list(disp, '?status=open&cursor=nope')).status, 400);

    const owner = await login(h, A.users.OWNER);
    const ex = await call(h, 'POST', '/api/v1/exports', { cookie: owner, body: {} });
    assert.equal(ex.status, 202);
    const exportId = String(ex.json.id);
    await runPendingJobs({ db: h.db, config: h.config });
    const st = await call(h, 'GET', `/api/v1/exports/${exportId}`, { cookie: owner });
    const dl = await call(h, 'POST', `/api/v1/exports/${exportId}/download`, {
      cookie: owner,
      body: { token: String(st.json.downloadToken) },
    });
    assert.equal(dl.status, 200);
    const data = JSON.parse(
      readTarGz(dl.body)
        .find((f) => f.name === 'data.json')!
        .data.toString('utf8'),
    ) as { reports: { kind: string; takenAt: string | null }[] };
    assert.deepEqual(data.reports.map((r) => r.kind).sort(), ['CHECKLIST', 'DELAY', 'STOP_FAILED']);
    assert.equal(data.reports.filter((r) => r.takenAt).length, 1, 'и поетите');
  });

  test('81: изтекъл абонамент — сигналът се чете, но не се поема (402)', async () => {
    const open = (await list(disp)).reports;
    await h.db.company.update({
      where: { id: A.id },
      data: { trialUntil: new Date(Date.now() - 86_400_000), paidUntil: null },
    });
    const r = await call(h, 'POST', `/api/v1/reports/${open[0]!.id}/take`, {
      cookie: disp,
      body: {},
    });
    assert.equal(r.status, 402);
    assert.equal((await list(disp)).reports.length, open.length);
    await h.db.company.update({
      where: { id: A.id },
      data: { paidUntil: new Date(Date.now() + 30 * 86_400_000) },
    });
  });

  test('81: предпочитанието за звука е в базата (PATCH /me)', async () => {
    const me = await call(h, 'GET', '/api/v1/me', { cookie: disp });
    assert.equal((me.json.prefs as { alertSound?: boolean }).alertSound, true);
    const off = await call(h, 'PATCH', '/api/v1/me', { cookie: disp, body: { alertSound: false } });
    assert.equal(off.status, 200, JSON.stringify(off.json));
    const again = await call(h, 'GET', '/api/v1/me', { cookie: disp });
    assert.equal((again.json.prefs as { alertSound?: boolean }).alertSound, false);
  });
});
