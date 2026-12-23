import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { prepareTestDatabase, truncateAll } from './harness.js';
import { startHttp, type HttpClient, type Session } from './http.js';
import { hookSecretOf, installFakeEConnect, postHook, postSignedRaw } from './peppol-fake.js';

prepareTestDatabase();
delete process.env['SMTP_HOST'];
const { prisma } = await import('../../src/db.js');
const { register } = await import('../../src/accounts/register.js');
const { seedPlans } = await import('../../src/billing/seed-plans.js');
const { createServer } = await import('../../src/server.js');
const { saveIntegration, invalidateIntegrations } = await import('../../src/admin/integrations.js');
const { invalidateSettings } = await import('../../src/admin/settings.js');
const { accessPoint } = await import('../../src/peppol/settings.js');
const { EConnectAccessPoint } = await import('../../src/peppol/econnect.js');
const { MAX_ATTEMPTS, sendDueTransmissions } = await import('../../src/peppol/transmissions.js');
const { handlePeppolWebhook } = await import('../../src/peppol/webhook.js');
const { calculate, toUbl } = await import('../../src/einvoice/index.js');
const { domestic } = await import('../fixtures/einvoice-samples.js');
const { createHmac } = await import('node:crypto');
const { sofiaToday, MINUTE } = await import('../../src/time.js');

/** Одитът от 22.12.2026, №1–5 и 17: изпращането и известията при анулиране, сривове и размесен ред. */
const PASSWORD = 'дълга-и-трудна-парола-2026';
const PARTY = '9926:BG131063188';
const today = sofiaToday();
const fake = installFakeEConnect();
let http: HttpClient;
let owner: Session;
let orgId = '';
let seriesId = '';
let secret = '';

function form(extra: Record<string, string> = {}): Record<string, string> {
  return {
    typeCode: '380',
    seriesId,
    issueDate: today,
    taxPointDate: today,
    dueDate: today,
    currency: 'EUR',
    'buyer[name]': 'Сладкарница Роза ЕООД',
    'buyer[legalId]': '121604974',
    'buyer[vatId]': 'BG121604974',
    'buyer[street]': 'ул. „Шипка“ 1',
    'buyer[city]': 'София',
    'buyer[postalCode]': '1000',
    'buyer[countryCode]': 'BG',
    'buyer[eScheme]': '9926',
    'buyer[eValue]': 'BG121604974',
    buyerReference: 'PO-1',
    'lines[0][name]': 'Торта',
    'lines[0][quantity]': '1',
    'lines[0][unitCode]': 'C62',
    'lines[0][netPrice]': '100.00',
    'lines[0][category]': 'S',
    'lines[0][rate]': '20',
    sendPeppol: 'on',
    ...extra,
  };
}

/** Издава документ за Peppol и връща предаването му (в опашката). */
async function queued() {
  const res = await http.post(owner, `/app/o/${orgId}/nov`, form());
  assert.equal(res.status, 303);
  return prisma.peppolTransmission.findFirstOrThrow({ orderBy: { createdAt: 'desc' } });
}
const row = (id: string) => prisma.peppolTransmission.findUniqueOrThrow({ where: { id } });
const resend = async (documentId: string) =>
  (await http.post(owner, `/app/o/${orgId}/d/${documentId}/peppol`, {})).headers.get('location');
const hook = (topic: string, documentId: string, sentOn = new Date()) =>
  postHook(
    fake,
    http.origin,
    { topic, partyId: PARTY, documentId, sentOn: sentOn.toISOString() },
    { secret },
  );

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
      legalName: 'Пекарна Зора ЕООД',
      eik: '131063188',
      vatNumber: 'BG131063188',
      addressStreet: 'ул. „Раковски“ 2',
      addressCity: 'Перник',
      postalCode: '2300',
    })
  ).organizationId;
  await prisma.organization.update({ where: { id: orgId }, data: { verifiedAt: new Date() } });
  seriesId = (await prisma.documentSeries.findFirstOrThrow({ where: { organizationId: orgId } }))
    .id;
  const master = await prisma.user.create({
    data: { email: 'm@example.test', name: 'М', passwordHash: 'x', platformRole: 'MASTER' },
  });
  await saveIntegration({
    code: 'peppol',
    config: { environment: 'acceptance', clientId: 'fakturist' },
    secrets: { clientSecret: 'client-secret-123456' },
    changed: ['clientSecret'],
    cleared: [],
    actorId: master.id,
  });
  invalidateIntegrations();
  await prisma.setting.create({ data: { key: 'peppol.pilotOrgIds', value: orgId } });
  invalidateSettings();
  http = await startHttp(createServer);
  owner = await http.login('owner@example.test', PASSWORD);
  await http.post(owner, `/app/o/${orgId}/peppol/vklyuchi`, {});
  secret = hookSecretOf(fake.enrolled[0]!);
});

after(async () => {
  fake.restore();
  await http.close();
  await prisma.$disconnect();
});

test('№1: документ, анулиран преди работникът да мине, не тръгва към получателя', async () => {
  const old = await queued();
  const res = await http.post(
    owner,
    `/app/o/${orgId}/nov`,
    form({ sendPeppol: '', replaces: old.documentId, annulReason: 'requisite' }),
  );
  assert.equal(res.status, 303);
  const document = await prisma.document.findUniqueOrThrow({ where: { id: old.documentId } });
  assert.equal(document.status, 'CANCELLED');
  assert.equal(await sendDueTransmissions(await accessPoint()), 0);
  assert.equal(fake.sent.length, 0);
  const after = await row(old.id);
  assert.equal(after.status, 'FAILED');
  assert.match(after.lastError ?? '', /анулиран/);
});

test('№2: срив при токена е временен — изпращането чака, получената фактура не се губи', async () => {
  const tx = await queued();
  fake.state.tokenBroken = true;
  // Нов клиент: в кеша на стария има токен.
  const ap = new EConnectAccessPoint({
    environment: 'acceptance',
    clientId: 'fakturist',
    clientSecret: 'client-secret-123456',
  });
  assert.equal(await sendDueTransmissions(ap), 0);
  assert.equal((await row(tx.id)).status, 'QUEUED');
  const rawBody = Buffer.from(
    JSON.stringify({ topic: 'InvoiceReceived', partyId: PARTY, documentId: 'in-1' }),
  );
  const signature = `sha256=${createHmac('sha256', secret).update(rawBody).digest('hex')}`;
  assert.equal((await handlePeppolWebhook({ rawBody, signature, ap })).status, 500);
  fake.state.tokenBroken = false;
  fake.state.downloadXml = toUbl(domestic, calculate(domestic));
  assert.deepEqual(await handlePeppolWebhook({ rawBody, signature, ap }), {
    status: 200,
    result: 'processed',
  });
  assert.equal(await prisma.incomingInvoice.count({ where: { source: 'PEPPOL' } }), 1);
  await prisma.peppolTransmission.delete({ where: { id: tx.id } });
});

test('№3: неуспешно изпращане се праща пак; отказан ключ (401) не е окончателен отказ', async () => {
  const tx = await queued();
  const ap = await accessPoint();
  fake.state.sendStatus = 401;
  await sendDueTransmissions(ap);
  assert.equal((await row(tx.id)).status, 'QUEUED', '401 — нов опит, не край');
  await prisma.peppolTransmission.update({
    where: { id: tx.id },
    data: { nextAttemptAt: new Date() },
  });
  fake.state.sendStatus = 400;
  await sendDueTransmissions(ap);
  fake.state.sendStatus = null;
  const failed = await row(tx.id);
  assert.equal(failed.status, 'FAILED');
  const page = await (await http.get(owner, `/app/o/${orgId}/d/${tx.documentId}`)).text();
  assert.match(page, /Опитай пак/);
  assert.match((await resend(tx.documentId)) ?? '', /peppol=queued/);
  const again = await row(tx.id);
  assert.deepEqual([again.status, again.attempts, again.lastError], ['QUEUED', 0, null]);
  assert.notEqual(
    again.providerDocumentId,
    failed.providerDocumentId,
    'отказаният номер е изхабен',
  );
  assert.match((await resend(tx.documentId)) ?? '', /peppol=already/, 'в опашката — не втори път');
  assert.equal(await sendDueTransmissions(ap), 1);
  assert.equal((await row(tx.id)).status, 'ACCEPTED');
});

test('№3: изчерпани опити — същият номер (доставчикът може да го е приел); след грешка при доставка — нов', async () => {
  const tx = await queued();
  await prisma.peppolTransmission.update({
    where: { id: tx.id },
    data: { status: 'FAILED', attempts: MAX_ATTEMPTS },
  });
  await resend(tx.documentId);
  assert.equal((await row(tx.id)).providerDocumentId, tx.providerDocumentId);
  assert.equal((await hook('InvoiceSentError', tx.providerDocumentId)).status, 200);
  await prisma.peppolTransmission.update({
    where: { id: tx.id },
    data: { attempts: MAX_ATTEMPTS },
  });
  await resend(tx.documentId);
  assert.notEqual((await row(tx.id)).providerDocumentId, tx.providerDocumentId);
  await prisma.peppolTransmission.delete({ where: { id: tx.id } });
});

test('№4: закъсняло „нов опит“ не отменя грешката, закъсняла грешка не отменя доставката', async () => {
  const tx = await queued();
  const now = Date.now();
  await hook('InvoiceSentError', tx.providerDocumentId, new Date(now));
  await hook('InvoiceSentRetry', tx.providerDocumentId, new Date(now - MINUTE));
  assert.equal((await row(tx.id)).status, 'FAILED');
  await hook('InvoiceSent', tx.providerDocumentId, new Date(now - MINUTE));
  assert.equal((await row(tx.id)).status, 'FAILED', 'по-старо „изпратено“ не отменя грешката');
  await hook('InvoiceSent', tx.providerDocumentId, new Date(now));
  assert.equal((await row(tx.id)).sentAt?.getTime(), now, 'часът на доставката е от известието');
  await hook('InvoiceSentError', tx.providerDocumentId, new Date(now - MINUTE));
  assert.equal((await row(tx.id)).status, 'SENT', 'по-стара грешка');
  await hook('InvoiceSent', tx.providerDocumentId, new Date(now + 2 * MINUTE));
  await hook('InvoiceSent', tx.providerDocumentId, new Date(now + MINUTE));
  await hook('InvoiceSentError', tx.providerDocumentId, new Date(now + MINUTE));
  assert.equal((await row(tx.id)).status, 'SENT', 'грешка между две доставки');
  await hook('InvoiceSentError', tx.providerDocumentId, new Date(now + 3 * MINUTE));
  assert.equal((await row(tx.id)).status, 'FAILED', 'по-нова грешка');
  await prisma.peppolTransmission.delete({ where: { id: tx.id } });
});

test('№5: прието, но необработено известие се дообработва и след 5 минути; непознато старо — отказ', async () => {
  const before = await prisma.incomingInvoice.count();
  const input = { ...domestic, number: '0000000055' };
  fake.state.downloadXml = toUbl(input, calculate(input));
  fake.state.downloadFails = true;
  const raw = (documentId: string) =>
    JSON.stringify({
      topic: 'InvoiceReceived',
      partyId: PARTY,
      documentId,
      sentOn: new Date().toISOString(),
    });
  const known = raw('late-1');
  assert.equal((await postSignedRaw(fake, http.origin, known, { secret })).status, 500);
  fake.state.downloadFails = false;
  // Страница за поддръжка с код 200 вместо документа: пак опит, известието не е обработено.
  const document = fake.state.downloadXml;
  fake.state.downloadXml = '<!DOCTYPE html><html><body>Maintenance</body></html>';
  assert.equal((await postSignedRaw(fake, http.origin, known, { secret })).status, 500);
  fake.state.downloadXml = document;
  const later = new Date(Date.now() + 6 * MINUTE);
  const deliver = async (body: string, key = secret) => {
    const rawBody = Buffer.from(body);
    const signature = `sha256=${createHmac('sha256', key).update(rawBody).digest('hex')}`;
    return handlePeppolWebhook({ rawBody, signature, ap: await accessPoint(), now: later });
  };
  assert.equal((await deliver(raw('late-2'))).result, 'stale');
  assert.equal((await deliver(known, 'друга-тайна')).result, 'signature');
  assert.equal((await deliver(known)).result, 'processed');
  assert.equal(await prisma.incomingInvoice.count(), before + 1);
  assert.equal((await deliver(known)).result, 'duplicate');
});

test('№17: получател, който не е в Peppol — отказ преди издаването; неуспешна проверка не спира', async () => {
  const count = () => prisma.document.count({ where: { organizationId: orgId } });
  const documents = await count();
  fake.state.recipient = 'missing';
  const refused = await http.post(owner, `/app/o/${orgId}/nov`, form());
  assert.equal(refused.status, 400);
  assert.match(await refused.text(), /не може да получава е-фактури през Peppol/);
  assert.equal(await count(), documents, 'номерът не е изхабен');
  fake.state.recipient = 'fails';
  const tx = await queued();
  assert.equal(tx.status, 'QUEUED');
  // И от страницата на вече издаден документ.
  await prisma.peppolTransmission.delete({ where: { id: tx.id } });
  fake.state.recipient = 'missing';
  assert.match((await resend(tx.documentId)) ?? '', /peppol=unreachable/);
  assert.equal(await prisma.peppolTransmission.count({ where: { documentId: tx.documentId } }), 0);
  fake.state.recipient = 'found';
  assert.match((await resend(tx.documentId)) ?? '', /peppol=queued/);
});
