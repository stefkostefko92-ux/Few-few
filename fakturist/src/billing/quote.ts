import { prisma } from '../db.js';
import { setting } from '../admin/settings.js';
import { planLimits } from './entitlements.js';
import { currentCredit } from './proration.js';
import { BillingError, vatCents, type Interval } from './billing-core.js';

/**
 * Цената на поръчката (SPEC 49) — смята се САМО тук: и страницата „План“, и поръчката четат от `quotePlan`,
 * затова цената пред човека е цената в поръчката.
 */
export interface Quote {
  planCode: string;
  planName: { bg: string; en: string };
  interval: Interval;
  /** Цената на плана (основа) преди прихващането. */
  listNetCents: number;
  /** Прихванатата неизползвана част от сегашния платен план (proration.ts); 0 — няма. */
  creditCents: number;
  /** Абонаментът, от който е прихващането; null — няма. */
  creditSubscriptionId: string | null;
  /** Основата за плащане — след прихващането. */
  netCents: number;
  vatCents: number;
  totalCents: number;
  /** Фирмите-клиенти, за които е цената; null — планът не е на брой. */
  clientCompanies: number | null;
  /** Цената е за следващия клиент: безплатните са изчерпани, а кантората още не плаща. */
  nextClient: boolean;
}

export async function quotePlan(
  organizationId: string,
  planCode: string,
  interval: Interval,
): Promise<Quote> {
  const [org, plan] = await Promise.all([
    prisma.organization.findUnique({ where: { id: organizationId }, select: { kind: true } }),
    prisma.plan.findUnique({ where: { code: planCode } }),
  ]);
  if (!org || !plan || !plan.isActive || !plan.isPublic) throw new BillingError('notFound');
  // Доставчикът не си продава план сам на себе си (и заключванията биха се заплели).
  if (organizationId === (await setting('billing.supplierOrgId')))
    throw new BillingError('notFound');
  const audience = org.kind === 'ACCOUNTING_FIRM' ? 'ACCOUNTANT' : 'COMPANY';
  if (plan.audience !== audience) throw new BillingError('audience');
  const base = interval === 'YEAR' ? plan.priceYearlyCents : plan.priceMonthlyCents;
  if (base === null) throw new BillingError('noPrice');
  let clients: number | null = null;
  let nextClient = false;
  let net = base;
  if (plan.perClientCompanyCents !== null) {
    clients = await prisma.clientMandate.count({
      where: { firmId: organizationId, status: 'ACTIVE' },
    });
    const included = plan.includedClientCompanies ?? 0;
    // Кантора без платен план, стигнала безплатния праг: следващият клиент иска платен план (същият брой като
    // в app-clients.ts — и чакащите пълномощни), затова поръчката е поне за него (одит 2, №1).
    if (clients <= included && !(await planLimits(prisma, organizationId)).paid) {
      const taken = await prisma.clientMandate.count({
        where: { firmId: organizationId, status: { in: ['PENDING', 'ACTIVE'] } },
      });
      if (taken >= included) {
        clients = included + 1;
        nextClient = true;
      }
    }
    const extra = Math.max(0, clients - included);
    net += extra * plan.perClientCompanyCents * (interval === 'YEAR' ? 12 : 1);
  }
  if (net <= 0) throw new BillingError('free');
  // Смяна на платен план: неизползваната част от платеното се приспада (решение на собственика).
  const credit = await currentCredit(organizationId, plan.code, interval);
  const creditCents = credit?.cents ?? 0;
  // Кредитът покрива целия нов период (по-евтин план) — смяната е след края на платения период.
  if (creditCents >= net) throw new BillingError('downgrade');
  const payable = net - creditCents;
  const vat = vatCents(payable);
  return {
    planCode: plan.code,
    planName: { bg: plan.nameBg, en: plan.nameEn },
    interval,
    listNetCents: net,
    creditCents,
    creditSubscriptionId: credit?.subscriptionId ?? null,
    netCents: payable,
    vatCents: vat,
    totalCents: payable + vat,
    clientCompanies: clients,
    nextClient,
  };
}
