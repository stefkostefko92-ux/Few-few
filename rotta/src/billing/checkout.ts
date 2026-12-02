import type { PrismaClient } from '@prisma/client';
import { z } from 'zod';
import type { AppConfig } from '../config.js';
import { conflict, HttpError, notFound } from '../http/errors.js';
import { clientFor, loadPaymentSettings } from './config.js';
import { normalizeVat, quote, SELLER_VAT, vatRoute, type Quote } from './quote.js';
import { CHECKOUT_ORIGINS, createOrder, findOrderByReference, RevolutError } from './revolut.js';
import { checkVies } from './vies.js';

/**
 * Офертата и поръчката (SPEC инв. 66): сумата е само от сървъра; ДДС по номера и VIES; планът да побира
 * активните шофьори; поръчката в Revolut с reference = нашето плащане и `checkout_url` само от Revolut.
 */

export const BuyBody = z.strictObject({
  planId: z.uuid(),
  vatNumber: z.string().trim().min(4).max(20).transform(normalizeVat),
  billingName: z.string().trim().min(2).max(200),
  billingAddress: z.string().trim().min(5).max(300),
});
export type BuyBody = z.infer<typeof BuyBody>;

interface Deps {
  db: PrismaClient;
  config: AppConfig;
}

export interface PricedQuote extends Quote {
  viesName: string | null;
  viesAddress: string | null;
  viesRequestId: string | null;
  viesCheckedAt: Date | null;
  plan: { id: string; maxDrivers: number | null; months: number };
}

export async function priceFor(deps: Deps, companyId: string, body: BuyBody): Promise<PricedQuote> {
  const settings = await loadPaymentSettings(deps.db, deps.config);
  if (!settings.active || !settings.key) throw conflict('BILLING_OFF');
  const plan = await deps.db.subscriptionPlan.findFirst({
    where: { id: body.planId, active: true },
  });
  if (!plan) throw notFound();
  if (plan.maxDrivers !== null) {
    const drivers = await deps.db.driver.count({ where: { companyId, active: true } });
    if (drivers > plan.maxDrivers) throw conflict('PLAN_TOO_SMALL');
  }
  const route = vatRoute(body.vatNumber);
  if (route === 'UNSUPPORTED') throw conflict('VAT_NOT_SUPPORTED');
  const base = { plan: { id: plan.id, maxDrivers: plan.maxDrivers, months: plan.months } };
  if (route === 'BG_VAT') {
    return {
      ...quote(plan.priceCents, 'BG_VAT'),
      viesName: null,
      viesAddress: null,
      viesRequestId: null,
      viesCheckedAt: null,
      ...base,
    };
  }
  const v = await checkVies(deps.config.viesUrl, body.vatNumber, SELLER_VAT);
  if (v.kind === 'unavailable') throw new HttpError(503, 'VIES_UNAVAILABLE');
  if (v.kind === 'invalid') throw conflict('VAT_NOT_SUPPORTED');
  return {
    ...quote(plan.priceCents, 'REVERSE_CHARGE'),
    viesName: v.name,
    viesAddress: v.address,
    viesRequestId: v.requestId,
    viesCheckedAt: v.at,
    ...base,
  };
}

const allowedCheckout = (url: string | undefined): url is string => {
  if (!url) return false;
  try {
    return CHECKOUT_ORIGINS.includes(new URL(url).origin);
  } catch {
    return false;
  }
};

export async function checkout(
  deps: Deps,
  input: { companyId: string; userId: string; body: BuyBody },
): Promise<{ paymentId: string; checkoutUrl: string }> {
  const q = await priceFor(deps, input.companyId, input.body);
  const settings = await loadPaymentSettings(deps.db, deps.config);
  const client = clientFor(deps.config, settings);
  if (!client) throw conflict('BILLING_OFF');
  const company = await deps.db.company.findUniqueOrThrow({
    where: { id: input.companyId },
    select: { name: true },
  });
  const payment = await deps.db.payment.create({
    data: {
      companyId: input.companyId,
      companyName: company.name,
      planId: q.plan.id,
      maxDrivers: q.plan.maxDrivers,
      months: q.plan.months,
      netCents: q.netCents,
      vatCents: q.vatCents,
      totalCents: q.totalCents,
      vatRegime: q.regime,
      vatNumber: input.body.vatNumber,
      billingName: input.body.billingName,
      billingAddress: input.body.billingAddress,
      viesName: q.viesName,
      viesAddress: q.viesAddress,
      viesRequestId: q.viesRequestId,
      viesCheckedAt: q.viesCheckedAt,
      environment: settings.environment,
      createdById: input.userId,
    },
  });
  const drivers =
    q.plan.maxDrivers === null ? 'autisti illimitati' : `fino a ${q.plan.maxDrivers} autisti`;
  const order = await createOrder(client, {
    amount: q.totalCents,
    description: `Rotta — ${drivers}, ${q.plan.months} ${q.plan.months === 1 ? 'mese' : 'mesi'}`,
    reference: payment.id,
    redirectUrl: `${deps.config.publicUrl}/abbonamento?pagamento=${payment.id}`,
  }).catch(async (e: unknown) => {
    // Поръчката няма Idempotency-Key: при таймаут може да съществува — първо се търси по reference.
    if (e instanceof RevolutError && (e.status === 'network' || e.status === 'response')) {
      const found = await findOrderByReference(client, payment.id).catch(() => null);
      if (found) return found;
    }
    return null;
  });
  if (!order || !allowedCheckout(order.checkout_url) || order.amount !== q.totalCents) {
    await deps.db.payment.update({
      where: { id: payment.id },
      data: { status: 'FAILED', revolutOrderId: order?.id ?? null },
    });
    throw new HttpError(502, 'REVOLUT_UNAVAILABLE');
  }
  await deps.db.payment.update({ where: { id: payment.id }, data: { revolutOrderId: order.id } });
  return { paymentId: payment.id, checkoutUrl: order.checkout_url! };
}
