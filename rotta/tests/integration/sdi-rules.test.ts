import { test, before, after, describe } from 'node:test';
import assert from 'node:assert/strict';
import { createLogger } from '../../src/logger.js';
import { encryptSecret } from '../../src/auth/crypto.js';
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
import {
  VAT,
  enableSdi,
  fakeInvoicetronic,
  issuedInvoice,
  type FakeInvoicetronic,
} from './sdi-fixture.js';

/**
 * Правилата на SdI от прегледа на Данъчника (SPEC инв. 106): отказ 00404 е „вече при SdI“ (издадена) — без нов
 * опит, ръчната отметка остава свободна; ръчно отбелязана фактура тръгва само с изрично потвърждение; началото
 * на номерацията на файловете (името е уникално за целия SdI, по всички канали).
 */

const skip = !enabled && 'нужен е TEST_DATABASE_URL към база *_test';
const KEY = `ik_test_${'q'.repeat(32)}`;
const MIN = 60_000;

describe('SdI — дубликат, ръчна отметка, номерация (М39)', { skip }, () => {
  let h: Harness;
  let fake: FakeInvoicetronic;
  let A: SeedCompany;
  let mgr = '';
  let admin = '';
  const work = (now = new Date()) =>
    runSdi({ db: h.db, config: h.config, logger: createLogger() }, now);

  before(async () => {
    fake = await fakeInvoicetronic();
    h = await startHarness({ invoicetronicUrl: fake.url });
    A = await seedCompany(h, 'sdi-rules');
    await h.db.company.update({ where: { id: A.id }, data: { vatNumber: `IT${VAT}` } });
    await enableSdi(h, A.id, A.users.OWNER.id);
    await h.db.sdiAccount.create({
      data: {
        companyId: A.id,
        keyEnc: encryptSecret(KEY, h.config.settingsKey, `${A.id}:sdi`),
        mode: 'TEST',
        keyLast4: 'qqqq',
        setAt: new Date(),
      },
    });
    mgr = await login(h, A.users.MANAGER);
    admin = await login(h, A.users.ADMIN);
  });
  after(async () => {
    await h?.close();
    await fake?.close();
  });

  test('106: 00404 → DUPLICATE: без нов опит, ръчната отметка е свободна', async () => {
    const inv = await issuedInvoice(h, A.id, 1);
    fake.on('POST /send', () => ({ status: 201, json: { id: 77 } }));
    fake.on('GET /send/:id', () => ({ status: 200, json: { id: 77, latest_state: 'Scartato' } }));
    fake.on('GET /update', () => ({
      status: 200,
      json: [{ state: 'Scartato', errors: [{ code: '00404', description: 'Fattura duplicata' }] }],
    }));
    const s = await call(h, 'POST', `/api/v1/invoices/${inv.id}/sdi`, { cookie: mgr });
    assert.equal(s.status, 202);
    await work();
    await work(new Date(Date.now() + 11 * MIN));
    const row = await h.db.sdiSubmission.findUniqueOrThrow({
      where: { id: (s.json.submission as { id: string }).id },
    });
    assert.equal(row.status, 'DUPLICATE');
    const again = await call(h, 'POST', `/api/v1/invoices/${inv.id}/sdi`, { cookie: mgr });
    assert.equal(again.status, 409);
    assert.equal(again.json.error, 'SDI_ALREADY_SENT');
    const manual = await call(h, 'POST', `/api/v1/invoices/${inv.id}/status`, {
      cookie: mgr,
      body: { sent: true },
    });
    assert.equal(manual.status, 200, JSON.stringify(manual.json));
  });

  test('106: ръчно отбелязана → 409 MARKED_SENT, с изрично потвърждение → 202', async () => {
    const inv = await issuedInvoice(h, A.id, 2, { sentAt: new Date() });
    const no = await call(h, 'POST', `/api/v1/invoices/${inv.id}/sdi`, { cookie: mgr });
    assert.equal(no.status, 409);
    assert.equal(no.json.error, 'MARKED_SENT');
    const bad = await call(h, 'POST', `/api/v1/invoices/${inv.id}/sdi`, {
      cookie: mgr,
      body: { confirmNotAtSdi: false },
    });
    assert.equal(bad.status, 400);
    const yes = await call(h, 'POST', `/api/v1/invoices/${inv.id}/sdi`, {
      cookie: mgr,
      body: { confirmNotAtSdi: true },
    });
    assert.equal(yes.status, 202, JSON.stringify(yes.json));
    const audit = await h.db.auditLog.findFirst({
      where: { companyId: A.id, action: 'sdi.send', entityId: inv.id },
      orderBy: { id: 'desc' },
    });
    assert.equal((audit?.meta as { confirmNotAtSdi?: boolean } | null)?.confirmNotAtSdi, true);
  });

  test('106: началото на номерацията — само напред, ADMIN+, в одита', async () => {
    const g = await call(h, 'GET', '/api/v1/sdi', { cookie: mgr });
    const seq = (await h.db.company.findUniqueOrThrow({ where: { id: A.id } })).sdiSeq;
    const next = (seq + 1).toString(36).toUpperCase().padStart(5, '0');
    assert.equal(g.json.nextProgressivo, next);
    const asMgr = await call(h, 'PUT', '/api/v1/sdi/sequence', {
      cookie: mgr,
      body: { lastUsed: '00ZZZ' },
    });
    assert.equal(asMgr.status, 403);
    assert.equal(
      (await call(h, 'PUT', '/api/v1/sdi/sequence', { cookie: admin, body: { lastUsed: 'a<b' } }))
        .status,
      400,
    );
    const back = await call(h, 'PUT', '/api/v1/sdi/sequence', {
      cookie: admin,
      body: { lastUsed: '00000' },
    });
    assert.equal(back.status, 409);
    assert.equal(back.json.error, 'SEQ_BACKWARDS');
    const ok = await call(h, 'PUT', '/api/v1/sdi/sequence', {
      cookie: admin,
      body: { lastUsed: '00zzz' },
    });
    assert.equal(ok.status, 200, JSON.stringify(ok.json));
    assert.equal(ok.json.nextProgressivo, '01000');
    assert.equal(
      (await h.db.company.findUniqueOrThrow({ where: { id: A.id } })).sdiSeq,
      parseInt('ZZZ', 36),
    );
    assert.ok(
      await h.db.auditLog.findFirst({ where: { companyId: A.id, action: 'sdi.sequence.set' } }),
    );
  });
});
