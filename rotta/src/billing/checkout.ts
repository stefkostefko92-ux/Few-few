import type { PrismaClient } from '@prisma/client';
import { z } from 'zod';
import type { AppConfig } from '../config.js';
import { subscriptionOf } from '../domain/subscription.js';
import { conflict, HttpError, notFound } from '../http/errors.js';
import { audit } from '../services/audit.js';
import { clientFor, loadPaymentSettings, type PaymentSettings } from './config.js';
import { eikValid, normalizeVat, quote, SELLER_VAT, vatRoute, type Quote } from './quote.js';
import { CHECKOUT_ORIGINS, createOrder, findOrderByReference, RevolutError } from './revolut.js';
import { checkVies } from './vies.js';

/**
 * Офертата и поръчката (SPEC инв. 66): сумата е само от сървъра; ДДС номерът — валиден във VIES (и българският);
 * планът да побира активните шофьори; условията — приети в текущата им версия; поръчката в Revolut с
 * reference = нашето плащане и `checkout_url` само от Revolut.
 */

export const BuyBody = z.strictObject({
  planId: z.uuid(),
  vatNumber: z.string().trim().min(4).max(20).transform(normalizeVat),
  billingName: z.string().trim().min(2).max(200),
  billingAddress: z.string().trim().min(5).max(300),
  /** Версията на условията, които собственикът е видял и приел (SPEC инв. 66). */
  termsVersion: z.string().trim().min(1).max(40).optional(),
});
export type BuyBody = z.infer<typeof BuyBody>;

interface Deps {
  db: PrismaClient;
  config: AppConfig;
  now?: () => Date;
}

export interface PricedQuote extends Quote {
  /** Какво влиза във фактурата: ДДС номерът, валиден във VIES, или ЕИК на българска фирма без регистрация. */
  vatNumber: string;
  viesName: string | null;
  viesAddress: string | null;
  viesRequestId: string | null;
  viesCheckedAt: Date | null;
  plan: { id: string; maxDrivers: number | null; months: number };
}

/** Условията: в Production без тях не се продава; ако ги има — само в версията, която човекът е видял. */
function requireTerms(s: PaymentSettings, body: BuyBody): void {
  if (!s.terms) {
    if (s.environment === 'PRODUCTION') throw conflict('TERMS_MISSING');
    return;
  }
  if (body.termsVersion !== s.terms.version) throw conflict('TERMS_CHANGED');
}

export async function priceFor(deps: Deps, companyId: string, body: BuyBody): Promise<PricedQuote> {
  const settings = await loadPaymentSettings(deps.db, deps.config);
  if (!settings.active || !settings.key) throw conflict('BILLING_OFF');
  const company = await deps.db.company.findUniqueOrThrow({
    where: { id: companyId },
    select: { trialUntil: true, paidUntil: true },
  });
  // Фирма без срок (CLI, демо, вътрешна) не плаща — плащането ѝ би сложило срок.
  if (subscriptionOf(company, deps.now?.() ?? new Date()).kind === 'unlimited') {
    throw conflict('NO_SUBSCRIPTION_NEEDED');
  }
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
  const regime = route === 'BG' ? 'BG_VAT' : 'REVERSE_CHARGE';
  const plain = { plan: { id: plan.id, maxDrivers: plan.maxDrivers, months: plan.months } };
  // Български номер или само ЕИК: ДДС формата (BG + 9–10 цифри) се пита във VIES; 13-цифреният ЕИК (клон) — не.
  const digits = route === 'BG' ? body.vatNumber.replace(/^BG/, '') : null;
  const asked = digits === null ? body.vatNumber : digits.length <= 10 ? `BG${digits}` : null;
  const v = asked
    ? await checkVies(deps.config.viesUrl, asked, SELLER_VAT)
    : ({ kind: 'invalid' } as const);
  if (v.kind === 'unavailable') throw new HttpError(503, 'VIES_UNAVAILABLE');
  if (v.kind === 'invalid') {
    // Българска фирма без ДДС регистрация: 20 % и ЕИК във фактурата (чл. 114, ал. 1, т. 8 ЗДДС).
    if (digits !== null && eikValid(digits)) {
      return {
        ...quote(plan.priceCents, 'BG_VAT'),
        vatNumber: digits,
        viesName: null,
        viesAddress: null,
        viesRequestId: null,
        viesCheckedAt: null,
        ...plain,
      };
    }
    throw conflict('VAT_NOT_SUPPORTED');
  }
  return {
    ...quote(plan.priceCents, regime),
    vatNumber: asked!,
    viesName: v.name,
    viesAddress: v.address,
    viesRequestId: v.requestId,
    viesCheckedAt: v.at,
    ...plain,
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

/** Поръчката няма Idempotency-Key: при таймаут или 5xx може да съществува — първо се търси по reference. */
const maybeCreated = (e: unknown): boolean =>
  e instanceof RevolutError &&
  (e.status === 'network' ||
    e.status === 'response' ||
    (typeof e.status === 'number' && e.status >= 500));

export async function checkout(
  deps: Deps,
  input: { companyId: string; userId: string; body: BuyBody },
): Promise<{ paymentId: string; checkoutUrl: string }> {
  const settings = await loadPaymentSettings(deps.db, deps.config);
  requireTerms(settings, input.body);
  const q = await priceFor(deps, input.companyId, input.body);
  const client = clientFor(deps.config, settings);
  if (!client) throw conflict('BILLING_OFF');
  const company = await deps.db.company.findUniqueOrThrow({
    where: { id: input.companyId },
    select: { name: true },
  });
  const payment = await deps.db.$transaction(async (tx) => {
    const p = await tx.payment.create({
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
        vatNumber: q.vatNumber,
        billingName: input.body.billingName,
        billingAddress: input.body.billingAddress,
        viesName: q.viesName,
        viesAddress: q.viesAddress,
        viesRequestId: q.viesRequestId,
        viesCheckedAt: q.viesCheckedAt,
        environment: settings.environment,
        createdById: input.userId,
        termsVersion: settings.terms?.version ?? null,
      },
    });
    if (settings.terms) {
      await audit(tx, {
        companyId: input.companyId,
        action: 'billing.terms.accepted',
        entity: 'Payment',
        entityId: p.id,
        actorUserId: input.userId,
        meta: {
          version: settings.terms.version,
          conditionsUrl: settings.terms.conditionsUrl,
          dpaUrl: settings.terms.dpaUrl,
        },
      });
    }
    return p;
  });
  const drivers =
    q.plan.maxDrivers === null ? 'autisti illimitati' : `fino a ${q.plan.maxDrivers} autisti`;
  const order = await createOrder(client, {
    amount: q.totalCents,
    description: `Rotta — ${drivers}, ${q.plan.months} ${q.plan.months === 1 ? 'mese' : 'mesi'}`,
    reference: payment.id,
    redirectUrl: `${deps.config.publicUrl}/abbonamento?pagamento=${payment.id}`,
  }).catch(async (e: unknown) => {
    if (maybeCreated(e)) {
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
