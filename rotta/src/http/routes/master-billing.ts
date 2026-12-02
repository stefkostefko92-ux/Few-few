import { Router } from 'express';
import { z } from 'zod';
import { requireReauth } from '../../auth/reauth.js';
import { loadPaymentSettings, sealKey, sealWebhookSecret } from '../../billing/config.js';
import {
  deleteWebhook,
  registerWebhook,
  RevolutError,
  verifyKey,
  type RevolutClient,
} from '../../billing/revolut.js';
import { audit } from '../../services/audit.js';
import { Reauth } from '../../settings/schema.js';
import { badRequest, conflict, HttpError, notFound, parse, uuidParam } from '../errors.js';
import { officeOf, requirePlatformAdmin } from '../guards.js';
import { nowOf, type AppDeps } from '../deps.js';

/**
 * Плащанията от мастър панела (SPEC инв. 66): настройката на Revolut (с повторен вход; ключът се проверява,
 * webhook-ът се регистрира сам), плановете, плащанията с „Da fatturare“ и споровете. Ключът и тайната на
 * webhook-а не излизат в отговор, лог или одит.
 */

const INVOICE_DAYS = 5;
const DAY = 86_400_000;

const ConfigBody = z
  .strictObject({
    environment: z.enum(['SANDBOX', 'PRODUCTION']),
    active: z.boolean(),
    secret: z.string().trim().min(10).max(500).optional(),
  })
  .extend(Reauth.shape);

const PlanBody = z.strictObject({
  maxDrivers: z.number().int().min(1).max(10_000).nullable(),
  months: z.number().int().min(1).max(36),
  priceCents: z.number().int().min(1).max(10_000_000),
});
const PlanPatch = z.strictObject({ active: z.boolean() });

const InvoiceBody = z.strictObject({
  invoiceNumber: z.string().trim().min(1).max(40),
  invoiceDate: z.iso.date(),
});
const RefundBody = z
  .strictObject({ reason: z.string().trim().min(3).max(200) })
  .extend(Reauth.shape);

const webhookUrl = (publicUrl: string) => `${publicUrl}/api/revolut/webhook`;

export function masterBillingRoutes(deps: AppDeps): Router {
  const r = Router();
  r.use('/master/billing', requirePlatformAdmin);

  const view = async () => {
    const row = await deps.db.paymentConfig.findUnique({ where: { id: 'revolut' } });
    return {
      environment: row?.environment ?? 'SANDBOX',
      active: row?.active ?? false,
      keySet: Boolean(row?.keyEnc),
      webhook: Boolean(row?.webhookId && row.webhookSecretEnc),
    };
  };

  r.get('/master/billing/config', async (_req, res) => {
    res.json({ config: await view(), webhookUrl: webhookUrl(deps.config.publicUrl) });
  });

  r.put('/master/billing/config', async (req, res) => {
    const { environment, active, secret, password, totpCode } = parse(ConfigBody, req.body);
    const o = officeOf(res);
    await requireReauth(deps.db, deps.config.totpKey, o.userId, password, totpCode, nowOf(deps));
    const before = await loadPaymentSettings(deps.db, deps.config);
    // Ключът е за една среда: смяна на средата иска нов ключ.
    if (!secret && (environment !== before.environment || (active && !before.key))) {
      throw badRequest('REVOLUT_KEY');
    }
    let fresh: { keyEnc: string; webhookId: string; webhookSecretEnc: string } | null = null;
    if (secret) {
      const client: RevolutClient = {
        base: deps.config.revolutBase[environment],
        key: secret,
        timeoutMs: deps.config.revolutTimeoutMs,
      };
      try {
        await verifyKey(client);
        const hook = await registerWebhook(client, webhookUrl(deps.config.publicUrl));
        fresh = {
          keyEnc: sealKey(deps.config, secret),
          webhookId: hook.id,
          webhookSecretEnc: sealWebhookSecret(deps.config, hook.secret),
        };
      } catch (e) {
        if (e instanceof RevolutError && (e.status === 401 || e.status === 403)) {
          throw badRequest('REVOLUT_KEY');
        }
        if (e instanceof RevolutError) throw new HttpError(502, 'REVOLUT_UNAVAILABLE');
        throw e;
      }
    }
    await deps.db.$transaction(async (tx) => {
      await tx.paymentConfig.upsert({
        where: { id: 'revolut' },
        create: { id: 'revolut', environment, active, updatedById: o.userId, ...(fresh ?? {}) },
        update: { environment, active, updatedById: o.userId, ...(fresh ?? {}) },
      });
      await audit(tx, {
        companyId: null,
        action: 'master.billing.config',
        entity: 'PaymentConfig',
        entityId: null,
        actorUserId: o.userId,
        meta: { environment, active, keyChanged: Boolean(fresh) },
      });
    });
    // Старият webhook — със стария ключ, след записа; неуспех не връща назад новата настройка.
    if (fresh && before.key && before.webhookId && before.webhookId !== fresh.webhookId) {
      const old: RevolutClient = {
        base: deps.config.revolutBase[before.environment],
        key: before.key,
        timeoutMs: deps.config.revolutTimeoutMs,
      };
      await deleteWebhook(old, before.webhookId).catch(() =>
        deps.logger.warn('revolut: старият webhook не е махнат — махни го в Revolut Business'),
      );
    }
    res.json({ config: await view() });
  });

  r.get('/master/billing/plans', async (_req, res) => {
    const plans = await deps.db.subscriptionPlan.findMany({
      orderBy: [{ active: 'desc' }, { months: 'asc' }, { priceCents: 'asc' }],
      select: {
        id: true,
        maxDrivers: true,
        months: true,
        priceCents: true,
        active: true,
        createdAt: true,
        _count: { select: { payments: true } },
      },
    });
    res.json({
      plans: plans.map(({ _count, ...p }) => ({ ...p, payments: _count.payments })),
    });
  });

  r.post('/master/billing/plans', async (req, res) => {
    const body = parse(PlanBody, req.body);
    const o = officeOf(res);
    const plan = await deps.db.$transaction(async (tx) => {
      const p = await tx.subscriptionPlan.create({ data: body });
      await audit(tx, {
        companyId: null,
        action: 'master.billing.plan',
        entity: 'SubscriptionPlan',
        entityId: p.id,
        actorUserId: o.userId,
        meta: { ...body, active: true },
      });
      return p;
    });
    res.status(201).json({ plan });
  });

  r.patch('/master/billing/plans/:id', async (req, res) => {
    const id = uuidParam(req);
    const { active } = parse(PlanPatch, req.body);
    const o = officeOf(res);
    const plan = await deps.db.$transaction(async (tx) => {
      const found = await tx.subscriptionPlan.findUnique({ where: { id }, select: { id: true } });
      if (!found) throw notFound();
      const p = await tx.subscriptionPlan.update({ where: { id }, data: { active } });
      await audit(tx, {
        companyId: null,
        action: 'master.billing.plan',
        entity: 'SubscriptionPlan',
        entityId: id,
        actorUserId: o.userId,
        meta: { active },
      });
      return p;
    });
    res.json({ plan });
  });

  r.get('/master/billing/payments', async (_req, res) => {
    const rows = await deps.db.payment.findMany({
      orderBy: { createdAt: 'desc' },
      take: 500,
      omit: { createdById: true },
    });
    res.json({
      payments: rows.map((p) => ({
        ...p,
        // Фактурата — до 5 дни от плащането (чл. 113, ал. 4 ЗДДС).
        invoiceDue:
          p.status === 'COMPLETED' && p.completedAt && !p.invoicedAt
            ? new Date(p.completedAt.getTime() + INVOICE_DAYS * DAY)
            : null,
      })),
    });
  });

  r.post('/master/billing/payments/:id/invoice', async (req, res) => {
    const id = uuidParam(req);
    const body = parse(InvoiceBody, req.body);
    const o = officeOf(res);
    const now = nowOf(deps);
    await deps.db.$transaction(async (tx) => {
      const p = await tx.payment.findUnique({
        where: { id },
        select: { status: true, companyId: true },
      });
      if (!p) throw notFound();
      if (p.status !== 'COMPLETED' && p.status !== 'REFUNDED') throw conflict('NOT_PAID');
      await tx.payment.update({
        where: { id },
        data: {
          invoiceNumber: body.invoiceNumber,
          invoiceDate: new Date(`${body.invoiceDate}T00:00:00Z`),
          invoicedAt: now,
        },
      });
      await audit(tx, {
        companyId: p.companyId,
        action: 'master.billing.invoice',
        entity: 'Payment',
        entityId: id,
        actorUserId: o.userId,
        meta: { invoiceNumber: body.invoiceNumber, invoiceDate: body.invoiceDate },
      });
    });
    res.json({ ok: true });
  });

  /** Връщането на парите е в Revolut; тук се отбелязва. Периодът се решава с удължаването (инв. 65). */
  r.post('/master/billing/payments/:id/refunded', async (req, res) => {
    const id = uuidParam(req);
    const { reason, password, totpCode } = parse(RefundBody, req.body);
    const o = officeOf(res);
    const now = nowOf(deps);
    await requireReauth(deps.db, deps.config.totpKey, o.userId, password, totpCode, now);
    await deps.db.$transaction(async (tx) => {
      const p = await tx.payment.findUnique({ where: { id }, select: { companyId: true } });
      if (!p) throw notFound();
      const done = await tx.payment.updateMany({
        where: { id, status: { in: ['COMPLETED', 'TO_REVIEW'] } },
        data: { status: 'REFUNDED', refundedAt: now },
      });
      if (done.count !== 1) throw conflict('NOT_PAID');
      await audit(tx, {
        companyId: p.companyId,
        action: 'master.billing.refunded',
        entity: 'Payment',
        entityId: id,
        actorUserId: o.userId,
        meta: { reason },
      });
    });
    res.json({ ok: true });
  });

  r.get('/master/billing/disputes', async (_req, res) => {
    const rows = await deps.db.dispute.findMany({
      orderBy: { createdAt: 'desc' },
      take: 200,
      include: {
        payment: {
          select: { id: true, companyName: true, totalCents: true, revolutOrderId: true },
        },
      },
    });
    res.json({ disputes: rows });
  });

  return r;
}
