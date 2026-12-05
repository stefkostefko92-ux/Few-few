import { test, before, after, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readTarGz } from '../../src/export/tar.js';
import {
  enabled,
  startHarness,
  seedCompany,
  login,
  call,
  type Harness,
  type SeedCompany,
} from './harness.js';
import { day, driverCardFile, type DayPlan } from '../tacho-fixture.js';
import { romeDate } from '../../src/domain/deadlines.js';

/** Тахографът в офиса (SPEC инв. 69): внос на картата, времена, срокове, износ. */

const skip = !enabled && 'нужен е TEST_DATABASE_URL към база *_test';
const H = 60;
const shift = (iso: string, driveMin: number): DayPlan => ({
  date: day(iso),
  changes: [
    { at: 0, act: 'REST' },
    { at: 6 * H, act: 'DRIVING' },
    { at: 6 * H + driveMin, act: 'REST' },
  ],
});
const recent = (n: number) => romeDate(new Date(Date.now() - n * 86_400_000));

describe('тахограф (М10)', { skip }, () => {
  let h: Harness;
  let A: SeedCompany;
  let B: SeedCompany;
  let mgr: string;
  let file: Buffer;

  before(async () => {
    h = await startHarness();
    A = await seedCompany(h, 'alfa');
    B = await seedCompany(h, 'beta');
    mgr = await login(h, A.users.MANAGER);
    file = driverCardFile({
      days: [shift(recent(3), 4 * H), shift(recent(2), 5 * H), shift(recent(1), 3 * H)],
      surname: 'ALFA',
      firstNames: 'AUTISTA1',
      cardNumber: 'I100000555444300',
      expiry: new Date(Date.UTC(2029, 4, 31)),
    });
  });
  after(async () => {
    await h?.close();
  });

  const upload = (driverId: string, body: Buffer, cookie = mgr) =>
    call(h, 'POST', `/api/v1/tacho/files?driverId=${driverId}&name=C_ROSSI.ddd`, {
      cookie,
      raw: body,
      type: 'application/octet-stream',
    });

  test('69: само MANAGER+; само карта на шофьор; веднъж; името на картата се сверява', async () => {
    assert.equal(
      (await upload(A.drivers[0]!.id, file, await login(h, A.users.DISPATCHER))).status,
      403,
    );
    const pdf = await upload(A.drivers[0]!.id, Buffer.from('%PDF-1.7 not a card'));
    assert.equal(pdf.status, 400);
    assert.equal(pdf.json.error, 'NOT_DRIVER_CARD');
    assert.equal((await upload(B.drivers[0]!.id, file)).status, 404, 'шофьор на друга фирма');
    const ok = await upload(A.drivers[0]!.id, file);
    assert.equal(ok.status, 201, JSON.stringify(ok.json));
    assert.equal(ok.json.nameMatches, true);
    assert.equal(ok.json.cardNumber, 'I100000555444300');
    assert.ok((ok.json.activities as number) >= 6);
    const again = await upload(A.drivers[0]!.id, file);
    assert.equal(again.status, 409);
    assert.equal(again.json.error, 'ALREADY_IMPORTED');
    const other = await upload(
      A.drivers[1]!.id,
      driverCardFile({ days: [shift(recent(1), 60)], surname: 'VERDI' }),
    );
    assert.equal(other.json.nameMatches, false, 'друго име — казва се, но не спира');
  });

  test('69: вносът подновява срока за сваляне (днес + 28) и записва срока на картата', async () => {
    const dl = await h.db.deadline.findFirstOrThrow({
      where: { driverId: A.drivers[0]!.id, kind: 'TACHIGRAFO_SCARICO_CARTA' },
    });
    assert.equal(
      dl.dueOn.toISOString().slice(0, 10),
      romeDate(new Date(Date.now() + 28 * 86_400_000)),
    );
    assert.equal(dl.repeatDays, 28);
    const card = await h.db.deadline.findFirstOrThrow({
      where: { driverId: A.drivers[0]!.id, kind: 'CARTA_TACHIGRAFICA' },
    });
    assert.equal(card.dueOn.toISOString().slice(0, 10), '2029-05-31');
    const driver = await h.db.driver.findUniqueOrThrow({ where: { id: A.drivers[0]!.id } });
    assert.equal(driver.tachoCardNumber, 'I100000555444300');
  });

  test('69: времената по дни и възможните нарушения; само своята фирма; четенето е в одита', async () => {
    const r = await call(
      h,
      'GET',
      `/api/v1/tacho/drivers/${A.drivers[0]!.id}?from=${recent(6)}&to=${recent(0)}`,
      {
        cookie: mgr,
      },
    );
    assert.equal(r.status, 200, JSON.stringify(r.json));
    const days = r.json.days as { date: string; driving: number }[];
    assert.equal(days.find((d) => d.date === recent(2))!.driving, 5 * H);
    const inf = r.json.infringements as { kind: string }[];
    assert.ok(
      inf.some((i) => i.kind === 'CONTINUOUS_DRIVING'),
      '5 ч. без почивка',
    );
    assert.ok((r.json.activities as unknown[]).length >= 3);
    assert.equal(
      (
        await call(
          h,
          'GET',
          `/api/v1/tacho/drivers/${B.drivers[0]!.id}?from=${recent(6)}&to=${recent(0)}`,
          { cookie: mgr },
        )
      ).status,
      404,
    );
    assert.ok(await h.db.auditLog.count({ where: { companyId: A.id, action: 'tacho.read' } }));
  });

  test('69: оригиналният файл се сваля същият (за контрол); в износа — файлът и дейностите', async () => {
    const list = await call(h, 'GET', `/api/v1/tacho/files?driverId=${A.drivers[0]!.id}`, {
      cookie: mgr,
    });
    const id = String((list.json.files as { id: string }[])[0]!.id);
    const dl = await call(h, 'GET', `/api/v1/tacho/files/${id}/download`, { cookie: mgr });
    assert.equal(dl.status, 200);
    assert.ok(dl.body.equals(file), 'байт по байт');
    const owner = await login(h, A.users.OWNER);
    const ex = await call(h, 'POST', '/api/v1/exports', { cookie: owner, body: {} });
    const exportId = String(ex.json.id);
    const { runPendingJobs } = await import('../../src/jobs/runner.js');
    await runPendingJobs({ db: h.db, config: h.config });
    const st = await call(h, 'GET', `/api/v1/exports/${exportId}`, { cookie: owner });
    const archive = await call(h, 'POST', `/api/v1/exports/${exportId}/download`, {
      cookie: owner,
      body: { token: st.json.downloadToken },
    });
    const files = readTarGz(archive.body);
    assert.ok(files.find((f) => f.name === `tacho/${id}.ddd`)?.data.equals(file));
    const data = JSON.parse(files.find((f) => f.name === 'data.json')!.data.toString('utf8')) as {
      tachoActivities: unknown[];
      tachoFiles: unknown[];
    };
    assert.ok(data.tachoActivities.length >= 6 && data.tachoFiles.length === 2);
  });
});
