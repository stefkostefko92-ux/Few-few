import { test, before, after, describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  enabled,
  startHarness,
  seedCompany,
  createUser,
  currentTotp,
  login,
  call,
  type Harness,
  type SeedCompany,
  type SeedUser,
} from './harness.js';

/** Мастър панелът → „Accise gasolio“ (SPEC инв. 103): ставките на ADM по подпериод, въведени ръчно. */

const skip = !enabled && 'нужен е TEST_DATABASE_URL към база *_test';

describe('ставките за възстановяване на акциза (инв. 103)', { skip }, () => {
  let h: Harness;
  let A: SeedCompany;
  let master: SeedUser;
  let masterCookie = '';

  before(async () => {
    h = await startHarness();
    A = await seedCompany(h, 'alfa');
    master = await createUser(h, 'master@carbonstealth.test', { totp: true, platformAdmin: true });
    masterCookie = await login(h, master);
  });
  after(async () => {
    await h?.close();
  });

  const reauth = async () => {
    await h.db.user.update({ where: { id: master.id }, data: { totpLastStep: null } });
    return { password: master.password, totpCode: currentTotp(master) };
  };
  const value = {
    fromDate: '2026-10-01',
    toDate: '2026-11-15',
    centsPer1000L: 21_418,
    admProtocol: '00642547/RU',
    publishedOn: '2026-09-30',
    sourceUrl: 'https://www.adm.gov.it/portale/esempio',
  };
  const post = async (body: object, cookie = masterCookie) =>
    call(h, 'POST', '/api/v1/master/excise-rates', {
      cookie,
      body: { ...body, ...(await reauth()) },
    });

  test('103: only the platform admin, with a fresh password and code; checked values', async () => {
    assert.equal((await post(value, await login(h, A.users.OWNER))).status, 403);
    const bare = await call(h, 'POST', '/api/v1/master/excise-rates', {
      cookie: masterCookie,
      body: value,
    });
    assert.equal(bare.status, 401);
    assert.equal(bare.json.error, 'REAUTH_FAILED');
    for (const bad of [
      { ...value, centsPer1000L: 0 },
      { ...value, centsPer1000L: 100_001 },
      { ...value, centsPer1000L: 214.18 },
      { ...value, toDate: '2026-09-30' },
      { ...value, sourceUrl: 'http://www.adm.gov.it/x' },
      { ...value, sourceUrl: 'HTTPS://www.adm.gov.it/x' },
      { ...value, admProtocol: 'x'.repeat(61) },
      { ...value, extra: 1 },
    ]) {
      assert.equal((await post(bad)).status, 400, JSON.stringify(bad));
    }
    const ok = await post(value);
    assert.equal(ok.status, 201, JSON.stringify(ok.json));
  });

  test('103: overlapping periods → RATE_OVERLAP (also in the database); list; delete with re-login', async () => {
    const over = await post({ ...value, fromDate: '2026-11-15', toDate: '2026-12-31' });
    assert.equal(over.status, 409);
    assert.equal(over.json.error, 'RATE_OVERLAP');
    await assert.rejects(
      h.db.exciseRefundRate.create({
        data: {
          fromDate: new Date('2026-10-10'),
          toDate: new Date('2026-10-20'),
          centsPer1000L: 1,
          admProtocol: 'x',
          publishedOn: new Date('2026-09-30'),
          sourceUrl: 'https://x.it/',
        },
      }),
    );
    const next = await post({
      ...value,
      fromDate: '2026-11-16',
      toDate: '2026-12-31',
      centsPer1000L: 20_000,
    });
    assert.equal(next.status, 201, JSON.stringify(next.json));
    const list = await call(h, 'GET', '/api/v1/master/excise-rates', { cookie: masterCookie });
    const items = list.json.items as { id: string; fromDate: string; centsPer1000L: number }[];
    assert.deepEqual(
      items.map((i) => [i.fromDate, i.centsPer1000L]),
      [
        ['2026-11-16', 20_000],
        ['2026-10-01', 21_418],
      ],
    );
    const id = items[0]!.id;
    assert.equal(
      (await call(h, 'DELETE', `/api/v1/master/excise-rates/${id}`, { cookie: masterCookie }))
        .status,
      401,
    );
    const del = await call(h, 'DELETE', `/api/v1/master/excise-rates/${id}`, {
      cookie: masterCookie,
      body: await reauth(),
    });
    assert.equal(del.status, 200);
    const logs = await h.db.auditLog.findMany({
      where: { action: { in: ['excise_rate.set', 'excise_rate.delete'] } },
    });
    assert.equal(logs.length, 3);
    for (const a of logs) assert.doesNotMatch(JSON.stringify(a.meta), /password|totpCode/);
  });
});
