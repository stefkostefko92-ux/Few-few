import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { prepareTestDatabase, truncateAll } from './harness.js';
import { startHttp, type HttpClient, type Session } from './http.js';

prepareTestDatabase();
delete process.env['SMTP_HOST'];
process.env['REGISTRATION_OPEN'] = 'true';
const { prisma } = await import('../../src/db.js');
const { register } = await import('../../src/accounts/register.js');
const { seedPlans } = await import('../../src/billing/seed-plans.js');
const { createServer } = await import('../../src/server.js');
const { INBOX_PEOPLE, inboxEmails } = await import('../../src/inbox/recipients.js');

/**
 * Одит 1 и 6 (23.12.2026): отказана форма не губи въведеното и казва кое поле е сгрешено; кодът на артикула
 * стига до документа; държава извън ISO 3166-1 не влиза в каталога; кантората чува за шкафчето на клиента си.
 */
const PASSWORD = 'дълга-и-трудна-парола-2026';
let http: HttpClient;
let owner: Session;
let orgId = '';
let firmId = '';

const base = {
  password: PASSWORD,
  acceptTerms: 'on' as const,
  addressStreet: 'ул. „Раковски“ 2',
  addressCity: 'Перник',
  postalCode: '2300',
};

before(async () => {
  await truncateAll(prisma);
  await prisma.$transaction((tx) => seedPlans(tx));
  orgId = (
    await register({
      ...base,
      kind: 'company',
      name: 'Ива Петрова',
      email: 'owner@example.test',
      legalName: 'Пекарна Зора ЕООД',
      eik: '131063188',
      vatNumber: 'BG131063188',
    })
  ).organizationId;
  firmId = (
    await register({
      ...base,
      kind: 'accountant',
      name: 'Цвета Колева',
      email: 'firm@example.test',
      legalName: 'Кантора ООД',
      eik: '121604974',
    })
  ).organizationId;
  http = await startHttp(createServer);
  owner = await http.login('owner@example.test', PASSWORD);
});

after(async () => {
  await http.close();
  await prisma.$disconnect();
});

test('„Данни на фирмата“: отказът пази въведеното и назовава полетата', async () => {
  const res = await http.post(owner, `/app/o/${orgId}/nastroyki/danni`, {
    legalName: 'Пекарна Зора 2 ЕООД',
    vatNumber: 'BG121604974',
    addressStreet: 'бул. „България“ 10',
    addressCity: 'Радомир',
    postalCode: '2400',
    iban: 'BG00-грешка',
    bic: '',
    bankName: '',
    email: 'office@example.test',
    phone: '',
  });
  assert.equal(res.status, 400);
  const page = await res.text();
  assert.match(page, /Проверете: „IBAN“\./);
  assert.match(page, /name="iban" value="BG00-грешка" aria-invalid="true"/);
  assert.match(page, /name="addressCity" value="Радомир"/);
  assert.match(page, /name="email" value="office@example\.test"/);
  const org = await prisma.organization.findUniqueOrThrow({ where: { id: orgId } });
  assert.equal(org.addressCity, 'Перник', 'нищо не е записано');
});

test('грешка във вида на PDF не скрива „Данни на фирмата“ от собственика', async () => {
  const res = await http.post(owner, `/app/o/${orgId}/nastroyki/pdf`, { accent: 'не-цвят' });
  assert.equal(res.status, 400);
  assert.match(await res.text(), /action="[^"]*\/nastroyki\/danni#danni"/);
});

test('контрагент: „UK“ и „ZZ“ не са държави по ISO 3166-1; GB минава', async () => {
  const party = (countryCode: string) =>
    http.post(owner, `/app/o/${orgId}/kontragenti/nov`, {
      kind: 'CUSTOMER',
      name: `Клиент ${countryCode}`,
      countryCode,
      addressStreet: 'High St 1',
      addressCity: 'London',
    });
  for (const code of ['UK', 'ZZ']) {
    const res = await party(code);
    assert.equal(res.status, 400, code);
    assert.match(await res.text(), /Държавата е двубуквен код/);
  }
  assert.equal((await party('GB')).status, 303);
  assert.equal(await prisma.party.count({ where: { organizationId: orgId } }), 1);
});

test('кодът на избрания артикул стига до документа и до XML-а', async () => {
  await prisma.item.create({
    data: { organizationId: orgId, name: 'Хляб „Зора“', netPrice: '1.25', sellerItemId: 'HL-01' },
  });
  const form = await (await http.get(owner, `/app/o/${orgId}/nov`)).text();
  assert.match(form, /data-code="HL-01"/);
  assert.match(form, /type="hidden" name="lines\[0\]\[itemCode\]"/);
  const series = await prisma.documentSeries.findFirstOrThrow({ where: { organizationId: orgId } });
  const today = new Date().toISOString().slice(0, 10);
  const res = await http.post(owner, `/app/o/${orgId}/nov`, {
    typeCode: '380',
    seriesId: series.id,
    issueDate: today,
    taxPointDate: today,
    dueDate: today,
    currency: 'EUR',
    'buyer[name]': 'Сладкарница Роза ЕООД',
    'buyer[street]': 'ул. „Шипка“ 1',
    'buyer[city]': 'София',
    'buyer[countryCode]': 'BG',
    'buyer[eScheme]': '0088',
    'buyer[eValue]': '3800000000008',
    'lines[0][name]': 'Хляб „Зора“',
    'lines[0][itemCode]': 'HL-01',
    'lines[0][quantity]': '10',
    'lines[0][unitCode]': 'C62',
    'lines[0][netPrice]': '1.25',
    'lines[0][category]': 'S',
    'lines[0][rate]': '20',
    saveBuyer: 'on',
  });
  assert.equal(res.status, 303, await res.text());
  const doc = await prisma.document.findFirstOrThrow({ where: { organizationId: orgId } });
  assert.match(
    doc.ublXml ?? '',
    /<cac:SellersItemIdentification>\s*<cbc:ID>HL-01<\/cbc:ID>\s*<\/cac:SellersItemIdentification>/,
  );
  // Въведеният електронен адрес на получателя се пази с контрагента.
  const saved = await prisma.party.findFirstOrThrow({ where: { name: 'Сладкарница Роза ЕООД' } });
  assert.equal(saved.eAddressScheme, '0088');
  assert.equal(saved.eAddressValue, '3800000000008');
});

test('шкафчето: писмата стигат до фирмата и до кантората с действащо пълномощно, не до чакаща', async () => {
  const mandate = await prisma.clientMandate.create({
    data: {
      firmId,
      clientId: orgId,
      status: 'PENDING',
      documentRef: 'Пълномощно № 1',
      validFrom: new Date('2026-12-01'),
    },
  });
  const people = () =>
    prisma.organization.findUniqueOrThrow({ where: { id: orgId }, select: INBOX_PEOPLE });
  assert.deepEqual([...inboxEmails(await people())], ['owner@example.test']);
  await prisma.clientMandate.update({ where: { id: mandate.id }, data: { status: 'ACTIVE' } });
  assert.deepEqual([...inboxEmails(await people())].sort(), [
    'firm@example.test',
    'owner@example.test',
  ]);
});
