import { test, before, after, describe } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import sharp from 'sharp';
import {
  enabled,
  startHarness,
  seedCompany,
  login,
  call,
  activateDevice,
  type DeviceTokens,
  type Harness,
  type SeedCompany,
} from './harness.js';
import { runPendingJobs } from '../../src/jobs/runner.js';
import type { MailMessage, Mailer } from '../../src/mail/smtp.js';

/** POD по имейл до клиента (SPEC инв. 56). */

const skip = !enabled && 'нужен е TEST_DATABASE_URL към база *_test';

class FakeMailer implements Mailer {
  sent: MailMessage[] = [];
  async send(m: MailMessage): Promise<void> {
    this.sent.push(m);
  }
}

describe('POD по имейл (М6)', { skip }, () => {
  let h: Harness;
  let A: SeedCompany;
  let B: SeedCompany;
  let disp: string;
  let viewer: string;
  let dispB: string;
  let dev: DeviceTokens;
  let driverId: string;
  const mailer = new FakeMailer();

  before(async () => {
    h = await startHarness({
      mail: {
        host: 'smtp-relay.brevo.com',
        port: 2525,
        user: 'test@smtp-brevo.com',
        pass: 'test-smtp-key',
        from: { email: 'pod@rotta.invalid', name: 'Rotta' },
      },
    });
    A = await seedCompany(h, 'alfa');
    B = await seedCompany(h, 'beta');
    disp = await login(h, A.users.DISPATCHER);
    viewer = await login(h, A.users.VIEWER);
    dispB = await login(h, B.users.DISPATCHER);
    driverId = A.drivers[0]!.id;
    dev = await activateDevice(h, disp, driverId);
  });
  after(async () => {
    await h?.close();
  });

  /** A trip with one stop for a customer; returns the stop id. */
  async function stopFor(customer: { email?: string; podEmail?: boolean }): Promise<string> {
    const c = await call(h, 'POST', '/api/v1/customers', {
      cookie: disp,
      body: { name: `Cliente ${randomUUID().slice(0, 6)}`, ...customer },
    });
    assert.equal(c.status, 201, JSON.stringify(c.json));
    const t = await call(h, 'POST', '/api/v1/trips', {
      cookie: disp,
      body: {
        date: '2026-12-02',
        driverId,
        stops: [
          {
            kind: 'DELIVERY',
            name: 'Magazzini Reno',
            address: 'Via Barozzi 8',
            customerId: String((c.json.customer as { id: string }).id),
          },
        ],
      },
    });
    assert.equal(t.status, 201, JSON.stringify(t.json));
    return (t.json.trip as { stops: { id: string }[] }).stops[0]!.id;
  }

  const complete = (stopId: string, proofCount?: number) =>
    call(h, 'POST', '/api/driver/v1/sync', {
      bearer: dev.accessToken,
      origin: null,
      body: {
        ops: [
          {
            opId: randomUUID(),
            type: 'STOP_COMPLETE',
            stopId,
            completedAt: new Date().toISOString(),
            ...(proofCount === undefined ? {} : { proofCount }),
          },
        ],
      },
    });

  const upload = async (stopId: string) => {
    const photo = await sharp({
      create: { width: 32, height: 24, channels: 3, background: '#2a6' },
    })
      .jpeg()
      .toBuffer();
    const r = await call(h, 'POST', `/api/driver/v1/attachments?stopId=${stopId}&kind=PHOTO`, {
      bearer: dev.accessToken,
      raw: photo,
      type: 'image/jpeg',
    });
    assert.equal(r.status, 201);
  };

  const jobs = (stopId: string) =>
    h.db.job.findMany({
      where: { kind: 'POD_EMAIL', doneAt: null, payload: { path: ['stopId'], equals: stopId } },
    });
  /** Runs the queue as if the 10 minutes had passed. */
  const runDue = async () => {
    await h.db.job.updateMany({
      where: { kind: 'POD_EMAIL', doneAt: null },
      data: { runAt: new Date(Date.now() - 1000) },
    });
    await runPendingJobs({ db: h.db, config: h.config, mailer });
  };

  test('56: след доставка — задача след 10 мин; чака доказателствата, после праща PDF веднъж', async () => {
    const stopId = await stopFor({ email: 'ricevimento@magazzini-reno.invalid' });
    const r = await complete(stopId, 1);
    assert.equal(r.status, 200, JSON.stringify(r.json));
    const [job] = await jobs(stopId);
    assert.ok(job, 'задача POD_EMAIL');
    assert.ok(job.runAt.getTime() >= Date.now() + 9 * 60_000, 'след около 10 мин');

    // The photo has not arrived yet: the job waits instead of sending an empty POD.
    await runDue();
    assert.equal(mailer.sent.length, 0);
    const [later] = await jobs(stopId);
    assert.ok(later && later.runAt.getTime() > Date.now(), 'отложена');

    await upload(stopId);
    await runDue();
    assert.equal(mailer.sent.length, 1);
    const m = mailer.sent[0]!;
    assert.equal(m.to, 'ricevimento@magazzini-reno.invalid');
    assert.match(m.subject, /^Prova di consegna — .+ — Magazzini Reno, /);
    assert.equal(m.attachments?.length, 1);
    assert.equal(m.attachments![0]!.content.subarray(0, 4).toString(), '%PDF');
    assert.ok(m.idempotencyKey?.includes(stopId));
    const stop = await h.db.stop.findUniqueOrThrow({ where: { id: stopId } });
    assert.ok(stop.podEmailedAt, 'podEmailedAt');
    const a = await h.db.auditLog.findFirst({ where: { action: 'pod.email', entityId: stopId } });
    assert.ok(a, 'одит');
    assert.ok(!JSON.stringify(a.meta ?? null).includes('@'), 'без адреса в одита');
    assert.ok(!h.logs.join('\n').includes('magazzini-reno.invalid'), 'без адреса в логовете');

    // A second job for the same stop does not send again.
    await h.db.job.create({ data: { kind: 'POD_EMAIL', payload: { stopId, companyId: A.id } } });
    await runDue();
    assert.equal(mailer.sent.length, 1);
  });

  test('56: след 6 ч тръгва с каквото има; клиент без имейл или без съгласие не получава', async () => {
    const stopId = await stopFor({ email: 'tardi@cliente.invalid' });
    await complete(stopId, 3);
    await h.db.stop.update({
      where: { id: stopId },
      data: { completedAt: new Date(Date.now() - 7 * 3_600_000) },
    });
    const before = mailer.sent.length;
    await runDue();
    assert.equal(mailer.sent.length, before + 1);

    const noMail = await stopFor({});
    await complete(noMail, 0);
    const optOut = await stopFor({ email: 'no@cliente.invalid', podEmail: false });
    await complete(optOut, 0);
    await runDue();
    assert.equal(mailer.sent.length, before + 1);
  });

  test('56: повторно от офиса — роля, чакаща задача, без адрес, чужда фирма', async () => {
    const stopId = await stopFor({ email: 'di-nuovo@cliente.invalid' });
    await complete(stopId, 0);
    await runDue();
    const sent = mailer.sent.length;

    const v = await call(h, 'POST', `/api/v1/stops/${stopId}/pod-email`, { cookie: viewer });
    assert.equal(v.status, 403);
    const foreign = await call(h, 'POST', `/api/v1/stops/${stopId}/pod-email`, { cookie: dispB });
    assert.equal(foreign.status, 404);

    const ok = await call(h, 'POST', `/api/v1/stops/${stopId}/pod-email`, { cookie: disp });
    assert.equal(ok.status, 202, JSON.stringify(ok.json));
    const again = await call(h, 'POST', `/api/v1/stops/${stopId}/pod-email`, { cookie: disp });
    assert.equal(again.status, 409);
    assert.equal(again.json.error, 'POD_PENDING');
    await runDue();
    assert.equal(mailer.sent.length, sent + 1, 'повторното тръгва, въпреки podEmailedAt');
    assert.notEqual(mailer.sent.at(-1)!.idempotencyKey, mailer.sent.at(-2)!.idempotencyKey);

    const noMail = await stopFor({});
    await complete(noMail, 0);
    const none = await call(h, 'POST', `/api/v1/stops/${noMail}/pod-email`, { cookie: disp });
    assert.equal(none.status, 409);
    assert.equal(none.json.error, 'NO_EMAIL');
  });

  test('56: задача, паднала 5 пъти, не заключва повторното; задача в ход — още POD_PENDING', async () => {
    const stopId = await stopFor({ email: 'casella-piena@cliente.invalid' });
    await complete(stopId, 0);
    const forStop = {
      kind: 'POD_EMAIL',
      doneAt: null,
      payload: { path: ['stopId'], equals: stopId },
    };
    // Brevo refused every attempt: the job is dead, but never done.
    await h.db.job.updateMany({
      where: forStop,
      data: { attempts: 5, lockedAt: null, lastError: 'Error' },
    });
    const ok = await call(h, 'POST', `/api/v1/stops/${stopId}/pod-email`, { cookie: disp });
    assert.equal(ok.status, 202, JSON.stringify(ok.json));
    // The new one is on its last attempt right now: a second click still waits for it.
    await h.db.job.updateMany({
      where: { ...forStop, lastError: null },
      data: { attempts: 5, lockedAt: new Date() },
    });
    const busy = await call(h, 'POST', `/api/v1/stops/${stopId}/pod-email`, { cookie: disp });
    assert.equal(busy.status, 409);
    assert.equal(busy.json.error, 'POD_PENDING');
  });

  test('56: без настроен Brevo задачи не се създават, а офисът получава MAIL_OFF', async () => {
    const off = await startHarness();
    try {
      const C = await seedCompany(off, 'gamma');
      const d = await login(off, C.users.DISPATCHER);
      const t = await call(off, 'POST', '/api/v1/trips', {
        cookie: d,
        body: { date: '2026-12-02', stops: [{ kind: 'DELIVERY', name: 'X', address: 'Via Y 1' }] },
      });
      const stopId = (t.json.trip as { stops: { id: string }[] }).stops[0]!.id;
      const r = await call(off, 'POST', `/api/v1/stops/${stopId}/pod-email`, { cookie: d });
      assert.equal(r.status, 409);
      assert.equal(r.json.error, 'MAIL_OFF');
    } finally {
      await off.close();
      // startHarness truncated the shared test database: the suite above has already finished.
    }
  });
});
