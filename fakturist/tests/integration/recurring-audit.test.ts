import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { prepareTestDatabase, truncateAll } from './harness.js';
import { startHttp, type HttpClient, type Session } from './http.js';

prepareTestDatabase();
delete process.env['SMTP_HOST'];
const { prisma } = await import('../../src/db.js');
const { register } = await import('../../src/accounts/register.js');
const { seedPlans } = await import('../../src/billing/seed-plans.js');
const { createServer } = await import('../../src/server.js');
const { runDueRecurring } = await import('../../src/recurring/run.js');
const { composeOrgMail } = await import('../../src/mail/org-mail.js');
const { sofiaToday } = await import('../../src/time.js');
const { addDays, nextAfter, periodKey, periodLabel } =
  await import('../../src/recurring/schedule.js');

/** Одит 2, №2, 3 и 16: шаблонът не умира тихо, пази деня си и казва кой период е пропуснат. */
const PASSWORD = 'дълга-и-трудна-парола-2026';
const today = sofiaToday();
const at = (iso: string) => new Date(`${iso}T09:00:00Z`);
const day = (iso: string) => new Date(`${iso}T00:00:00Z`);
let http: HttpClient;
let owner: Session;
let orgId = '';
let seriesId = '';

async function issue(extra: Record<string, string>): Promise<string> {
  const res = await http.post(owner, `/app/o/${orgId}/nov`, {
    typeCode: '380',
    seriesId,
    issueDate: today,
    taxPointDate: today,
    currency: 'EUR',
    'buyer[name]': 'Сладкарница Роза ЕООД',
    'buyer[legalId]': '121604974',
    'buyer[street]': 'ул. „Шипка“ 1',
    'buyer[city]': 'София',
    'buyer[postalCode]': '1000',
    'buyer[countryCode]': 'BG',
    'lines[0][name]': 'Поддръжка',
    'lines[0][quantity]': '1',
    'lines[0][unitCode]': 'C62',
    'lines[0][netPrice]': '100.00',
    'lines[0][category]': 'S',
    'lines[0][rate]': '20',
    ...extra,
  });
  assert.equal(res.status, 303);
  return (
    await prisma.document.findFirstOrThrow({
      where: { organizationId: orgId },
      orderBy: { createdAt: 'desc' },
    })
  ).id;
}

const create = async (docId: string, extra: Record<string, string> = {}) =>
  (
    await http.post(owner, `/app/o/${orgId}/d/${docId}/povtaryay`, {
      name: 'Поддръжка',
      frequency: 'MONTHLY',
      nextRunOn: today,
      ...extra,
    })
  ).headers.get('location') ?? '';
const latest = () =>
  prisma.recurringInvoice.findFirstOrThrow({
    where: { organizationId: orgId },
    orderBy: { createdAt: 'desc' },
  });
const reload = (id: string) => prisma.recurringInvoice.findUniqueOrThrow({ where: { id } });
/** Адресът след успех; при отказ — страницата с причината (въведеното остава във формата). */
const change = async (id: string, path: string, fields: Record<string, string> = {}) => {
  const res = await http.post(owner, `/app/o/${orgId}/povtaryashti/${id}${path}`, fields);
  return res.headers.get('location') ?? `${res.status} ${await res.text()}`;
};

let noTerms = '';
let withTerms = '';

before(async () => {
  await truncateAll(prisma);
  await prisma.$transaction((tx) => seedPlans(tx));
  const seller = await register({
    kind: 'company',
    name: 'Иван Петров',
    email: 'owner@example.test',
    password: PASSWORD,
    acceptTerms: 'on',
    legalName: 'Пекарна Зора ЕООД',
    eik: '131063188',
    vatNumber: 'BG131063188',
    addressStreet: 'ул. „Раковски“ 2',
    addressCity: 'Перник',
    postalCode: '2300',
  });
  orgId = seller.organizationId;
  await prisma.subscription.updateMany({
    where: { organizationId: orgId },
    data: { planCode: 'pro' },
  });
  seriesId = (await prisma.documentSeries.findFirstOrThrow({ where: { organizationId: orgId } }))
    .id;
  http = await startHttp(createServer);
  owner = await http.login('owner@example.test', PASSWORD);
  noTerms = await issue({ dueDate: addDays(today, 14) });
  withTerms = await issue({ paymentTerms: 'Плащане до 7 дни' });
  await prisma.notification.deleteMany();
});

after(async () => {
  await http.close();
  await prisma.$disconnect();
});

test('№2: без условия за плащане дните до падежа са задължителни; с условия — празното издава', async () => {
  const refused = await http.post(owner, `/app/o/${orgId}/d/${noTerms}/povtaryay`, {
    name: 'Наем „Център“',
    frequency: 'QUARTERLY',
    nextRunOn: today,
    sendTo: 'naem@example.test',
    lineName: 'Наем за {период}',
  });
  assert.equal(refused.status, 400);
  assert.equal(await prisma.recurringInvoice.count(), 0);
  const page = await refused.text();
  // Отказът не губи въведеното.
  assert.match(page, /name="name"[^>]* value="Наем „Център“"/);
  assert.match(page, /value="QUARTERLY" selected/);
  assert.match(page, /name="sendTo"[^>]* value="naem@example\.test"/);
  assert.match(page, /name="lineName"[^>]* value="Наем за \{период\}"/);
  assert.match(page, /name="dueDays"[^>]* required/);
  assert.match(page, /няма условия за плащане/);

  const optional = await (await http.get(owner, `/app/o/${orgId}/d/${withTerms}/povtaryay`)).text();
  assert.doesNotMatch(optional, /name="dueDays"[^>]* required/);
  assert.match(await create(withTerms), /ok=created/);
  const template = await latest();
  assert.equal(await runDueRecurring(at(today)), 1);
  assert.equal((await reload(template.id)).failures, 0);

  assert.match(await create(noTerms, { dueDays: '10' }), /ok=created/);
  const second = await latest();
  // Редакцията също не го изпразва.
  const cleared = await change(second.id, '', {
    name: 'Поддръжка',
    frequency: 'MONTHLY',
    nextRunOn: today,
    dueDays: '',
  });
  assert.match(cleared, /^400 [^]*Попълнете „Падеж след \(дни\)“/);
  assert.equal((await reload(second.id)).dueDays, 10);
  assert.equal(await runDueRecurring(at(today)), 1);
});

test('№2: заварен шаблон без двете спира веднага — причината е на страницата, писмо до фирмата', async () => {
  const template = await latest();
  const old = await prisma.recurringInvoice.update({
    where: { id: template.id },
    data: { dueDays: null, nextRunOn: day(addDays(today, -1)), anchorDay: 31 },
  });
  assert.equal(await runDueRecurring(at(today)), 0);
  const stopped = await reload(old.id);
  assert.equal(stopped.status, 'PAUSED', 'същият отказ би се повторил — без три опита');
  assert.equal(stopped.lastError, 'noDue');
  const list = await (await http.get(owner, `/app/o/${orgId}/povtaryashti`)).text();
  assert.match(list, /няма падеж/);
  const notes = await prisma.notification.findMany({ where: { kind: 'org.recurringPaused' } });
  assert.equal(notes.length, 1);
  assert.equal(notes[0]!.toEmail, 'owner@example.test');
  const mail = await composeOrgMail(notes[0]!.kind, notes[0]!.toEmail, notes[0]!.payload);
  assert.match(mail.subject, /Поддръжка/);
  assert.match(mail.text, /няма падеж/);
  assert.match(mail.text, new RegExp(`/app/o/${orgId}/povtaryashti`));

  // „Продължи“ без поправка би спряло пак — отказва се с причината.
  assert.match(await change(old.id, '/resume'), /err=dueRequired/);
  assert.equal((await reload(old.id)).status, 'PAUSED');
});

test('№3: поправка без смяна на датата пази деня (31) и минава, макар датата да е минала', async () => {
  const template = await latest();
  const date = template.nextRunOn.toISOString().slice(0, 10);
  assert.ok(date < today);
  const saved = await change(template.id, '', {
    name: 'Поддръжка — ново име',
    frequency: 'MONTHLY',
    nextRunOn: date,
    dueDays: '10',
  });
  assert.match(saved, /ok=updated/);
  const kept = await reload(template.id);
  assert.equal(kept.anchorDay, 31);
  assert.equal(kept.name, 'Поддръжка — ново име');
  // Нова минала дата пак не се приема.
  const past = await change(template.id, '', {
    name: 'x',
    frequency: 'MONTHLY',
    nextRunOn: addDays(date, -1),
    dueDays: '10',
  });
  assert.match(past, /^400 [^]*датата не може да е в миналото/);
});

test('№16: продължаване след датата казва кои периоди са пропуснати; издаденият не се брои', async () => {
  const template = await latest();
  const start = addDays(today, -40);
  await prisma.recurringInvoice.update({
    where: { id: template.id },
    data: { nextRunOn: day(start), anchorDay: Number(start.slice(8, 10)) },
  });
  const location = await change(template.id, '/resume');
  const resumed = await reload(template.id);
  assert.equal(resumed.status, 'ACTIVE');
  const next = resumed.nextRunOn.toISOString().slice(0, 10);
  assert.ok(next >= today);
  const issued = (await prisma.document.findMany({ where: { recurringId: template.id } })).map(
    (d) => d.recurringPeriod,
  );
  const expected: string[] = [];
  for (
    let run = start;
    run < next;
    run = nextAfter(run, 'MONTHLY', Number(start.slice(8, 10)), run)
  ) {
    if (!issued.includes(periodKey(run, 'MONTHLY'))) {
      expected.push(periodLabel(run, 'MONTHLY', 'bg'));
    }
  }
  assert.ok(expected.length >= 1);
  const page = await (await http.get(owner, location)).text();
  assert.match(page, new RegExp(`Пропуснати периоди: ${expected.join(', ')}`));
  for (const key of issued) assert.ok(!location.includes(key!), `${key} вече е издаден`);

  // Навреме продължен — без предупреждение; чужд текст в адреса не излиза.
  await change(template.id, '/pause');
  const onTime = await (await http.get(owner, await change(template.id, '/resume'))).text();
  assert.doesNotMatch(onTime, /Пропуснати периоди/);
  const junk = await http.get(
    owner,
    `/app/o/${orgId}/povtaryashti?ok=resume&propusnati=${encodeURIComponent('2026-99,<b>x')}`,
  );
  assert.equal(junk.status, 200);
  assert.doesNotMatch(await junk.text(), /Пропуснати периоди/);
});

test('три поредни отказа по друга причина също пращат едно писмо', async () => {
  await prisma.notification.deleteMany();
  const template = await latest();
  await prisma.recurringInvoice.update({
    where: { id: template.id },
    data: {
      nextRunOn: day(today),
      template: { ...(template.template as object), currency: 'USD' },
    },
  });
  for (let i = 0; i < 4; i += 1) await runDueRecurring(at(today));
  const stopped = await reload(template.id);
  assert.equal(stopped.status, 'PAUSED');
  assert.equal(stopped.lastError, 'rejected');
  assert.equal(await prisma.notification.count({ where: { kind: 'org.recurringPaused' } }), 1);
});
