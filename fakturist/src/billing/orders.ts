import { randomBytes } from 'node:crypto';
import { prisma } from '../db.js';
import { canIssue, verificationEnforced } from '../verification/status.js';
import { audit } from '../audit.js';
import { setting } from '../admin/settings.js';
import { issueSettings } from '../documents/issue.js';
import { issuePlanInvoice } from './plan-invoice.js';
import { CREDIT_GRACE_MS, subscriptionCredit } from './proration.js';
import { nextPeriod } from './period.js';
import { quotePlan, type Quote } from './quote.js';
import {
  BillingError,
  VAT_RATE_PERCENT,
  vatCents,
  type Interval,
  type OrderMethod,
} from './billing-core.js';

/**
 * Поръчка и плащане на план (SPEC 49–50; ДДС — docs/kazus-dds-abonamenti.md). Сумата се смята САМО тук:
 * цената на плана (без ДДС) + ДДС 20 % (всички клиенти засега са български фирми — регистрацията иска
 * ЕИК). Карта → Revolut, активиране само след проверен webhook и повторно четене на поръчката; банков
 * превод → основание „FKT-…“, активиране от мастър панела. Активирането и фактурата от Карбон Стелт
 * (организацията от настройката `billing.supplierOrgId`) са в една транзакция; BT-7 е датата на плащането.
 */
export { BillingError, VAT_RATE_PERCENT, vatCents, type Interval, type OrderMethod };

export { quotePlan, type Quote } from './quote.js';

/** Основанието за превода: „FKT-“ + 8 знака без лесни за бъркане (0/O, 1/I). */
export function newReference(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = randomBytes(8);
  return `FKT-${Array.from(bytes, (b) => alphabet[b % alphabet.length]).join('')}`;
}

/** Нова поръчка: чакащите поръчки на фирмата се затварят (валидна за плащане е последната). */
export async function createOrder(input: {
  organizationId: string;
  actorId: string;
  planCode: string;
  interval: Interval;
  method: OrderMethod;
}): Promise<{ paymentId: string; reference: string; quote: Quote }> {
  const supplier = await setting('billing.supplierOrgId');
  if (!supplier) throw new BillingError('noSupplier');
  const quote = await quotePlan(input.organizationId, input.planCode, input.interval);
  return prisma.$transaction(async (tx) => {
    // FOR NO KEY UPDATE: сериализира поръчките на фирмата, без да спира проверката на външния ключ при
    // активиране (subscription.create → FOR KEY SHARE на фирмата) — иначе deadlock с activatePayment.
    await tx.$queryRaw`
      SELECT "id" FROM "Organization" WHERE "id" = ${input.organizationId} FOR NO KEY UPDATE`;
    // Поръчка на план — само проверена фирма (SPEC 101; Разбивача, Н3): нашата фактура не отива към
    // непроверена. Вече платена поръчка се активира (activatePayment не минава оттук).
    if (verificationEnforced()) {
      const buyer = await tx.organization.findUniqueOrThrow({
        where: { id: input.organizationId },
        select: { verificationStatus: true },
      });
      if (!canIssue(buyer.verificationStatus)) throw new BillingError('unverified');
    }
    // Заменената поръчка е CANCELLED, не FAILED: ако все пак се плати (картата е вече в Revolut,
    // преводът — в банката), activatePayment я активира — парите не се губят.
    await tx.payment.updateMany({
      where: { organizationId: input.organizationId, status: 'PENDING', planCode: { not: null } },
      data: { status: 'CANCELLED' },
    });
    const reference = newReference();
    const payment = await tx.payment.create({
      data: {
        organizationId: input.organizationId,
        provider: input.method === 'card' ? 'REVOLUT' : 'MANUAL',
        amountCents: quote.totalCents,
        netCents: quote.netCents,
        creditCents: quote.creditCents,
        creditSubscriptionId: quote.creditSubscriptionId,
        vatCents: quote.vatCents,
        vatRate: String(VAT_RATE_PERCENT),
        currency: 'EUR',
        planCode: quote.planCode,
        interval: quote.interval,
        reference,
        createdById: input.actorId,
      },
    });
    await audit(tx, {
      actorId: input.actorId,
      organizationId: input.organizationId,
      action: 'billing.order.created',
      targetType: 'Payment',
      targetId: payment.id,
      details: {
        planCode: quote.planCode,
        interval: quote.interval,
        method: input.method,
        totalCents: quote.totalCents,
      },
    });
    return { paymentId: payment.id, reference, quote };
  });
}

/**
 * Активиране на платена поръчка: плащането COMPLETED, нов абонаментен период (продължава текущия, ако
 * е същият план; друг план — от датата на плащането, с прихванатото от стария), фактура от Карбон Стелт с BT-7 = датата на плащането и платената сума (BT-113) — в
 * ЕДНА транзакция; повторно извикване (втори webhook, двойно натискане) не прави нищо.
 */
export async function activatePayment(input: {
  paymentId: string;
  paidAt: Date;
  confirmedById?: string | null;
  expectedAmountCents?: number;
  now?: Date;
}): Promise<{ activated: boolean; invoiceId: string | null }> {
  const supplierOrgId = await setting('billing.supplierOrgId');
  if (!supplierOrgId) throw new BillingError('noSupplier');
  const settings = await issueSettings();
  return prisma.$transaction(async (tx) => {
    // Първо фирмата, после плащането (редът на createOrder): две нейни поръчки, платени едновременно, минават
    // една след друга, вместо втората да падне на „един активен абонамент“.
    const target = await tx.payment.findUnique({
      where: { id: input.paymentId },
      select: { organizationId: true },
    });
    if (!target) throw new BillingError('notFound');
    await tx.$queryRaw`
      SELECT "id" FROM "Organization" WHERE "id" = ${target.organizationId} FOR NO KEY UPDATE`;
    await tx.$queryRaw`SELECT "id" FROM "Payment" WHERE "id" = ${input.paymentId} FOR UPDATE`;
    const payment = await tx.payment.findUniqueOrThrow({ where: { id: input.paymentId } });
    if (payment.status !== 'PENDING' && payment.status !== 'CANCELLED') {
      return { activated: false, invoiceId: null };
    }
    if (!payment.planCode || !payment.interval) throw new BillingError('notPending');
    if (
      input.expectedAmountCents !== undefined &&
      input.expectedAmountCents !== payment.amountCents
    ) {
      throw new BillingError('amountMismatch');
    }
    const interval = payment.interval as Interval;
    const [customer, plan] = await Promise.all([
      tx.organization.findUniqueOrThrow({ where: { id: payment.organizationId } }),
      tx.plan.findUniqueOrThrow({ where: { code: payment.planCode } }),
    ]);
    const current = await tx.subscription.findFirst({
      where: { organizationId: customer.id, status: 'ACTIVE' },
      orderBy: { currentPeriodEnd: 'desc' },
    });
    // Платен ли е действащият абонамент (безплатният — дори 100-годишният на кантората — не е).
    const currentPaid =
      current !== null &&
      (await tx.payment.count({ where: { subscriptionId: current.id, status: 'COMPLETED' } })) > 0;
    // Действащ ДРУГ платен план: заменена поръчка, или последната, но без приспадане от него (одит 2, №4) —
    // платеното време не се пипа. Мастърът решава (връщане или ръчно); card.ts я отбелязва за преглед.
    if (
      current &&
      currentPaid &&
      current.currentPeriodEnd > input.paidAt &&
      (current.planCode !== plan.code || current.interval !== interval) &&
      (payment.status === 'CANCELLED' || payment.creditSubscriptionId !== current.id) &&
      // Под цент остатък (минути преди края) — няма какво да се загуби.
      (await subscriptionCredit(tx, current, input.paidAt)) > 0
    ) {
      throw new BillingError(
        payment.status === 'PENDING' && payment.creditCents > 0 ? 'creditStale' : 'needsReview',
      );
    }
    // Прихванатото е от абонамент, който вече не е действащият (друга поръчка го смени или периодът
    // изтече преди плащането) — второ прихващане на същото време не се дава; мастърът решава.
    if (payment.creditCents > 0) {
      if (
        !current ||
        current.id !== payment.creditSubscriptionId ||
        current.currentPeriodEnd <= input.paidAt
      ) {
        throw new BillingError('creditStale');
      }
      // Кредитът е към датата на поръчката; към плащането (с гратис) не може да е по-голям — иначе
      // ползваното, докато клиентът чака да преведе, би се приспаднало (ревюто на Кодаджията).
      const allowed = await subscriptionCredit(
        tx,
        current,
        new Date(input.paidAt.getTime() - CREDIT_GRACE_MS),
      );
      if (payment.creditCents > allowed) throw new BillingError('creditStale');
    }
    const { start, end } = await nextPeriod(tx, {
      organizationId: customer.id,
      planCode: plan.code,
      interval,
      paidAt: input.paidAt,
      now: input.now ?? new Date(),
    });
    await tx.subscription.updateMany({
      where: { organizationId: customer.id, status: 'ACTIVE' },
      data: { status: 'CANCELLED' },
    });
    const subscription = await tx.subscription.create({
      data: {
        organizationId: customer.id,
        planCode: plan.code,
        interval,
        status: 'ACTIVE',
        currentPeriodStart: start,
        currentPeriodEnd: end,
        provider: payment.provider,
        providerRef: payment.providerOrderId,
      },
    });

    const invoiceId = await issuePlanInvoice(tx, {
      supplierOrgId,
      payment,
      customer,
      planName: plan.nameBg,
      interval,
      start,
      end,
      paidAt: input.paidAt,
      settings,
    });
    await tx.payment.update({
      where: { id: payment.id },
      data: {
        status: 'COMPLETED',
        paidAt: input.paidAt,
        subscriptionId: subscription.id,
        invoiceDocumentId: invoiceId,
        confirmedById: input.confirmedById ?? null,
      },
    });
    await audit(tx, {
      actorId: input.confirmedById ?? null,
      organizationId: customer.id,
      action: 'billing.payment.completed',
      targetType: 'Payment',
      targetId: payment.id,
      details: {
        provider: payment.provider,
        amountCents: payment.amountCents,
        planCode: plan.code,
        invoiceId,
      },
    });
    return { activated: true, invoiceId };
  });
}
