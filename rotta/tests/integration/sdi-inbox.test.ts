import { test, before, after, describe } from 'node:test';
import assert from 'node:assert/strict';
import { createLogger } from '../../src/logger.js';
import { encryptSecret } from '../../src/auth/crypto.js';
import { purgeSdiInbox, syncSdiInbox } from '../../src/sdi/worker.js';
import { SDI_INBOX_MONTHS } from '../../src/contract/retention.js';
import {
  enabled,
  startHarness,
  seedCompany,
  login,
  call,
  createUser,
  type Harness,
  type SeedCompany,
} from './harness.js';
import { exportData } from './export-fixture.js';
import { VAT, basic, enableSdi, fakeInvoicetronic, type FakeInvoicetronic } from './sdi-fixture.js';

/**
 * Получените фактури (SPEC инв. 106): само тези за фирмата (ключът може да е на счетоводител с много фирми), само
 * данните от списъка; файлът се сваля при поискване и не се пази; влизат в износа без ключа.
 */

const skip = !enabled && 'нужен е TEST_DATABASE_URL към база *_test';
const KEY = `ik_live_${'r'.repeat(32)}`;

const item = (id: number, committente: string, over: object = {}) => ({
  id,
  committente,
  prestatore: 'IT07654321098',
  nome_prestatore: 'Subvettore Rossi S.r.l.',
  identifier: `SDI${id}`,
  file_name: `IT07654321098_${id}.xml`,
  date_sent: '2026-12-03T08:00:00Z',
  last_update: '2026-12-03T08:00:00Z',
  documents: [{ number: `F-${id}`, date: '2026-12-02T00:00:00Z' }],
  encoding: 'Xml',
  payload: '',
  ...over,
});

describe('SdI — получените фактури (М39)', { skip }, () => {
  let h: Harness;
  let fake: FakeInvoicetronic;
  let A: SeedCompany;
  let B: SeedCompany;
  let mgr = '';
  const logger = createLogger();
  const sync = (now = new Date()) => syncSdiInbox({ db: h.db, config: h.config, logger }, now);

  before(async () => {
    fake = await fakeInvoicetronic();
    h = await startHarness({ invoicetronicUrl: fake.url });
    A = await seedCompany(h, 'inbox-a');
    B = await seedCompany(h, 'inbox-b');
    await h.db.company.update({ where: { id: A.id }, data: { vatNumber: `IT${VAT}` } });
    await enableSdi(h, A.id, A.users.OWNER.id);
    await h.db.sdiAccount.create({
      data: {
        companyId: A.id,
        keyEnc: encryptSecret(KEY, h.config.settingsKey, `${A.id}:sdi`),
        mode: 'LIVE',
        keyLast4: 'rrrr',
        setAt: new Date(),
      },
    });
    await h.db.carrier.create({
      data: { companyId: A.id, name: 'Rossi', vatNumber: 'IT07654321098' },
    });
    mgr = await login(h, A.users.MANAGER);
  });
  after(async () => {
    await h?.close();
    await fake?.close();
  });

  test('106: само фактурите за фирмата, без съдържанието, без дубликати; подизпълнителят по ДДС номера', async () => {
    fake.on('GET /receive', (c) =>
      c.query.get('page') === '1'
        ? { status: 200, json: [item(11, VAT), item(12, '09999999999'), item(13, `IT${VAT}`)] }
        : { status: 200, json: [] },
    );
    await sync();
    await sync();
    const first = fake.calls.find((c) => c.path === '/receive');
    assert.ok(first);
    assert.equal(first.auth, basic(KEY));
    assert.equal(first.query.get('committente'), VAT);
    assert.notEqual(first.query.get('include_payload'), 'true');
    assert.ok(first.query.get('last_update_from'), 'прозорец, не „непрочетени“');
    const rows = await h.db.sdiInbox.findMany({
      where: { companyId: A.id },
      orderBy: { remoteId: 'asc' },
    });
    assert.deepEqual(
      rows.map((r) => r.remoteId),
      [11, 13],
    );
    const r = await call(h, 'GET', '/api/v1/sdi/inbox', { cookie: mgr });
    assert.equal(r.status, 200);
    const list = r.json.invoices as {
      supplierName: string;
      carrierId: string | null;
      documents: unknown;
    }[];
    assert.equal(list.length, 2);
    assert.equal(list[0]!.supplierName, 'Subvettore Rossi S.r.l.');
    assert.ok(list[0]!.carrierId);
    const other = await call(h, 'GET', '/api/v1/sdi/inbox', {
      cookie: await login(h, B.users.MANAGER),
    });
    assert.deepEqual(other.json.invoices, []);
  });

  test('106: файлът — при поискване, attachment, nosniff, одит; чужд → 404; .p7m — байтовете', async () => {
    const row = await h.db.sdiInbox.findFirstOrThrow({ where: { companyId: A.id, remoteId: 11 } });
    fake.on('GET /receive/:id', (c) =>
      c.path === '/receive/11'
        ? {
            status: 200,
            json: item(11, VAT, { payload: '<FatturaElettronica>ok</FatturaElettronica>' }),
          }
        : {
            status: 200,
            json: item(13, VAT, {
              encoding: 'Base64',
              file_name: 'IT07654321098_13.xml.p7m',
              payload: Buffer.from([0x30, 0x82, 0x01]).toString('base64'),
            }),
          },
    );
    const res = await fetch(`${h.base}/api/v1/sdi/inbox/${row.id}/xml`, {
      headers: { cookie: mgr, origin: 'https://rotta.test' },
    });
    assert.equal(res.status, 200);
    assert.match(res.headers.get('content-type') ?? '', /application\/xml/);
    assert.match(
      res.headers.get('content-disposition') ?? '',
      /^attachment; filename="IT07654321098_11\.xml"$/,
    );
    assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(await res.text(), '<FatturaElettronica>ok</FatturaElettronica>');
    const after = await h.db.sdiInbox.findUniqueOrThrow({ where: { id: row.id } });
    assert.ok(after.downloadedAt);
    assert.ok(!('xml' in after) && !('payload' in after), 'файлът не се пази');
    assert.ok(
      await h.db.auditLog.findFirst({
        where: { companyId: A.id, action: 'sdi.inbox.download', entityId: row.id },
      }),
    );

    const p7m = await h.db.sdiInbox.findFirstOrThrow({ where: { companyId: A.id, remoteId: 13 } });
    const bin = await fetch(`${h.base}/api/v1/sdi/inbox/${p7m.id}/xml`, {
      headers: { cookie: mgr, origin: 'https://rotta.test' },
    });
    assert.equal(bin.status, 200);
    assert.match(bin.headers.get('content-type') ?? '', /application\/pkcs7-mime/);
    assert.deepEqual([...new Uint8Array(await bin.arrayBuffer())], [0x30, 0x82, 0x01]);

    const other = await login(h, B.users.MANAGER);
    const foreign = await call(h, 'GET', `/api/v1/sdi/inbox/${row.id}/xml`, { cookie: other });
    assert.equal(foreign.status, 404);
  });

  test('106: поддръжката на платформата не сваля получените файлове (Приложение A, чл. 5.1)', async () => {
    const row = await h.db.sdiInbox.findFirstOrThrow({ where: { companyId: A.id, remoteId: 11 } });
    const platform = await createUser(h, 'help-sdi@carbonstealth.test', {
      totp: true,
      platformAdmin: true,
    });
    const g = await call(h, 'POST', '/api/v1/support-grants', {
      cookie: await login(h, A.users.OWNER),
      body: { granteeEmail: platform.email, hours: 1 },
    });
    assert.equal(g.status, 201);
    const sw = await call(h, 'POST', '/api/v1/auth/company', {
      cookie: await login(h, platform),
      body: { companyId: A.id },
    });
    assert.equal(sw.status, 200);
    const pc = `rotta_session=${/rotta_session=([^;]+)/.exec(sw.headers.get('set-cookie') ?? '')?.[1]}`;
    const calls = fake.calls.length;
    const r = await call(h, 'GET', `/api/v1/sdi/inbox/${row.id}/xml`, { cookie: pc });
    assert.equal(r.status, 403);
    assert.equal(fake.calls.length, calls, 'нищо не тръгва към Invoicetronic');
  });

  test('106: получените се трият 24 месеца след получаването', async () => {
    const row = await h.db.sdiInbox.findFirstOrThrow({ where: { companyId: A.id, remoteId: 11 } });
    const expected = new Date('2026-12-03T08:00:00Z');
    expected.setUTCMonth(expected.getUTCMonth() + SDI_INBOX_MONTHS);
    assert.equal(row.purgeAt.toISOString(), expected.toISOString());
    await purgeSdiInbox(h.db, new Date(expected.getTime() - 1));
    assert.ok(await h.db.sdiInbox.findUnique({ where: { id: row.id } }), 'преди срока остава');
    const gone = await h.db.sdiInbox.create({
      data: {
        companyId: A.id,
        mode: 'LIVE',
        remoteId: 99,
        documents: [],
        purgeAt: new Date(Date.now() - 1000),
      },
    });
    await purgeSdiInbox(h.db, new Date());
    assert.equal(await h.db.sdiInbox.findUnique({ where: { id: gone.id } }), null);
  });

  test('106: износът носи получените, опитите и вида и последните 4 знака на ключа, без ключа', async () => {
    const data = await exportData(h, await login(h, A.users.OWNER));
    assert.equal((data.sdiInbox as unknown[]).length, 2);
    assert.ok(Array.isArray(data.sdiSubmissions));
    const accounts = data.sdiAccounts as { mode: string; keyLast4: string }[];
    assert.equal(accounts.length, 1);
    assert.equal(accounts[0]?.mode, 'LIVE');
    assert.equal(accounts[0]?.keyLast4, 'rrrr');
    const text = JSON.stringify(data);
    assert.ok(!text.includes(KEY) && !text.includes('keyEnc'));
  });
});
