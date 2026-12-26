import { test, before, after, describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  enabled,
  startHarness,
  seedCompany,
  createUser,
  login,
  call,
  type Harness,
  type SeedCompany,
  type SeedUser,
} from './harness.js';
import { CONTRACT_VERSION } from '../../src/contract/document.js';

/** Готовият договор от мастър панела и общите текстове за онлайн приемане (SPEC инв. 67). */

const skip = !enabled && 'нужен е TEST_DATABASE_URL към база *_test';

describe('договорът (П6)', { skip }, () => {
  let h: Harness;
  let A: SeedCompany;
  let master: SeedUser;
  let cookie: string;
  const party = {
    ragioneSociale: 'Autotrasporti Alfa S.r.l.',
    sedeLegale: 'Via Emilia 10, 40121 Bologna (BO)',
    partitaIva: 'IT01234567890',
    rappresentante: 'Lucia Bianchi',
    qualifica: 'amministratrice unica',
    email: 'amministrazione@alfa.invalid',
  };

  before(async () => {
    h = await startHarness();
    A = await seedCompany(h, 'alfa');
    master = await createUser(h, 'master@carbonstealth.test', { totp: true, platformAdmin: true });
    cookie = await login(h, master);
  });
  after(async () => {
    await h?.close();
  });

  test('67: само мастър; PDF с данните на клиента; данните се пазят за следващия път; одит без тях', async () => {
    const owner = await login(h, A.users.OWNER);
    assert.equal(
      (await call(h, 'POST', '/api/v1/master/contracts', { cookie: owner, body: { party } }))
        .status,
      403,
    );
    assert.equal(
      (
        await call(h, 'POST', '/api/v1/master/contracts', {
          cookie,
          body: { party: { ...party, partitaIva: 'CHE123' } },
        })
      ).status,
      400,
    );
    const r = await call(h, 'POST', '/api/v1/master/contracts', {
      cookie,
      body: { companyId: A.id, party },
    });
    assert.equal(r.status, 200);
    assert.equal(r.headers.get('content-type'), 'application/pdf');
    assert.match(
      r.headers.get('content-disposition') ?? '',
      /attachment; filename="Contratto-Rotta-Autotrasporti-Alfa-S-r-l\.pdf"/,
    );
    assert.equal(r.body.subarray(0, 5).toString(), '%PDF-');
    const company = await h.db.company.findUniqueOrThrow({ where: { id: A.id } });
    assert.deepEqual(company.contractParty, party);
    const list = await call(h, 'GET', '/api/v1/master/companies', { cookie });
    const row = (list.json.companies as { id: string; contractParty: unknown }[]).find(
      (c) => c.id === A.id,
    )!;
    assert.deepEqual(row.contractParty, party, 'попълнено за следващия път');
    const audit = await h.db.auditLog.findFirstOrThrow({
      where: { action: 'master.contract.generate' },
    });
    assert.deepEqual(audit.meta, { version: CONTRACT_VERSION });
    assert.ok(!JSON.stringify(audit.meta).includes('Lucia'), 'без лични данни в одита');

    // Without a company (a contract before the account exists): nothing is stored.
    const loose = await call(h, 'POST', '/api/v1/master/contracts', { cookie, body: { party } });
    assert.equal(loose.status, 200);
    const missing = await call(h, 'POST', '/api/v1/master/contracts', {
      cookie,
      body: { companyId: '00000000-0000-4000-8000-000000000000', party },
    });
    assert.equal(missing.status, 404);
  });

  test('67: общите текстове са публични, по версия; мастърът ги има готови за приемането', async () => {
    for (const name of ['condizioni-abbonamento', 'accordo-art28']) {
      const r = await call(h, 'GET', `/legale/${name}-${CONTRACT_VERSION}.pdf`, { origin: null });
      assert.equal(r.status, 200, name);
      assert.equal(r.headers.get('content-type'), 'application/pdf');
      assert.equal(r.body.subarray(0, 5).toString(), '%PDF-');
    }
    // Приетите по-стари версии остават достъпни (чл. 10, ал. 3 Дир. 2000/31; т. 1.3 от условията).
    for (const version of ['2026-12', '2026-12.2']) {
      for (const name of ['condizioni-abbonamento', 'accordo-art28']) {
        const r = await call(h, 'GET', `/legale/${name}-${version}.pdf`, { origin: null });
        assert.equal(r.status, 200, `${name} ${version}`);
        assert.equal(r.body.subarray(0, 5).toString(), '%PDF-');
      }
    }
    assert.equal(
      (await call(h, 'GET', '/legale/condizioni-abbonamento-1999-01.pdf', { origin: null })).status,
      404,
      'непозната версия',
    );
    assert.equal(
      (await call(h, 'GET', '/legale/constructor', { origin: null })).status,
      404,
      'името не е ключ на обект',
    );
    const cfg = await call(h, 'GET', '/api/v1/master/billing/config', { cookie });
    assert.deepEqual(cfg.json.builtInTerms, {
      version: CONTRACT_VERSION,
      conditionsUrl: `https://rotta.test/legale/condizioni-abbonamento-${CONTRACT_VERSION}.pdf`,
      dpaUrl: `https://rotta.test/legale/accordo-art28-${CONTRACT_VERSION}.pdf`,
    });
  });
});
