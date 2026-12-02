import { Router, type Request, type Response } from 'express';
import rateLimit from 'express-rate-limit';
import { driverCap } from '../../billing/cap.js';
import { BuyBody, checkout, priceFor } from '../../billing/checkout.js';
import { loadPaymentSettings } from '../../billing/config.js';
import { billingMail } from '../../billing/notify.js';
import { RevolutError, settle } from '../../billing/reconcile.js';
import { subscriptionOf } from '../../domain/subscription.js';
import { notFound, parse, uuidParam } from '../errors.js';
import { companyOf, officeOf, requireExactly, requireRole } from '../guards.js';
import { nowOf, settingsOf, type AppDeps } from '../deps.js';

/**
 * Абонаментът на фирмата (SPEC инв. 66): ADMIN+ вижда плановете и плащанията; офертата и поръчката са само за
 * OWNER. Сумата е само от сървъра — тялото не носи суми (strictObject). VIES и Revolut са общи за всички фирми —
 * заявките към тях са с ограничение по фирма.
 */
const perCompany = (limit: number) =>
  rateLimit({
    windowMs: 60_000,
    limit,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    keyGenerator: (_req: Request, res: Response) => companyOf(res),
    message: { error: 'RATE_LIMITED' },
  });

export function billingRoutes(deps: AppDeps): Router {
  const r = Router();
  const admin = requireRole('ADMIN');
  const owner = requireExactly('OWNER');
  const billing = () => ({
    db: deps.db,
    config: deps.config,
    logger: deps.logger,
    now: () => nowOf(deps),
    notify: billingMail({
      db: deps.db,
      settings: settingsOf(deps),
      mailerFactory: deps.mailerFactory,
    }),
  });

  r.get('/billing', admin, async (_req, res) => {
    const companyId = companyOf(res);
    const now = nowOf(deps);
    const [company, plans, payments, settings, drivers, cap] = await Promise.all([
      deps.db.company.findUniqueOrThrow({
        where: { id: companyId },
        select: { trialUntil: true, paidUntil: true, vatNumber: true, name: true },
      }),
      deps.db.subscriptionPlan.findMany({
        where: { active: true },
        orderBy: [{ months: 'asc' }, { priceCents: 'asc' }],
        select: { id: true, maxDrivers: true, months: true, priceCents: true },
      }),
      deps.db.payment.findMany({
        where: { companyId },
        orderBy: { createdAt: 'desc' },
        take: 50,
        select: {
          id: true,
          status: true,
          createdAt: true,
          completedAt: true,
          months: true,
          maxDrivers: true,
          netCents: true,
          vatCents: true,
          totalCents: true,
          vatRegime: true,
          periodFrom: true,
          periodTo: true,
          invoiceNumber: true,
          invoiceDate: true,
          vatNumber: true,
          billingName: true,
          billingAddress: true,
        },
      }),
      loadPaymentSettings(deps.db, deps.config),
      deps.db.driver.count({ where: { companyId, active: true } }),
      driverCap(deps.db, companyId, now),
    ]);
    const last = payments.find((p) => p.status === 'COMPLETED') ?? payments[0];
    res.json({
      enabled: settings.active && Boolean(settings.key),
      subscription: subscriptionOf(company, now),
      maxDrivers: cap,
      drivers,
      terms: settings.terms,
      buyer: {
        vatNumber: last?.vatNumber ?? company.vatNumber ?? '',
        billingName: last?.billingName ?? company.name,
        billingAddress: last?.billingAddress ?? '',
      },
      plans,
      payments: payments.map(({ vatNumber: _v, billingName: _n, billingAddress: _a, ...p }) => p),
    });
  });

  r.post(
    '/billing/quote',
    owner,
    perCompany(deps.config.billingRateLimit.quote),
    async (req, res) => {
      const body = parse(BuyBody, req.body);
      const q = await priceFor(billing(), companyOf(res), body);
      res.json({
        quote: {
          netCents: q.netCents,
          vatCents: q.vatCents,
          totalCents: q.totalCents,
          regime: q.regime,
          viesName: q.viesName,
          vatNumber: q.vatNumber,
        },
      });
    },
  );

  r.post(
    '/billing/checkout',
    owner,
    perCompany(deps.config.billingRateLimit.checkout),
    async (req, res) => {
      const body = parse(BuyBody, req.body);
      const out = await checkout(billing(), {
        companyId: companyOf(res),
        userId: officeOf(res).userId,
        body,
      });
      deps.logger.info({ paymentId: out.paymentId }, 'revolut: нова поръчка');
      res.status(201).json(out);
    },
  );

  /** Връщането от Revolut: същата сверка, само за своята фирма; непрочетено → `checked: false`. */
  r.post(
    '/billing/payments/:id/check',
    admin,
    perCompany(deps.config.billingRateLimit.check),
    async (req, res) => {
      const id = uuidParam(req);
      const p = await deps.db.payment.findFirst({
        where: { id, companyId: companyOf(res) },
        select: { id: true, status: true },
      });
      if (!p) throw notFound();
      const s = await settle(billing(), p.id, nowOf(deps)).catch((e: unknown) => {
        if (e instanceof RevolutError) return null;
        throw e;
      });
      res.json({
        status: s?.status ?? p.status,
        checked: Boolean(s && (s.order !== null || s.status !== 'PENDING')),
      });
    },
  );

  return r;
}
