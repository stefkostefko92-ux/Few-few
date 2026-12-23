import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { prepareTestDatabase, truncateAll } from './harness.js';
import { startHttp, type HttpClient, type Session } from './http.js';
import type { InvoiceInput } from '../../src/einvoice/index.js';

prepareTestDatabase();
delete process.env['SMTP_HOST'];
const { prisma } = await import('../../src/db.js');
const { register } = await import('../../src/accounts/register.js');
const { seedPlans } = await import('../../src/billing/seed-plans.js');
const { createServer } = await import('../../src/server.js');
const { sofiaToday } = await import('../../src/time.js');
const { templateOf } = await import('../../src/recurring/recurring.js');
const { issueDocument } = await import('../../src/documents/issue.js');

/**
 * Приспадане на аванс в окончателната фактура (В9; казусът — Данъчника, 14.11.2026): ред с количество −1
 * за основата на аванса, същата ставка, BG-3 към авансовата; веднъж за аванс; само за същия получател.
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

const issue = (extra: Record<string, string>) =>
  http.post(owner, `/app/o/${orgId}/nov`, {
    typeCode: '380',
    seriesId,
    issueDate: today,
    taxPointDate: today,
    dueDate: today,
    currency: 'EUR',
    'buyer[name]': 'Хотел Струма ООД',
    'buyer[legalId]': '121604974',
    'buyer[street]': 'ул. „Шипка“ 1',
    'buyer[city]': 'София',
    'buyer[postalCode]': '1000',
    'buyer[countryCode]': 'BG',
    'lines[0][name]': 'Изработка на кухненски шкафове',
    'lines[0][quantity]': '1',
    'lines[0][unitCode]': 'C62',
    'lines[0][netPrice]': '300.00',
    'lines[0][category]': 'S',
    'lines[0][rate]': '20',
    ...extra,
  });
/** Редът за приспадане, както остава във формата на „Анулирай и издай нов“ или написан на ръка. */
const deduction = (number: string, price: string) => ({
  'lines[1][name]': `Приспадане на аванс по фактура № ${number} от ${today.split('-').reverse().join('.')}`,
  'lines[1][quantity]': '-1',
  'lines[1][unitCode]': 'C62',
  'lines[1][netPrice]': price,
  'lines[1][category]': 'S',
  'lines[1][rate]': '20',
});
const newAdvance = async (price: string) => {
  const created = await issue({
    typeCode: '386',
    'lines[0][name]': 'Аванс',
    'lines[0][netPrice]': price,
  });
  assert.equal(created.status, 303);
  return latest();
};
const latest = () =>
  prisma.document.findFirstOrThrow({
    where: { organizationId: orgId },
    orderBy: { createdAt: 'desc' },
  });

let advance = { id: '', number: '' };

test('окончателната: основата и ДДС-ът — само за остатъка; редът и препратката са в XML-а', async () => {
  const created = await issue({
    typeCode: '386',
    'lines[0][name]': 'Аванс по договор № 7',
    'lines[0][netPrice]': '100.00',
  });
  assert.equal(created.status, 303);
  const adv = await latest();
  advance = { id: adv.id, number: adv.number! };
  assert.equal(adv.typeCode, '386');

  const final = await issue({ 'advance[number]': String(Number(advance.number)) });
  assert.equal(final.status, 303, 'краткият номер се допълва до 10 цифри');
  const doc = await latest();
  assert.equal(doc.typeCode, '380');
  assert.equal(doc.taxExclusiveCents, 200_00n);
  assert.equal(doc.vatCents, 40_00n);
  assert.equal(doc.payableCents, 240_00n);
  assert.equal(doc.precedingId, advance.id, 'авансът не може да се анулира, докато е приспаднат');
  const xml = doc.ublXml ?? '';
  assert.match(xml, /<cbc:InvoicedQuantity unitCode="C62">-1<\/cbc:InvoicedQuantity>/);
  assert.match(xml, new RegExp(`Приспадане на аванс по фактура № ${advance.number}`));
  assert.match(
    xml,
    new RegExp(
      `<cac:BillingReference>\\s*<cac:InvoiceDocumentReference>\\s*<cbc:ID>${advance.number}</cbc:ID>`,
    ),
  );
  // Шаблонът на повтаряща се фактура не носи приспадането — то е еднократно.
  const template = templateOf(doc.input) as { lines: Array<{ name: string }> };
  assert.deepEqual(
    template.lines.map((l) => l.name),
    ['Изработка на кухненски шкафове'],
  );
});

test('втори път същия аванс — отказ; чужд получател — отказ; анулиране на аванса — отказ', async () => {
  const before = await prisma.document.count({ where: { organizationId: orgId } });
  const twice = await issue({ 'advance[number]': advance.number });
  assert.equal(twice.status, 400);
  assert.match(await twice.text(), /вече е приспаднат/);

  const otherBuyer = await issue({
    'advance[number]': advance.number,
    'buyer[name]': 'Друга Фирма ООД',
    'buyer[legalId]': '200000002',
  });
  assert.equal(otherBuyer.status, 400);

  const notAdvance = await issue({ 'advance[number]': (await latest()).number! });
  assert.equal(notAdvance.status, 400);
  assert.match(await notAdvance.text(), /Няма издадена авансова фактура/);
  assert.equal(
    await prisma.document.count({ where: { organizationId: orgId } }),
    before,
    'номерът не изгаря',
  );

  const annul = await issue({
    typeCode: '386',
    replaces: advance.id,
    annulReason: 'requisite',
    'lines[0][netPrice]': '100.00',
  });
  assert.equal(annul.status, 400, 'приспаднатият аванс не се анулира');
});

test('„Анулирай и издай нов“ на окончателната — приспадането минава в новата', async () => {
  const final = await prisma.document.findFirstOrThrow({
    where: { organizationId: orgId, precedingId: advance.id, status: 'ISSUED' },
  });
  const replaced = await issue({
    replaces: final.id,
    annulReason: 'requisite',
    'advance[number]': advance.number,
    'buyer[street]': 'ул. „Шипка“ 11',
  });
  assert.equal(replaced.status, 303);
  const fresh = await latest();
  assert.equal(fresh.precedingId, advance.id);
  assert.equal(fresh.taxExclusiveCents, 200_00n);
  assert.equal(
    (await prisma.document.findUniqueOrThrow({ where: { id: final.id } })).status,
    'CANCELLED',
  );
});

test('аванс с известие — без автоматично приспадане; известие към приспаднат аванс — отказ', async () => {
  // Приспаднатият аванс (първият) не се коригира с известие — поправката е към окончателната.
  const toDeducted = await issue({
    typeCode: '381',
    'preceding[number]': advance.number,
    'preceding[reason]': 'грешна сума на аванса',
    'lines[0][netPrice]': '10.00',
  });
  assert.equal(toDeducted.status, 400);
  assert.match(await toDeducted.text(), /вече е приспаднат/);

  // Нов аванс, намален с кредитно известие — окончателната не го приспада наслуки.
  assert.equal(
    (
      await issue({
        typeCode: '386',
        'lines[0][name]': 'Аванс № 8',
        'lines[0][netPrice]': '1000.00',
      })
    ).status,
    303,
  );
  const second = await latest();
  const credit = await issue({
    typeCode: '381',
    'preceding[number]': second.number!,
    'preceding[reason]': 'намален аванс',
    'lines[0][netPrice]': '400.00',
  });
  assert.equal(credit.status, 303);
  const final = await issue({ 'advance[number]': second.number! });
  assert.equal(final.status, 400);
  assert.match(await final.text(), /има издадено известие/);
});

test('един аванс не намалява ДДС два пъти: ред от анулирания документ или на ръка се брои', async () => {
  const paid = await newAdvance('100.00');
  assert.equal((await issue({ 'advance[number]': paid.number! })).status, 303);
  const first = await latest();

  // „Анулирай и издай нов“ с пренесения ред, но с изчистени „Към фактура №“ и „Аванс по фактура №“.
  const replaced = await issue({
    replaces: first.id,
    annulReason: 'requisite',
    ...deduction(paid.number!, '100.00'),
  });
  assert.equal(replaced.status, 303, await replaced.clone().text());
  const second = await latest();
  assert.equal(second.taxExclusiveCents, 200_00n);

  const again = await issue({ 'advance[number]': paid.number! });
  assert.equal(again.status, 400);
  assert.match(await again.text(), /вече е приспаднат/);
  const byHand = await issue({
    ...deduction(paid.number!, '100.00'),
    'preceding[number]': paid.number!,
  });
  assert.equal(byHand.status, 400);
  assert.match(await byHand.text(), /се приспада повече от основата му \(100\.00 EUR\)/);

  // И без препратка фактурата държи аванса: той не се анулира и не се коригира с известие.
  const annul = await issue({
    typeCode: '386',
    replaces: paid.id,
    annulReason: 'requisite',
    'lines[0][netPrice]': '100.00',
  });
  assert.equal(annul.status, 400);
  const note = await issue({
    typeCode: '381',
    'preceding[number]': paid.number!,
    'preceding[reason]': 'грешна сума',
    'lines[0][netPrice]': '10.00',
  });
  assert.equal(note.status, 400);
});

test('аванс на части в две фактури минава до основата му; с кредитно известие — до остатъка', async () => {
  const paid = await newAdvance('100.00');
  assert.equal((await issue(deduction(paid.number!, '60.00'))).status, 303);
  assert.equal((await issue(deduction(paid.number!, '50.00'))).status, 400);
  assert.equal((await issue(deduction(paid.number!, '40.00'))).status, 303);

  const reduced = await newAdvance('100.00');
  const credit = await issue({
    typeCode: '381',
    'preceding[number]': reduced.number!,
    'preceding[reason]': 'намален аванс',
    'lines[0][netPrice]': '30.00',
  });
  assert.equal(credit.status, 303);
  assert.equal((await issue(deduction(reduced.number!, '100.00'))).status, 400);
  assert.equal((await issue(deduction(reduced.number!, '70.00'))).status, 303);
  // Аванс от предишна програма не е в базата — редът на ръка минава.
  assert.equal((await issue(deduction('0000777777', '70.00'))).status, 303);
});

test('известие към две фактури: личи и при втората — авансът не се приспада и не се анулира', async () => {
  assert.equal((await issue({})).status, 303);
  const invoice = await latest();
  const paid = await newAdvance('100.00');
  const owned = await prisma.membership.findFirstOrThrow({ where: { organizationId: orgId } });
  const access = {
    organizationId: orgId,
    role: 'OWNER' as const,
    viaFirmId: null,
    mandateId: null,
  };
  const { number: _number, seller: _seller, ...rest } = invoice.input as unknown as InvoiceInput;
  await issueDocument(access, owned.userId, {
    ...rest,
    seriesId,
    typeCode: '381',
    notes: ['върната стока'],
    precedingInvoices: [{ number: invoice.number! }, { number: paid.number! }],
  });
  const final = await issue({ 'advance[number]': paid.number! });
  assert.equal(final.status, 400);
  assert.match(await final.text(), /има издадено известие/);
  const annul = await issue({
    typeCode: '386',
    replaces: paid.id,
    annulReason: 'requisite',
    'lines[0][netPrice]': '100.00',
  });
  assert.equal(annul.status, 400);
});

test('проформа с „Приспадни аванс“ — отказ на полето, не проформа за цялата сума', async () => {
  const paid = await newAdvance('100.00');
  const refused = await issue({ typeCode: 'proforma', 'advance[number]': paid.number! });
  assert.equal(refused.status, 400);
  assert.match(await refused.text(), /Аванс се приспада само във фактура/);
  assert.equal(await prisma.proforma.count({ where: { organizationId: orgId } }), 0);
});
