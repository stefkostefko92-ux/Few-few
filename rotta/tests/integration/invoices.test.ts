import { test, before, after, describe } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  enabled,
  startHarness,
  seedCompany,
  login,
  call,
  activateDevice,
  type Harness,
  type SeedCompany,
} from './harness.js';
import { romeDate } from '../../src/domain/deadlines.js';

/** Фактурите FatturaPA (SPEC инв. 71): от курсовете, издаване с номерация, неизменност. */

const skip = !enabled && 'нужен е TEST_DATABASE_URL към база *_test';
const XSD = join(
  import.meta.dirname,
  '../fixtures/fatturapa/Schema_del_file_xml_FatturaPA_v1.2.2.xsd',
);
const today = romeDate(new Date());
const yesterday = romeDate(new Date(Date.now() - 86_400_000));
const tomorrow = romeDate(new Date(Date.now() + 86_400_000));

function xsdErrors(xml: string): string | null {
  try {
    execFileSync('xmllint', ['--version'], { stdio: 'ignore' });
  } catch {
    return null;
  }
  const file = join(mkdtempSync(join(tmpdir(), 'fpa-')), 'f.xml');
  writeFileSync(file, xml);
  try {
    execFileSync('xmllint', ['--noout', '--nonet', '--schema', XSD, file], { stdio: 'pipe' });
    return null;
  } catch (e) {
    return (e as { stderr?: Buffer }).stderr?.toString() ?? String(e);
  }
}

describe('фактури (М12)', { skip }, () => {
  let h: Harness;
  let A: SeedCompany;
  let B: SeedCompany;
  let mgr = '';
  let customerId = '';
  let otherCustomerId = '';
  const trips: string[] = [];

  async function trip(body: object): Promise<string> {
    const r = await call(h, 'POST', '/api/v1/trips', {
      cookie: await login(h, A.users.DISPATCHER),
      body: {
        date: '2026-12-01',
        stops: [
          { kind: 'PICKUP', name: 'Carico', address: 'Via A 1', city: 'Sassuolo' },
          { kind: 'DELIVERY', name: 'Scarico', address: 'Via B 2', city: 'Modena' },
        ],
        ...body,
      },
    });
    assert.equal(r.status, 201, JSON.stringify(r.json));
    return (r.json.trip as { id: string }).id;
  }

  before(async () => {
    h = await startHarness();
    A = await seedCompany(h, 'alfa');
    B = await seedCompany(h, 'beta');
    mgr = await login(h, A.users.MANAGER);
    const disp = await login(h, A.users.DISPATCHER);
    const c = await call(h, 'POST', '/api/v1/customers', {
      cookie: disp,
      body: {
        name: 'Ceramiche Sassuolo S.p.A.',
        vatNumber: 'IT09876543217',
        address: 'Via Radici in Piano 5',
        postalCode: '41049',
        city: 'Sassuolo',
        province: 'mo',
        sdiCode: 'm5uxcr1',
      },
    });
    assert.equal(c.status, 201, JSON.stringify(c.json));
    customerId = (c.json.customer as { id: string }).id;
    const o = await call(h, 'POST', '/api/v1/customers', {
      cookie: disp,
      body: { name: 'Altro cliente', address: 'Via C 3' },
    });
    otherCustomerId = (o.json.customer as { id: string }).id;
    trips.push(await trip({ reference: 'BO-1', customerId, priceCents: 45_000 }));
    trips.push(await trip({ reference: 'BO-2', customerId, priceCents: 30_050 }));
    trips.push(await trip({ customerId, priceCents: null }));
    trips.push(await trip({ customerId: otherCustomerId, priceCents: 1_000 }));
  });
  after(async () => {
    await h?.close();
  });

  test('71: възложителят и цената на курса — чужд клиент → 404; полетата на клиента се проверяват', async () => {
    const disp = await login(h, A.users.DISPATCHER);
    const bc = await call(h, 'POST', '/api/v1/customers', {
      cookie: await login(h, B.users.DISPATCHER),
      body: { name: 'B', address: 'x' },
    });
    const foreign = (bc.json.customer as { id: string }).id;
    assert.equal(
      (
        await call(h, 'PATCH', `/api/v1/trips/${trips[0]}`, {
          cookie: disp,
          body: { customerId: foreign },
        })
      ).status,
      404,
    );
    assert.equal(
      (
        await call(h, 'PATCH', `/api/v1/customers/${customerId}`, {
          cookie: disp,
          body: { sdiCode: 'x' },
        })
      ).status,
      400,
    );
    const got = await h.db.customer.findUniqueOrThrow({ where: { id: customerId } });
    assert.equal(got.sdiCode, 'M5UXCR1');
    assert.equal(got.province, 'MO');
  });

  test('M24: P.IVA и codice fiscale на клиента — контролната цифра се проверява спрямо държавата', async () => {
    const disp = await login(h, A.users.DISPATCHER);
    const post = (body: object) => call(h, 'POST', '/api/v1/customers', { cookie: disp, body });
    const bad = await post({ name: 'Errata', vatNumber: 'IT09876543210' });
    assert.equal(bad.status, 400);
    assert.deepEqual(bad.json.issues, ['vatNumber:custom']);
    assert.equal(
      (await post({ name: 'CF', taxCode: 'RSSMRA85T10A562T' })).json.issues?.toString(),
      'taxCode:custom',
    );
    assert.equal(
      (await post({ name: 'Estera', vatNumber: 'DE123456789', country: 'DE' })).status,
      201,
    );
    // Промяна само на телефона не пипа стар запис; смяната на номера се проверява.
    const patch = (body: object) =>
      call(h, 'PATCH', `/api/v1/customers/${customerId}`, { cookie: disp, body });
    assert.equal((await patch({ vatNumber: '09876543211' })).status, 400);
    assert.equal((await patch({ country: 'DE' })).status, 200, 'DE: само формата');
    assert.equal((await patch({ country: 'IT', vatNumber: 'IT 09876543217' })).status, 200);
    // A record from before M24 (or from the import) with a wrong number: the web form sends every field, so an
    // unchanged number must not block a new phone; a changed one is checked.
    const old = await h.db.customer.create({
      data: {
        companyId: A.id,
        name: 'Vecchio',
        vatNumber: 'DE123456789',
        taxCode: 'RSSMRA85T10A562T',
      },
    });
    const edit = (body: object) =>
      call(h, 'PATCH', `/api/v1/customers/${old.id}`, { cookie: disp, body });
    const form = {
      name: 'Vecchio',
      vatNumber: 'DE123456789',
      taxCode: 'RSSMRA85T10A562T',
      country: 'IT',
    };
    assert.equal((await edit({ ...form, phone: '+39 051 123456' })).status, 200);
    assert.equal((await edit({ ...form, vatNumber: 'DE987654321' })).status, 400);
    assert.equal(
      (await edit({ ...form, country: 'FR' })).status,
      200,
      'FR: формата на ДДС е валиден',
    );
  });

  test('71: цената и възложителят не отиват на телефона на шофьора', async () => {
    const disp = await login(h, A.users.DISPATCHER);
    const driverId = A.drivers[0]!.id;
    await call(h, 'PATCH', `/api/v1/trips/${trips[0]}`, { cookie: disp, body: { driverId } });
    const dev = await activateDevice(h, disp, driverId);
    const r = await call(h, 'GET', '/api/driver/v1/trips', {
      bearer: dev.accessToken,
      origin: null,
    });
    assert.equal(r.status, 200, JSON.stringify(r.json));
    const got = (r.json.trips as Record<string, unknown>[]).find((t) => t.id === trips[0]);
    assert.ok(got, 'курсът е на телефона');
    assert.ok(!('priceCents' in got) && !('customerId' in got));
    assert.ok(!r.body.toString('utf8').includes('45000'));
  });

  test('71: чернова от курсовете — само MANAGER+; цена, възложител и „веднъж“ се пазят', async () => {
    const make = (body: object, cookie = mgr) =>
      call(h, 'POST', '/api/v1/invoices', { cookie, body });
    assert.equal(
      (await make({ customerId, tripIds: [trips[0]] }, await login(h, A.users.DISPATCHER))).status,
      403,
    );
    assert.equal((await make({ customerId, tripIds: [trips[2]] })).json.error, 'TRIP_NO_PRICE');
    assert.equal((await make({ customerId, tripIds: [trips[3]] })).json.error, 'TRIP_CUSTOMER');
    const r = await make({ customerId, tripIds: [trips[0], trips[1]], issueDate: today });
    assert.equal(r.status, 201, JSON.stringify(r.json));
    const inv = r.json.invoice as {
      id: string;
      status: string;
      totalCents: number;
      lines: { vatRate: number; regime: string; description: string }[];
      problems: string[];
    };
    assert.equal(inv.status, 'DRAFT');
    assert.equal(inv.lines.length, 2);
    assert.equal(inv.lines[0]!.regime, 'IVA22');
    assert.match(inv.lines[0]!.description, /Sassuolo → Modena.*BO-1/);
    assert.equal(inv.totalCents, 75_050 + 16_511);
    assert.ok(inv.problems.includes('cedente.vatNumber'), 'превозвачът още няма данни');
    assert.equal((await make({ customerId, tripIds: [trips[0]] })).json.error, 'TRIP_INVOICED');
  });

  test('71: издаване — данни, дата, номер 1/ГГГГ; XML по XSD; после само „изпратена“ и „платена“', async () => {
    const draft = await h.db.invoice.findFirstOrThrow({ where: { companyId: A.id } });
    const issue = (id: string) => call(h, 'POST', `/api/v1/invoices/${id}/issue`, { cookie: mgr });
    const missing = await issue(draft.id);
    assert.equal(missing.status, 422);
    assert.equal(missing.json.error, 'INVOICE_DATA');
    assert.ok((missing.json.problems as string[]).includes('cedente.address'));

    await h.db.company.update({
      where: { id: A.id },
      data: {
        legalName: 'Trasporti Alfa S.r.l.',
        vatNumber: 'IT01234567890',
        taxCode: '01234567890',
        address: 'Via Emilia 10',
        postalCode: '40100',
        city: 'Bologna',
        province: 'BO',
        iban: 'IT60X0542811101000000123456',
      },
    });
    await h.db.invoice.update({ where: { id: draft.id }, data: { issueDate: new Date(tomorrow) } });
    assert.equal((await issue(draft.id)).json.error, 'FUTURE_DATE');
    await h.db.invoice.update({ where: { id: draft.id }, data: { issueDate: new Date(today) } });

    const ok = await issue(draft.id);
    assert.equal(ok.status, 200, JSON.stringify(ok.json));
    const inv = ok.json.invoice as { number: string; fileName: string; status: string };
    assert.equal(inv.status, 'ISSUED');
    assert.equal(inv.number, `1/${today.slice(0, 4)}`);
    assert.equal(inv.fileName, 'IT01234567890_00001.xml');

    const xml = await call(h, 'GET', `/api/v1/invoices/${draft.id}/fatturapa.xml`, { cookie: mgr });
    assert.equal(xml.status, 200);
    assert.match(
      xml.headers.get('content-disposition') ?? '',
      /attachment; filename="IT01234567890_00001.xml"/,
    );
    const text = xml.body.toString('utf8');
    assert.equal(xsdErrors(text), null);
    assert.match(text, /<Numero>1\/\d{4}<\/Numero>/);
    assert.match(text, /<CodiceDestinatario>M5UXCR1<\/CodiceDestinatario>/);

    // Промяна на клиента след издаването не пипа файла (записан при издаването).
    await call(h, 'PATCH', `/api/v1/customers/${customerId}`, {
      cookie: mgr,
      body: { name: 'Nuovo nome' },
    });
    const again = await call(h, 'GET', `/api/v1/invoices/${draft.id}/fatturapa.xml`, {
      cookie: mgr,
    });
    assert.equal(again.body.toString('utf8'), text);

    assert.equal(
      (
        await call(h, 'PUT', `/api/v1/invoices/${draft.id}`, {
          cookie: mgr,
          body: { issueDate: today, lines: [] },
        })
      ).json.error,
      'NOT_DRAFT',
    );
    assert.equal(
      (await call(h, 'DELETE', `/api/v1/invoices/${draft.id}`, { cookie: mgr })).json.error,
      'NOT_DRAFT',
    );
    await assert.rejects(
      h.db.invoice.update({ where: { id: draft.id }, data: { totalCents: 1, taxableCents: 1 } }),
      'тригерът пази издадената фактура',
    );
    await assert.rejects(
      h.db.invoiceLine.updateMany({ where: { invoiceId: draft.id }, data: { unitPriceCents: 1 } }),
    );
    const sent = await call(h, 'POST', `/api/v1/invoices/${draft.id}/status`, {
      cookie: mgr,
      body: { sent: true, paid: true },
    });
    assert.equal(sent.status, 200, JSON.stringify(sent.json));
    const row = await h.db.invoice.findUniqueOrThrow({ where: { id: draft.id } });
    assert.ok(row.sentAt && row.paidAt);

    const pdf = await call(h, 'GET', `/api/v1/invoices/${draft.id}/pdf`, { cookie: mgr });
    assert.equal(pdf.status, 200);
    assert.equal(pdf.body.subarray(0, 5).toString(), '%PDF-');
    assert.equal(
      await h.db.auditLog.count({ where: { companyId: A.id, action: 'invoice.issue' } }),
      1,
    );
  });

  test('71: номерата вървят без дупки и при паралелно издаване; дата преди последната → 409', async () => {
    const t1 = await trip({ customerId, priceCents: 100 });
    const t2 = await trip({ customerId, priceCents: 200 });
    const t3 = await trip({ customerId, priceCents: 300 });
    const ids: string[] = [];
    for (const t of [t1, t2]) {
      const r = await call(h, 'POST', '/api/v1/invoices', {
        cookie: mgr,
        body: { customerId, tripIds: [t], issueDate: today },
      });
      ids.push((r.json.invoice as { id: string }).id);
    }
    const both = await Promise.all(
      ids.map((id) => call(h, 'POST', `/api/v1/invoices/${id}/issue`, { cookie: mgr })),
    );
    assert.deepEqual(
      both.map((r) => r.status),
      [200, 200],
    );
    const numbers = both.map((r) => (r.json.invoice as { number: string }).number).sort();
    const y = today.slice(0, 4);
    assert.deepEqual(numbers, [`2/${y}`, `3/${y}`]);

    const late = await call(h, 'POST', '/api/v1/invoices', {
      cookie: mgr,
      body: { customerId, tripIds: [t3], issueDate: yesterday },
    });
    const lateId = (late.json.invoice as { id: string }).id;
    if (yesterday.slice(0, 4) === y) {
      assert.equal(
        (await call(h, 'POST', `/api/v1/invoices/${lateId}/issue`, { cookie: mgr })).json.error,
        'DATE_ORDER',
      );
    }
    const list = await call(h, 'GET', `/api/v1/invoices?year=${y}`, { cookie: mgr });
    assert.equal((list.json.invoices as unknown[]).length, 4);
    const other = await call(h, 'GET', `/api/v1/invoices/${lateId}`, {
      cookie: await login(h, B.users.OWNER),
    });
    assert.equal(other.status, 404);
  });

  test('71: ред не се мести към издадена фактура; дублиран курс в черновата → 400 (ревю 02.12)', async () => {
    const issued = await h.db.invoice.findFirstOrThrow({
      where: { companyId: A.id, status: 'ISSUED' },
    });
    const t = await trip({ customerId, priceCents: 700 });
    const r = await call(h, 'POST', '/api/v1/invoices', {
      cookie: mgr,
      body: { customerId, tripIds: [t] },
    });
    const draft = r.json.invoice as { id: string; lines: { id: string }[] };
    await assert.rejects(
      h.db.invoiceLine.update({
        where: { id: draft.lines[0]!.id },
        data: { invoiceId: issued.id },
      }),
      'тригерът пази и новата фактура',
    );
    const dup = await call(h, 'PUT', `/api/v1/invoices/${draft.id}`, {
      cookie: mgr,
      body: {
        issueDate: today,
        lines: [
          { tripId: t, description: 'a', quantity: 1, unitPriceCents: 700, regime: 'IVA22' },
          { tripId: t, description: 'b', quantity: 1, unitPriceCents: 700, regime: 'IVA22' },
        ],
      },
    });
    assert.equal(dup.status, 400);
    const huge = await call(h, 'PUT', `/api/v1/invoices/${draft.id}`, {
      cookie: mgr,
      body: {
        issueDate: today,
        lines: [
          { description: 'x', quantity: 100_000, unitPriceCents: 5_000_000, regime: 'IVA22' },
        ],
      },
    });
    assert.equal(huge.status, 400, 'препълване → 400, не 500');
    await call(h, 'DELETE', `/api/v1/invoices/${draft.id}`, { cookie: mgr });
  });

  test('71: чернова се трие и освобождава курса; закриването на фирмата трие и издадените', async () => {
    const t = await trip({ customerId, priceCents: 500 });
    const r = await call(h, 'POST', '/api/v1/invoices', {
      cookie: mgr,
      body: { customerId, tripIds: [t] },
    });
    const id = (r.json.invoice as { id: string }).id;
    assert.equal((await call(h, 'DELETE', `/api/v1/invoices/${id}`, { cookie: mgr })).status, 200);
    assert.equal(await h.db.invoiceLine.count({ where: { tripId: t } }), 0);
    assert.ok(await h.db.invoice.count({ where: { companyId: A.id, status: 'ISSUED' } }));
    await h.db.company.delete({ where: { id: A.id } });
    assert.equal(await h.db.invoice.count({ where: { companyId: A.id } }), 0);
  });
});
