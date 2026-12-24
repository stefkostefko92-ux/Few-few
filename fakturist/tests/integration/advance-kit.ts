import assert from 'node:assert/strict';
import { after, before } from 'node:test';
import { prepareTestDatabase, truncateAll } from './harness.js';

prepareTestDatabase();
delete process.env['SMTP_HOST'];
export const { prisma } = await import('../../src/db.js');
const { register } = await import('../../src/accounts/register.js');
const { seedPlans } = await import('../../src/billing/seed-plans.js');
const { sofiaToday } = await import('../../src/time.js');
const { IssueRejected } = await import('../../src/documents/issue-parts.js');
const { issueDocument, IssueRequestSchema } = await import('../../src/documents/issue.js');

/** Общото за тестовете на авансите: една фирма, един получател и издаване направо през `issueDocument`. */
const today = sofiaToday();
export const bgToday = today.split('-').reverse().join('.');
let access = { organizationId: '', role: 'OWNER' as const, viaFirmId: null, mandateId: null };
let userId = '';
let seriesId = '';

before(async () => {
  await truncateAll(prisma);
  await prisma.$transaction((tx) => seedPlans(tx));
  const { organizationId } = await register({
    kind: 'company',
    name: 'Иван Петров',
    email: 'owner@example.test',
    password: 'дълга-и-трудна-парола-2026',
    acceptTerms: 'on',
    legalName: 'Мебели Зора ЕООД',
    eik: '131063188',
    vatNumber: 'BG131063188',
    addressStreet: 'ул. „Раковски“ 2',
    addressCity: 'Перник',
    postalCode: '2300',
  });
  access = { ...access, organizationId };
  const [series, member] = await Promise.all([
    prisma.documentSeries.findFirstOrThrow({ where: { organizationId } }),
    prisma.membership.findFirstOrThrow({ where: { organizationId } }),
  ]);
  seriesId = series.id;
  userId = member.userId;
});
after(() => prisma.$disconnect());

export const line = (name: string, price: string, rate = '20', quantity = '1') => ({
  name,
  quantity,
  unitCode: 'C62',
  netPrice: price,
  vat: { category: 'S', rate },
});
export const deduction = (number: string, price: string, rate = '20') =>
  line(`Приспадане на аванс по фактура № ${number} от ${bgToday}`, price, rate, '-1');
export const buyer = (name = 'Хотел Струма ООД', legalId = '121604974') => ({
  name,
  legalId,
  address: { street: 'ул. „Шипка“ 1', city: 'София', postalCode: '1000', countryCode: 'BG' },
});

export type Line = ReturnType<typeof line>;
type Options = Parameters<typeof issueDocument>[3];
export async function issue(
  typeCode: string,
  lines: Line[],
  extra: object = {},
  options: Options = {},
) {
  const request = IssueRequestSchema.parse({
    typeCode,
    seriesId,
    issueDate: today,
    taxPointDate: today,
    dueDate: today,
    currency: 'EUR',
    buyer: buyer(),
    lines: lines.map((l, i) => ({ ...l, id: String(i + 1) })),
    ...extra,
  });
  const { id } = await issueDocument(access, userId, request, options);
  const document = await prisma.document.findUniqueOrThrow({ where: { id } });
  return { id, number: document.number!, vatCents: document.vatCents };
}
export const advance = (price: string, rate = '20') => issue('386', [line('Аванс', price, rate)]);
export const note = (typeCode: '381' | '383', to: string[], lines: Line[], replaced?: string) =>
  issue(
    typeCode,
    lines,
    { notes: ['корекция'], precedingInvoices: to.map((number) => ({ number })) },
    replaced ? { replaces: { documentId: replaced, reason: 'requisite' } } : {},
  );
export const refused = (promise: Promise<unknown>, message: RegExp) =>
  assert.rejects(promise, (error: unknown) => {
    assert.ok(error instanceof IssueRejected, String(error));
    assert.match(error.issues.map((i) => i.message.bg).join('\n'), message);
    return true;
  });
export const OVER = /се приспада повече от основата му/;
