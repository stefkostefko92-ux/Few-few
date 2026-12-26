import { test, before, after, describe } from 'node:test';
import assert from 'node:assert/strict';
import { createLogger } from '../../src/logger.js';
import { encryptSecret } from '../../src/auth/crypto.js';
import { runSdi, syncSdiInbox } from '../../src/sdi/worker.js';
import {
  enabled,
  startHarness,
  seedCompany,
  login,
  call,
  type Harness,
  type SeedCompany,
} from './harness.js';
import { reauth } from './api-fixture.js';
import {
  VAT,
  enableSdi,
  fakeInvoicetronic,
  issuedInvoice,
  type FakeInvoicetronic,
} from './sdi-fixture.js';

/**
 * Възстановяването на SdI (SPEC инв. 106, ревюто на Кодаджията): временна грешка не решава окончателно —
 * търсенето по името, историята на отказа и проверката при 403 чакат; спряната проверка се подновява с ключ за
 * същата среда и не заключва ръчната отметка; списъкът на получените не губи записи над 10 страници.
 */

const skip = !enabled && 'нужен е TEST_DATABASE_URL към база *_test';
const KEY = `ik_test_${'v'.repeat(32)}`;
const MIN = 60_000;
const H = 60 * MIN;

describe('SdI — възстановяване след временни грешки (М39)', { skip }, () => {
  let h: Harness;
  let fake: FakeInvoicetronic;
  let A: SeedCompany;
  let admin = '';
  let mgr = '';
  const logger = createLogger();
  const work = (now: Date) => runSdi({ db: h.db, config: h.config, logger }, now);
  const sub = (id: string) => h.db.sdiSubmission.findUniqueOrThrow({ where: { id } });
  const send = async (invoiceId: string) =>
    (await call(h, 'POST', `/api/v1/invoices/${invoiceId}/sdi`, { cookie: mgr })).json
      .submission as { id: string };

  before(async () => {
    fake = await fakeInvoicetronic();
    h = await startHarness({ invoicetronicUrl: fake.url });
    A = await seedCompany(h, 'sdi-recovery');
    await h.db.company.update({ where: { id: A.id }, data: { vatNumber: `IT${VAT}` } });
    await enableSdi(h, A.id, A.users.OWNER.id);
    await h.db.sdiAccount.create({
      data: {
        companyId: A.id,
        keyEnc: encryptSecret(KEY, h.config.settingsKey, `${A.id}:sdi`),
        mode: 'TEST',
        keyLast4: 'vvvv',
        setAt: new Date(),
      },
    });
    admin = await login(h, A.users.ADMIN);
    mgr = await login(h, A.users.MANAGER);
  });
  after(async () => {
    await h?.close();
    await fake?.close();
  });

  test('106: търсенето след повторите пада → опитът чака (без нов POST); после намерен → SENT', async () => {
    const inv = await issuedInvoice(h, A.id, 1);
    fake.on('POST /send', () => ({ status: 503, json: { title: 'Down' } }));
    fake.on('GET /send', () => ({ status: 503, json: { title: 'Down' } }));
    const s = await send(inv.id);
    const t0 = Date.now();
    for (const at of [0, 2, 8, 40, 170, 600]) await work(new Date(t0 + at * MIN));
    let row = await sub(s.id);
    assert.equal(row.status, 'QUEUED', 'временна грешка при търсенето не е „не стигна“');
    assert.equal(row.nextAttemptAt?.getTime(), t0 + 600 * MIN + 6 * H);
    const posts = fake.calls.filter((c) => c.method === 'POST' && c.path === '/send').length;
    fake.on('GET /send', (c) => ({
      status: 200,
      json: [{ id: 55, file_name: c.query.get('file_name'), latest_state: 'Inviato' }],
    }));
    await work(new Date(t0 + 600 * MIN + 6 * H + MIN));
    row = await sub(s.id);
    assert.equal(row.status, 'SENT');
    assert.equal(row.remoteId, 55);
    assert.equal(
      fake.calls.filter((c) => c.method === 'POST' && c.path === '/send').length,
      posts,
      'в търсенето файлът не тръгва пак',
    );
  });

  test('106: 4 неуспешни търсения → FAILED UNREACHABLE', async () => {
    const inv = await issuedInvoice(h, A.id, 2);
    fake.on('POST /send', () => ({ status: 503, json: { title: 'Down' } }));
    fake.on('GET /send', () => ({ status: 503, json: { title: 'Down' } }));
    const s = await send(inv.id);
    const t0 = Date.now();
    for (const at of [0, 2, 8, 40, 170, 600]) await work(new Date(t0 + at * MIN));
    // Първото търсене е в 600-ата минута; второто и третото чакат по 6 h, четвъртото решава.
    for (let i = 1; i <= 2; i++) {
      await work(new Date(t0 + 600 * MIN + i * 6 * H + MIN));
      assert.equal((await sub(s.id)).status, 'QUEUED', `търсене ${i + 1}`);
    }
    await work(new Date(t0 + 600 * MIN + 3 * 6 * H + 2 * MIN));
    const row = await sub(s.id);
    assert.equal(row.status, 'FAILED');
    assert.equal(row.error, 'UNREACHABLE');
  });

  test('106: „Scartato“ без история (503) не решава — проверката продължава; после 00404 → DUPLICATE', async () => {
    const inv = await issuedInvoice(h, A.id, 3);
    fake.on('POST /send', () => ({ status: 201, json: { id: 61 } }));
    fake.on('GET /send/:id', () => ({ status: 200, json: { id: 61, latest_state: 'Scartato' } }));
    fake.on('GET /update', () => ({ status: 503, json: { title: 'Down' } }));
    const s = await send(inv.id);
    const t0 = Date.now();
    await work(new Date(t0));
    await work(new Date(t0 + 11 * MIN));
    let row = await sub(s.id);
    assert.equal(row.status, 'SENT');
    assert.ok(row.nextAttemptAt, 'следваща проверка');
    fake.on('GET /update', () => ({
      status: 200,
      json: [{ state: 'Scartato', errors: [{ code: '00404', description: 'Duplicata' }] }],
    }));
    await work(new Date(t0 + 30 * MIN));
    row = await sub(s.id);
    assert.equal(row.status, 'DUPLICATE');
  });

  test('106: 403 при проверката чака; 401 спира — ръчната отметка е свободна; нов ключ подновява', async () => {
    const inv = await issuedInvoice(h, A.id, 4);
    fake.on('POST /send', () => ({ status: 201, json: { id: 71 } }));
    fake.on('GET /send/:id', () => ({ status: 403, json: { code: 'usage_limit_exceeded' } }));
    const s = await send(inv.id);
    const t0 = Date.now();
    await work(new Date(t0));
    await work(new Date(t0 + 11 * MIN));
    let row = await sub(s.id);
    assert.equal(row.status, 'SENT');
    assert.ok(row.nextAttemptAt, '403 е временно');
    fake.on('GET /send/:id', () => ({ status: 401, json: { title: 'Unauthorized' } }));
    await work(new Date(t0 + 30 * MIN));
    row = await sub(s.id);
    assert.equal(row.nextAttemptAt, null);
    assert.equal(row.error, 'KEY');

    fake.on('GET /status', () => ({ status: 200, json: { operation_left: 5 } }));
    const put = await call(h, 'PUT', '/api/v1/sdi/key', {
      cookie: admin,
      body: { key: `ik_test_${'w'.repeat(32)}`, ...(await reauth(h, A.users.ADMIN)) },
    });
    assert.equal(put.status, 200, JSON.stringify(put.json));
    row = await sub(s.id);
    assert.ok(row.nextAttemptAt, 'новият ключ за същата среда подновява проверката');
    assert.equal(row.error, null);
    fake.on('GET /send/:id', () => ({
      status: 200,
      json: { id: 71, latest_state: 'Consegnato', last_update: '2026-12-06T10:00:00Z' },
    }));
    await work(new Date(Date.now() + MIN));
    assert.equal((await sub(s.id)).status, 'DELIVERED');

    // Друга фактура: спряна проверка не заключва ръчната отметка.
    const other = await issuedInvoice(h, A.id, 5);
    fake.on('POST /send', () => ({ status: 201, json: { id: 72 } }));
    fake.on('GET /send/:id', () => ({ status: 404, json: { title: 'Not Found' } }));
    const s2 = await send(other.id);
    const t1 = Date.now();
    await work(new Date(t1));
    const locked = await call(h, 'POST', `/api/v1/invoices/${other.id}/status`, {
      cookie: mgr,
      body: { sent: true },
    });
    assert.equal(locked.status, 409, 'докато SdI движи състоянието');
    await work(new Date(t1 + 11 * MIN));
    assert.equal((await sub(s2.id)).error, 'NOT_FOUND');
    const manual = await call(h, 'POST', `/api/v1/invoices/${other.id}/status`, {
      cookie: mgr,
      body: { sent: true },
    });
    assert.equal(manual.status, 200, JSON.stringify(manual.json));
  });

  test('106: списъкът над 10 страници — следващото четене тръгва от последния прочетен, не от „сега“', async () => {
    const base = Date.parse('2026-11-01T00:00:00Z');
    const at = (n: number) => new Date(base + n * 1000).toISOString();
    fake.on('GET /receive', (c) => {
      const page = Number(c.query.get('page'));
      const items = Array.from({ length: 100 }, (_, k) => {
        const n = (page - 1) * 100 + k + 1;
        return {
          id: 10_000 + n,
          committente: `IT${VAT}`,
          prestatore: 'IT07654321098',
          nome_prestatore: 'Fornitore',
          identifier: `SDI${n}`,
          file_name: `IT07654321098_${n}.xml`,
          date_sent: at(n),
          last_update: at(n),
          documents: [],
        };
      });
      return { status: 200, json: items };
    });
    const now = new Date();
    await syncSdiInbox({ db: h.db, config: h.config, logger }, now);
    const a = await h.db.sdiAccount.findUniqueOrThrow({ where: { companyId: A.id } });
    assert.equal(a.inboxSyncedTo?.toISOString(), at(1000));
    assert.equal(await h.db.sdiInbox.count({ where: { companyId: A.id } }), 1000);

    fake.on('GET /receive', () => ({ status: 200, json: [] }));
    await syncSdiInbox({ db: h.db, config: h.config, logger }, now);
    const q = fake.calls.filter((c) => c.path === '/receive').at(-1)?.query;
    assert.equal(
      q?.get('last_update_from'),
      new Date(Date.parse(at(1000)) - 15 * MIN).toISOString(),
    );
    const b = await h.db.sdiAccount.findUniqueOrThrow({ where: { companyId: A.id } });
    assert.equal(b.inboxSyncedTo?.toISOString(), now.toISOString(), 'непълна страница → сега');
  });
});
