import { test, before, after, describe } from 'node:test';
import assert from 'node:assert/strict';
import { Writable } from 'node:stream';
import { createLogger } from '../../src/logger.js';
import { runSdi } from '../../src/sdi/worker.js';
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
  basic,
  enableSdi,
  fakeInvoicetronic,
  issuedInvoice,
  type FakeInvoicetronic,
} from './sdi-fixture.js';

/**
 * SdI през Invoicetronic с ключа на фирмата (SPEC инв. 106): ключът, изпращането на точния файл, резултатът,
 * новият опит след отказ, повторите и спирането. Ключът и XML-ът не излизат в отговори, одит и лог.
 */

const skip = !enabled && 'нужен е TEST_DATABASE_URL към база *_test';
const KEY = `ik_test_${'k'.repeat(28)}live`;
const MIN = 60_000;

describe('SdI — активният цикъл (М39)', { skip }, () => {
  let h: Harness;
  let fake: FakeInvoicetronic;
  let A: SeedCompany;
  let B: SeedCompany;
  let admin = '';
  let mgr = '';
  const logs: string[] = [];
  const logger = createLogger(
    new Writable({
      write(chunk, _e, cb) {
        logs.push(String(chunk));
        cb();
      },
    }),
  );
  const work = (now = new Date()) => runSdi({ db: h.db, config: h.config, logger }, now);

  before(async () => {
    fake = await fakeInvoicetronic();
    h = await startHarness({ invoicetronicUrl: fake.url });
    A = await seedCompany(h, 'sdi-a');
    B = await seedCompany(h, 'sdi-b');
    await h.db.company.update({ where: { id: A.id }, data: { vatNumber: `IT${VAT}` } });
    admin = await login(h, A.users.ADMIN);
    mgr = await login(h, A.users.MANAGER);
  });
  after(async () => {
    await h?.close();
    await fake?.close();
  });

  const putKey = async (key: string) =>
    call(h, 'PUT', '/api/v1/sdi/key', {
      cookie: admin,
      body: { key, ...(await reauth(h, A.users.ADMIN)) },
    });

  test('106: изключен модул — ключ и изпращане 409, GET /sdi казва изключен', async () => {
    const g = await call(h, 'GET', '/api/v1/sdi', { cookie: mgr });
    assert.equal(g.status, 200);
    assert.deepEqual(g.json, { enabled: false, account: null });
    assert.equal((await putKey(KEY)).status, 409);
    const inv = await issuedInvoice(h, A.id, 1);
    const s = await call(h, 'POST', `/api/v1/invoices/${inv.id}/sdi`, { cookie: mgr });
    assert.equal(s.status, 409);
    assert.equal(s.json.error, 'MODULE_OFF');
  });

  test('106: ключът — ADMIN с повторен вход, проверен в Invoicetronic, шифрован, никога навън', async () => {
    await enableSdi(h, A.id, A.users.OWNER.id);
    const asMgr = await call(h, 'PUT', '/api/v1/sdi/key', { cookie: mgr, body: { key: KEY } });
    assert.equal(asMgr.status, 403);
    assert.equal((await putKey('sk_live_altro0123456789')).status, 400);
    const noReauth = await call(h, 'PUT', '/api/v1/sdi/key', { cookie: admin, body: { key: KEY } });
    assert.equal(noReauth.status, 401);
    fake.on('GET /status', () => ({ status: 401, json: { title: 'Unauthorized' } }));
    const bad = await putKey(KEY);
    assert.equal(bad.status, 422);
    assert.equal(bad.json.error, 'SDI_KEY_INVALID');
    fake.on('GET /status', () => ({ status: 200, json: { operation_left: 10 } }));
    const ok = await putKey(KEY);
    assert.equal(ok.status, 200, JSON.stringify(ok.json));
    assert.deepEqual((ok.json.account as { mode: string; last4: string }).mode, 'TEST');
    assert.equal((ok.json.account as { last4: string }).last4, 'live');
    assert.equal(fake.calls.at(-1)?.auth, basic(KEY));
    const row = await h.db.sdiAccount.findUniqueOrThrow({ where: { companyId: A.id } });
    assert.ok(!row.keyEnc.includes(KEY) && !row.keyEnc.includes('kkkk'));
    const g = await call(h, 'GET', '/api/v1/sdi', { cookie: mgr });
    assert.equal(g.json.enabled, true);
    assert.ok(!JSON.stringify(g.json).includes(KEY));
    const audits = await h.db.auditLog.findMany({
      where: { companyId: A.id, action: { startsWith: 'sdi.' } },
    });
    assert.ok(audits.some((a) => a.action === 'sdi.key.set'));
    assert.ok(!JSON.stringify(audits.map((a) => [a.action, a.meta])).includes(KEY));
  });

  test('106: изпращане — файлът байт по байт, Idempotency-Key, validate и без подпис; „Consegnato“ пише датата', async () => {
    const inv = await issuedInvoice(h, A.id, 2);
    fake.on('POST /send', (c) => ({
      status: 201,
      json: { id: 4242, file_name: (c.body as { file_name: string }).file_name },
    }));
    const s = await call(h, 'POST', `/api/v1/invoices/${inv.id}/sdi`, { cookie: mgr });
    assert.equal(s.status, 202, JSON.stringify(s.json));
    const sub = s.json.submission as { id: string; status: string; attempt: number };
    assert.equal(sub.status, 'QUEUED');
    assert.equal(sub.attempt, 1);
    const again = await call(h, 'POST', `/api/v1/invoices/${inv.id}/sdi`, { cookie: mgr });
    assert.equal(again.status, 409);
    assert.equal(again.json.error, 'SDI_ALREADY_SENT');

    await work();
    const post = fake.calls.find((c) => c.method === 'POST' && c.path === '/send');
    assert.ok(post, 'POST /send');
    assert.equal(post.query.get('validate'), 'true');
    assert.equal(post.query.get('signature'), 'None');
    assert.equal(post.idem, sub.id);
    assert.equal(post.auth, basic(KEY));
    assert.deepEqual(post.body, { file_name: inv.fileName, payload: inv.xml, encoding: 'Xml' });
    let row = await h.db.sdiSubmission.findUniqueOrThrow({ where: { id: sub.id } });
    assert.equal(row.status, 'SENT');
    assert.equal(row.remoteId, 4242);

    fake.on('GET /send/:id', () => ({
      status: 200,
      json: {
        id: 4242,
        identifier: '12345678',
        latest_state: 'Consegnato',
        last_update: '2026-12-02T10:00:00Z',
      },
    }));
    await work(new Date(Date.now() + 11 * MIN));
    row = await h.db.sdiSubmission.findUniqueOrThrow({ where: { id: sub.id } });
    assert.equal(row.status, 'DELIVERED');
    assert.equal(row.identifier, '12345678');
    const invoice = await h.db.invoice.findUniqueOrThrow({ where: { id: inv.id } });
    assert.equal(invoice.sentAt?.toISOString(), '2026-12-02T10:00:00.000Z');
    assert.equal(invoice.xml, inv.xml);

    const manual = await call(h, 'POST', `/api/v1/invoices/${inv.id}/status`, {
      cookie: mgr,
      body: { sent: false },
    });
    assert.equal(manual.status, 409);
    assert.equal(manual.json.error, 'SDI_MANAGED');
    const list = await call(h, 'GET', `/api/v1/invoices/${inv.id}/sdi`, { cookie: mgr });
    assert.equal(list.status, 200);
    const text = JSON.stringify(list.json);
    assert.ok(
      !text.includes(KEY) && !text.includes('<p:FatturaElettronica'),
      'без ключа и без XML-а',
    );
  });

  test('106: отказ на SdI → грешките; нов опит с нов ProgressivoInvio, фактурата не се пипа', async () => {
    const inv = await issuedInvoice(h, A.id, 3);
    let remote = 5000;
    fake.on('POST /send', () => ({ status: 201, json: { id: ++remote } }));
    fake.on('GET /send/:id', () => ({
      status: 200,
      json: { id: remote, latest_state: 'Scartato', last_update: '2026-12-02T11:00:00Z' },
    }));
    fake.on('GET /update', () => ({
      status: 200,
      json: [
        {
          state: 'Scartato',
          description: 'Scartata',
          errors: [{ code: '00305', description: 'IdFiscaleIVA del cessionario non valido' }],
        },
      ],
    }));
    const first = (await call(h, 'POST', `/api/v1/invoices/${inv.id}/sdi`, { cookie: mgr })).json
      .submission as { id: string };
    await work();
    await work(new Date(Date.now() + 11 * MIN));
    const rejected = await h.db.sdiSubmission.findUniqueOrThrow({ where: { id: first.id } });
    assert.equal(rejected.status, 'REJECTED');
    assert.deepEqual(rejected.errors, [
      { code: '00305', description: 'IdFiscaleIVA del cessionario non valido' },
    ]);

    const seqBefore = (await h.db.company.findUniqueOrThrow({ where: { id: A.id } })).sdiSeq;
    const r = await call(h, 'POST', `/api/v1/invoices/${inv.id}/sdi`, { cookie: mgr });
    assert.equal(r.status, 202);
    const second = await h.db.sdiSubmission.findUniqueOrThrow({
      where: { id: (r.json.submission as { id: string }).id },
    });
    assert.equal(second.attempt, 2);
    const prog = (seqBefore + 1).toString(36).toUpperCase().padStart(5, '0');
    assert.equal(second.progressivo, prog);
    assert.equal(second.fileName, `IT${VAT}_${prog}.xml`);
    assert.equal(
      second.xml,
      inv.xml.replace(/<ProgressivoInvio>[^<]+</, `<ProgressivoInvio>${prog}<`),
    );
    assert.equal((await h.db.invoice.findUniqueOrThrow({ where: { id: inv.id } })).xml, inv.xml);
    assert.equal(
      (await h.db.company.findUniqueOrThrow({ where: { id: A.id } })).sdiSeq,
      seqBefore + 1,
    );
  });

  test('106: 422 → INVALID; 503 → нов опит след 1 min; след 5 — търсене по името', async () => {
    const bad = await issuedInvoice(h, A.id, 4);
    fake.on('POST /send', () => ({
      status: 422,
      json: { title: 'Validation', errors: { Numero: ['formato non valido'] } },
    }));
    const s = (await call(h, 'POST', `/api/v1/invoices/${bad.id}/sdi`, { cookie: mgr })).json
      .submission as { id: string };
    await work();
    const invalid = await h.db.sdiSubmission.findUniqueOrThrow({ where: { id: s.id } });
    assert.equal(invalid.status, 'INVALID');
    assert.deepEqual(invalid.errors, [{ code: 'Numero', description: 'formato non valido' }]);

    const down = await issuedInvoice(h, A.id, 5);
    fake.on('POST /send', () => ({ status: 503, json: { title: 'Down' } }));
    fake.on('GET /send', () => ({ status: 200, json: [] }));
    const d = (await call(h, 'POST', `/api/v1/invoices/${down.id}/sdi`, { cookie: mgr })).json
      .submission as { id: string };
    const t0 = Date.now();
    await work(new Date(t0));
    let row = await h.db.sdiSubmission.findUniqueOrThrow({ where: { id: d.id } });
    assert.equal(row.status, 'QUEUED');
    assert.equal(row.tries, 1);
    assert.equal(row.nextAttemptAt?.getTime(), t0 + MIN);
    for (const at of [2, 8, 40, 170, 600]) await work(new Date(t0 + at * MIN));
    row = await h.db.sdiSubmission.findUniqueOrThrow({ where: { id: d.id } });
    assert.equal(row.status, 'FAILED');
    assert.equal(row.error, 'UNREACHABLE');
    const lookup = fake.calls.filter((c) => c.method === 'GET' && c.path === '/send');
    assert.equal(lookup.at(-1)?.query.get('file_name'), down.fileName);
    assert.ok(
      !logs.join('\n').includes(KEY) && !logs.join('\n').includes('FatturaElettronica'),
      'логът без ключа и XML-а',
    );
  });

  test('106: ръчно изпратена → MARKED_SENT; чужда → 404; чернова → NOT_ISSUED', async () => {
    const marked = await issuedInvoice(h, A.id, 6, { sentAt: new Date() });
    const m = await call(h, 'POST', `/api/v1/invoices/${marked.id}/sdi`, { cookie: mgr });
    assert.equal(m.status, 409);
    assert.equal(m.json.error, 'MARKED_SENT');
    const foreign = await issuedInvoice(h, B.id, 1);
    assert.equal(
      (await call(h, 'POST', `/api/v1/invoices/${foreign.id}/sdi`, { cookie: mgr })).status,
      404,
    );
    assert.equal(
      (await call(h, 'GET', `/api/v1/invoices/${foreign.id}/sdi`, { cookie: mgr })).status,
      404,
    );
    const draft = await h.db.invoice.create({ data: { companyId: A.id, issueDate: new Date() } });
    const r = await call(h, 'POST', `/api/v1/invoices/${draft.id}/sdi`, { cookie: mgr });
    assert.equal(r.status, 409);
    assert.equal(r.json.error, 'NOT_ISSUED');
  });

  test('106: изключване на модула и махане на ключа спират чакащите', async () => {
    const one = await issuedInvoice(h, A.id, 7);
    const q = (await call(h, 'POST', `/api/v1/invoices/${one.id}/sdi`, { cookie: mgr })).json
      .submission as { id: string };
    const owner = await login(h, A.users.OWNER);
    const off = await call(h, 'POST', '/api/v1/modules/SDI/disable', {
      cookie: owner,
      body: await reauth(h, A.users.OWNER),
    });
    assert.equal(off.status, 200, JSON.stringify(off.json));
    let row = await h.db.sdiSubmission.findUniqueOrThrow({ where: { id: q.id } });
    assert.equal(row.status, 'FAILED');
    assert.equal(row.error, 'MODULE_OFF');

    await enableSdi(h, A.id, A.users.OWNER.id);
    const two = await issuedInvoice(h, A.id, 8);
    const q2 = (await call(h, 'POST', `/api/v1/invoices/${two.id}/sdi`, { cookie: mgr })).json
      .submission as { id: string };
    // Махането не иска повторен вход — като отмяната на API ключ (изтекъл ключ се маха лесно).
    const del = await call(h, 'DELETE', '/api/v1/sdi/key', { cookie: admin });
    assert.equal(del.status, 200, JSON.stringify(del.json));
    row = await h.db.sdiSubmission.findUniqueOrThrow({ where: { id: q2.id } });
    assert.equal(row.status, 'FAILED');
    assert.equal(row.error, 'NO_KEY');
    const none = await call(h, 'POST', `/api/v1/invoices/${two.id}/sdi`, { cookie: mgr });
    assert.equal(none.status, 409);
    assert.equal(none.json.error, 'SDI_NO_KEY');
  });
});
