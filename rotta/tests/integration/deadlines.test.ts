import { test, before, after, describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  enabled,
  startHarness,
  seedCompany,
  login,
  call,
  type Harness,
  type SeedCompany,
} from './harness.js';
import type { MailMessage } from '../../src/mail/smtp.js';
import { remindDeadlines } from '../../src/services/deadlines.js';
import { romeDate } from '../../src/domain/deadlines.js';

/** Сроковете на превозите и шофьорите с напомняне (SPEC инв. 68). */

const skip = !enabled && 'нужен е TEST_DATABASE_URL към база *_test';
const DAY = 86_400_000;
const inDays = (n: number) => romeDate(new Date(Date.now() + n * DAY));

describe('срокове (М9)', { skip }, () => {
  let h: Harness;
  let A: SeedCompany;
  let B: SeedCompany;
  const sent: MailMessage[] = [];
  const send = async (m: MailMessage) => {
    sent.push(m);
    return true;
  };

  before(async () => {
    h = await startHarness();
    A = await seedCompany(h, 'alfa');
    B = await seedCompany(h, 'beta');
  });
  after(async () => {
    await h?.close();
  });

  test('68: MANAGER пише, DISPATCHER чете; видът трябва да е на субекта; чуждо → 404', async () => {
    const mgr = await login(h, A.users.MANAGER);
    const disp = await login(h, A.users.DISPATCHER);
    const add = (body: object, c = mgr) =>
      call(h, 'POST', '/api/v1/deadlines', { cookie: c, body });
    assert.equal(
      (await add({ kind: 'REVISIONE', vehicleId: A.vehicleId, dueOn: inDays(20) }, disp)).status,
      403,
    );
    const ok = await add({ kind: 'REVISIONE', vehicleId: A.vehicleId, dueOn: inDays(20) });
    assert.equal(ok.status, 201, JSON.stringify(ok.json));
    assert.equal(
      (await add({ kind: 'CQC', vehicleId: A.vehicleId, dueOn: inDays(20) })).json.error,
      'KIND_SUBJECT',
    );
    assert.equal(
      (
        await add({
          kind: 'PATENTE',
          driverId: A.drivers[0]!.id,
          vehicleId: A.vehicleId,
          dueOn: inDays(5),
        })
      ).status,
      400,
      'точно един субект',
    );
    assert.equal(
      (await add({ kind: 'PATENTE', driverId: B.drivers[0]!.id, dueOn: inDays(5) })).status,
      404,
      'шофьор на друга фирма',
    );
    const card = await add({
      kind: 'TACHIGRAFO_SCARICO_CARTA',
      driverId: A.drivers[0]!.id,
      dueOn: inDays(-2),
    });
    assert.equal(
      (card.json.item as { repeatDays: number }).repeatDays,
      28,
      'по подразбиране 28 дни',
    );
    const list = await call(h, 'GET', '/api/v1/deadlines', { cookie: disp });
    const items = list.json.items as {
      kind: string;
      daysLeft: number;
      subject: { label: string };
    }[];
    assert.deepEqual(
      items.map((i) => [i.kind, i.daysLeft]),
      [
        ['TACHIGRAFO_SCARICO_CARTA', -2],
        ['REVISIONE', 20],
      ],
      'подредени по дата',
    );
    assert.match(items[1]!.subject.label, /\w/);
    const sum = await call(h, 'GET', '/api/v1/deadlines/summary', { cookie: disp });
    assert.deepEqual(sum.json, { overdue: 1, soon: 1 });
    const other = await call(h, 'GET', '/api/v1/deadlines', {
      cookie: await login(h, B.users.MANAGER),
    });
    assert.equal((other.json.items as unknown[]).length, 0, 'нищо от друга фирма');
  });

  test('68: „Fatto“ подновява повтарящия се срок; ръчна дата нулира напомнянията', async () => {
    const mgr = await login(h, A.users.MANAGER);
    const card = await h.db.deadline.findFirstOrThrow({
      where: { companyId: A.id, kind: 'TACHIGRAFO_SCARICO_CARTA' },
    });
    await h.db.deadline.update({ where: { id: card.id }, data: { remindedStage: 0 } });
    const done = await call(h, 'POST', `/api/v1/deadlines/${card.id}/done`, { cookie: mgr });
    assert.equal(done.status, 200, JSON.stringify(done.json));
    const after = await h.db.deadline.findUniqueOrThrow({ where: { id: card.id } });
    assert.equal(after.dueOn.toISOString().slice(0, 10), inDays(28));
    assert.equal(after.remindedStage, null);
    const rev = await h.db.deadline.findFirstOrThrow({
      where: { companyId: A.id, kind: 'REVISIONE' },
    });
    assert.equal(
      (await call(h, 'POST', `/api/v1/deadlines/${rev.id}/done`, { cookie: mgr })).json.error,
      'NOT_REPEATING',
    );
    await h.db.deadline.update({ where: { id: rev.id }, data: { remindedStage: 30 } });
    const moved = await call(h, 'PATCH', `/api/v1/deadlines/${rev.id}`, {
      cookie: mgr,
      body: { dueOn: inDays(400) },
    });
    assert.equal(moved.status, 200);
    assert.equal(
      (await h.db.deadline.findUniqueOrThrow({ where: { id: rev.id } })).remindedStage,
      null,
    );
    // Същата дата (напр. повторно запазване) не е нов срок: пратеният праг не тръгва отново.
    await h.db.deadline.update({ where: { id: rev.id }, data: { remindedStage: 30 } });
    const same = await call(h, 'PATCH', `/api/v1/deadlines/${rev.id}`, {
      cookie: mgr,
      body: { dueOn: inDays(400), label: 'Revisione annuale' },
    });
    assert.equal(same.status, 200);
    assert.equal(
      (await h.db.deadline.findUniqueOrThrow({ where: { id: rev.id } })).remindedStage,
      30,
    );
    const audits = await h.db.auditLog.count({
      where: { companyId: A.id, action: { startsWith: 'deadline.' } },
    });
    assert.ok(audits >= 4);
  });

  test('68: писмо до собственика, администраторите и мениджърите — по веднъж на праг; изтриване', async () => {
    const mgr = await login(h, A.users.MANAGER);
    await call(h, 'POST', '/api/v1/deadlines', {
      cookie: mgr,
      body: {
        kind: 'ASSICURAZIONE',
        vehicleId: A.vehicleId,
        dueOn: inDays(6),
        label: 'Polizza 123',
      },
    });
    sent.length = 0;
    await remindDeadlines({ db: h.db, send }, new Date());
    const toA = sent.filter((m) => /alfa/i.test(m.to));
    const roles = await h.db.membership.findMany({
      where: { companyId: A.id, role: { in: ['OWNER', 'ADMIN', 'MANAGER'] } },
      include: { user: true },
    });
    assert.deepEqual(toA.map((m) => m.to).sort(), roles.map((r) => r.user.email).sort());
    assert.match(toA[0]!.text, /Assicurazione/);
    assert.match(toA[0]!.text, /Polizza 123/);
    assert.ok(!sent.some((m) => /beta/i.test(m.to)), 'нищо до друга фирма');
    sent.length = 0;
    await remindDeadlines({ db: h.db, send }, new Date());
    assert.equal(sent.length, 0, 'същият праг — не пак');
    const ins = await h.db.deadline.findFirstOrThrow({
      where: { companyId: A.id, kind: 'ASSICURAZIONE' },
    });
    assert.equal(
      (await call(h, 'DELETE', `/api/v1/deadlines/${ins.id}`, { cookie: mgr })).status,
      200,
    );
    assert.equal(await h.db.deadline.count({ where: { id: ins.id } }), 0);
  });

  test('68: един отхвърлен адрес не праща писмото отново на останалите всеки час', async () => {
    const mgr = await login(h, A.users.MANAGER);
    const made = await call(h, 'POST', '/api/v1/deadlines', {
      cookie: mgr,
      body: { kind: 'ASSICURAZIONE', vehicleId: A.vehicleId, dueOn: inDays(5), label: 'Polizza 9' },
    });
    assert.equal(made.status, 201, JSON.stringify(made.json));
    const roles = await h.db.membership.findMany({
      where: { companyId: A.id, role: { in: ['OWNER', 'ADMIN', 'MANAGER'] } },
      include: { user: true },
    });
    const bad = roles[0]!.user.email;
    const got: string[] = [];
    const flaky = async (m: MailMessage) => {
      if (m.to === bad) throw new Error('550 mailbox unavailable');
      got.push(m.to);
      return true;
    };
    await remindDeadlines({ db: h.db, send: flaky }, new Date());
    await remindDeadlines({ db: h.db, send: flaky }, new Date());
    const good = roles.map((r) => r.user.email).filter((e) => e !== bad);
    assert.deepEqual(got.sort(), good.sort(), 'по едно писмо до всеки приет адрес');
    const row = await h.db.deadline.findFirstOrThrow({
      where: { companyId: A.id, kind: 'ASSICURAZIONE', label: 'Polizza 9' },
    });
    assert.equal(row.remindedStage, 7);
  });
});
