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
const { sofiaToday } = await import('../../src/time.js');
const { addDays } = await import('../../src/recurring/schedule.js');
const { verifyOrganizationChain } = await import('../../src/ledger/verify-org.js');

/**
 * Одитът на ядрото от 22.12.2026: грешките, които стигаха до издаден документ — несъществуваща дата, изчезнал
 * ред, чуждо известие, двойно приспаднат аванс — и повторните заявки. Всичко през формата, както го праща човек.
 */
const PASSWORD = 'дълга-и-трудна-парола-2026';
const today = sofiaToday();
let http: HttpClient;
let owner: Session;
let orgId = '';
let seriesId = '';

before(async () => {
  await truncateAll(prisma);
  await prisma.$transaction((tx) => seedPlans(tx));
  orgId = (
    await register({
      kind: 'company',
      name: 'Иван Петров',
      email: 'owner@example.test',
      password: PASSWORD,
      acceptTerms: 'on',
      legalName: 'Мебели Зора ЕООД',
      eik: '131063188',
      vatNumber: 'BG131063188',
      addressStreet: 'ул. „Раковски“ 2',
      addressCity: 'Перник',
      postalCode: '2300',
    })
  ).organizationId;
  seriesId = (await prisma.documentSeries.findFirstOrThrow({ where: { organizationId: orgId } }))
    .id;
  http = await startHttp(createServer);
  owner = await http.login('owner@example.test', PASSWORD);
});

after(async () => {
  await http.close();
  await prisma.$disconnect();
});

const HOTEL = {
  'buyer[name]': 'Хотел Струма ООД',
  'buyer[legalId]': '121604974',
  'buyer[street]': 'ул. „Шипка“ 1',
  'buyer[city]': 'София',
  'buyer[postalCode]': '1000',
  'buyer[countryCode]': 'BG',
};
const GERMAN = {
  'buyer[name]': 'Muster GmbH',
  'buyer[legalId]': '',
  'buyer[vatId]': 'DE123456789',
  'buyer[street]': 'Hauptstrasse 1',
  'buyer[city]': 'Berlin',
  'buyer[postalCode]': '10115',
  'buyer[countryCode]': 'DE',
};
const issue = (extra: Record<string, string> = {}) =>
  http.post(owner, `/app/o/${orgId}/nov`, {
    typeCode: '380',
    seriesId,
    issueDate: today,
    taxPointDate: today,
    dueDate: today,
    currency: 'EUR',
    ...HOTEL,
    'lines[0][name]': 'Изработка на шкаф',
    'lines[0][quantity]': '1',
    'lines[0][unitCode]': 'C62',
    'lines[0][netPrice]': '300.00',
    'lines[0][category]': 'S',
    'lines[0][rate]': '20',
    ...extra,
  });
const count = () => prisma.document.count({ where: { organizationId: orgId } });
const latest = () =>
  prisma.document.findFirstOrThrow({
    where: { organizationId: orgId },
    orderBy: { chainIndex: 'desc' },
  });
async function issued(extra: Record<string, string> = {}) {
  const res = await issue(extra);
  assert.equal(res.status, 303, `издаване: ${res.status}`);
  return latest();
}
async function refused(extra: Record<string, string>, reason: RegExp) {
  const before = await count();
  const res = await issue(extra);
  assert.equal(res.status, 400);
  assert.match(await res.text(), reason);
  assert.equal(await count(), before, 'нищо не е издадено');
}

test('несъществуваща или бъдеща дата не се издава и веригата остава цяла', async () => {
  await issued();
  await refused({ issueDate: '2026-02-30' }, /Невалидна дата/);
  await refused({ issueDate: addDays(today, 1) }, /в бъдещето/);
  const chain = await verifyOrganizationChain(orgId);
  assert.equal(chain.problem, null, JSON.stringify(chain.problem));
});

test('ред с цена, но без наименование, се връща за поправка с номера на реда', async () => {
  await refused(
    { 'lines[2][quantity]': '2', 'lines[2][netPrice]': '500' },
    /Полето е задължително/,
  );
});

test('сума над възможното и грешна ставка се отказват с обяснение, не с 500', async () => {
  await refused(
    { 'lines[0][quantity]': '999999999999', 'lines[0][netPrice]': '999999999999' },
    /твърде голяма/,
  );
  await refused({ 'lines[0][rate]': '2' }, /20 % или 9 %/);
});

test('вътреобщностна доставка се издава през формата с дата и държава на доставката', async () => {
  const doc = await issued({
    ...GERMAN,
    'lines[0][category]': 'K',
    'lines[0][rate]': '0',
    'exemption[category]': 'K',
    'exemption[reason]':
      'Вътреобщностна доставка — нулева ставка, чл. 53, ал. 1 във връзка с чл. 7 ЗДДС',
    'delivery[date]': today,
    'delivery[countryCode]': 'DE',
  });
  assert.equal(doc.vatCents, 0n);
  assert.match(doc.ublXml ?? '', /<cbc:ActualDeliveryDate>/);
});

test('авансът към клиент само с чужд ДДС номер се приспада в окончателната му фактура', async () => {
  const advance = await issued({ ...GERMAN, typeCode: '386', 'lines[0][netPrice]': '100.00' });
  const final = await issued({ ...GERMAN, 'advance[number]': advance.number! });
  assert.equal(final.taxExclusiveCents, 200_00n);
  assert.equal(final.precedingId, advance.id);
});

test('двоен клик с приспадане на аванс: един документ, и двете заявки водят до него', async () => {
  const advance = await issued({ typeCode: '386', 'lines[0][netPrice]': '100.00' });
  const before = await count();
  const once = { 'advance[number]': advance.number!, issueToken: 'dvoen-klik-avans-0001' };
  const both = await Promise.all([issue(once), issue(once)]);
  assert.deepEqual(
    both.map((r) => r.status),
    [303, 303],
  );
  assert.equal(both[0]!.headers.get('location'), both[1]!.headers.get('location'));
  assert.equal(await count(), before + 1);
});

test('„Анулирай и издай нов“ с вече приспаднат аванс не го приспада втори път', async () => {
  const advance = await issued({ typeCode: '386', 'lines[0][netPrice]': '100.00' });
  const final = await issued({ 'advance[number]': advance.number! });
  const replaced = await issued({
    replaces: final.id,
    annulReason: 'requisite',
    'advance[number]': advance.number!,
    'lines[1][name]': `Приспадане на аванс по фактура № ${advance.number}`,
    'lines[1][quantity]': '-1',
    'lines[1][unitCode]': 'C62',
    'lines[1][netPrice]': '100.00',
    'lines[1][category]': 'S',
    'lines[1][rate]': '20',
  });
  assert.equal(replaced.payableCents, final.payableCents);
});

test('известие към наша фактура: датата, получателят и валутата трябва да са нейните', async () => {
  const invoice = await issued();
  const note = {
    typeCode: '381',
    'preceding[number]': invoice.number!,
    'preceding[reason]': 'върната стока',
  };
  await refused({ ...note, 'preceding[issueDate]': '2020-01-01' }, /датата на фактура/i);
  await refused(
    { ...note, 'buyer[name]': 'Друга ООД', 'buyer[legalId]': '208725180' },
    /друг получател/,
  );
  await refused({ ...note, currency: 'USD', eurExchangeRate: '1.08' }, /друга валута/);
  await refused({ ...note, 'lines[0][quantity]': '-1' }, /с плюс/);
  // Повече от фактурата се издава (приспаднат аванс), но с видимо предупреждение на страницата му.
  const over = await issue({ ...note, 'lines[0][netPrice]': '900.00' });
  assert.equal(over.status, 303);
  const page = await (await http.get(owner, over.headers.get('location')!)).text();
  assert.match(page, /повече от сумата на фактурата/);
});

test('една проформа и едно плащане при повторена заявка', async () => {
  const proforma = { typeCode: 'proforma', issueToken: 'dvoen-klik-proforma-01' };
  const both = await Promise.all([issue(proforma), issue(proforma)]);
  assert.deepEqual(
    both.map((r) => r.status),
    [303, 303],
  );
  assert.equal(await prisma.proforma.count({ where: { organizationId: orgId } }), 1);

  const doc = await issued();
  const pay = () =>
    http.post(owner, `/app/o/${orgId}/d/${doc.id}/plashtane`, {
      amount: '100,00',
      paidOn: today,
      payToken: 'dvoen-klik-plashtane-1',
    });
  const paid = await Promise.all([pay(), pay()]);
  for (const res of paid) assert.match(res.headers.get('location') ?? '', /plashtane=ok/);
  assert.equal(await prisma.documentPayment.count({ where: { documentId: doc.id } }), 1);
});

test('търсенето взема „_“ и „%“ буквално; забранени знаци в адреса са 400, не 500', async () => {
  await issued({ 'buyer[name]': 'Процент 100% ООД' });
  const list = async (q: string) =>
    (await http.get(owner, `/app/o/${orgId}?q=${encodeURIComponent(q)}`)).text();
  assert.doesNotMatch(await list('_'), /Хотел Струма ООД<\//);
  assert.match(await list('100%'), /Процент 100% ООД/);
  for (const path of [
    `/app/o/${orgId}?q=%00`,
    `/app/o/${orgId}/kontragenti?q=%00`,
    `/app/o/${orgId}/d/%00`,
    `/app/o/${orgId}?sled=${Buffer.from('["a\\u0000","x"]').toString('base64url')}`,
  ]) {
    const { status } = await http.get(owner, path);
    assert.ok(status < 500, `${path}: ${status}`);
  }
});

test('контрагентът носи електронния си адрес до формата', async () => {
  const party = await prisma.party.create({
    data: {
      organizationId: orgId,
      name: 'С адрес ООД',
      addressStreet: 'ул. 1',
      addressCity: 'София',
      postalCode: '1000',
      eAddressScheme: '9926',
      eAddressValue: 'BG121604974',
    },
  });
  const page = await (await http.get(owner, `/app/o/${orgId}/nov?party=${party.id}`)).text();
  assert.match(page, /name="buyer\[eValue\]"[^>]*value="BG121604974"/);
});
