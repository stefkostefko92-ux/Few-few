import { Router } from 'express';
import { z } from 'zod';
import { requireReauth } from '../../auth/reauth.js';
import { loadPaymentSettings, sealKey, sealWebhookSecret } from '../../billing/config.js';
import {
  deleteWebhook,
  listWebhooks,
  registerWebhook,
  RevolutError,
  type RevolutClient,
} from '../../billing/revolut.js';
import { audit } from '../../services/audit.js';
import { Reauth } from '../../settings/schema.js';
import { badRequest, conflict, HttpError, notFound, parse, uuidParam } from '../errors.js';
import { officeOf, requirePlatformAdmin } from '../guards.js';
import { builtInTerms } from './legal.js';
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
  priceCents: z.number().int().min(100).max(10_000_000),
});
const PlanPatch = z.strictObject({ active: z.boolean() });

const InvoiceBody = z.strictObject({
  invoiceNumber: z.string().trim().min(1).max(40),
  invoiceDate: z.iso.date(),
});
/** Условията и договорът по чл. 28 GDPR — публикувани адреси (https) и версия; приемат се с отметка. */
const TermsBody = z
  .strictObject({
    version: z
      .string()
      .trim()
      .regex(/^[A-Za-z0-9._-]{1,40}$/),
    conditionsUrl: z.url({ protocol: /^https$/ }).max(500),
    dpaUrl: z.url({ protocol: /^https$/ }).max(500),
  })
  .extend(Reauth.shape);
const RefundBody = z
  .strictObject({ reason: z.string().trim().min(3).max(200) })
  .extend(Reauth.shape);

/** Парите са дошли: платено, или за проверка след прочетена платена поръчка (не „непрочетено“). */
const moneyIn = (p: { status: string; reviewReason: string | null }) =>
  p.status === 'COMPLETED' || (p.status === 'TO_REVIEW' && p.reviewReason !== 'UNREAD');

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
      disputes: row?.webhookDisputes ?? false,
    };
  };

  r.get('/master/billing/config', async (_req, res) => {
    const s = await loadPaymentSettings(deps.db, deps.config);
    res.json({
      config: await view(),
      webhookUrl: webhookUrl(deps.config.publicUrl),
      terms: s.terms,
      // Нашите готови текстове (SPEC инв. 67) — един бутон в панела ги въвежда като условия.
      builtInTerms: builtInTerms(deps.config.publicUrl),
    });
  });

  r.put('/master/billing/terms', async (req, res) => {
    const { version, conditionsUrl, dpaUrl, password, totpCode } = parse(TermsBody, req.body);
    const o = officeOf(res);
    await requireReauth(deps.db, deps.config.totpKey, o.userId, password, totpCode, nowOf(deps));
    await deps.db.$transaction(async (tx) => {
      const data = {
        termsVersion: version,
        termsUrl: conditionsUrl,
        dpaUrl,
        updatedById: o.userId,
      };
      await tx.paymentConfig.upsert({
        where: { id: 'revolut' },
        create: { id: 'revolut', ...data },
        update: data,
      });
      await audit(tx, {
        companyId: null,
        action: 'master.billing.terms',
        entity: 'PaymentConfig',
        entityId: null,
        actorUserId: o.userId,
        meta: { version, conditionsUrl, dpaUrl },
      });
    });
    res.json({ terms: { version, conditionsUrl, dpaUrl } });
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
    const url = webhookUrl(deps.config.publicUrl);
    const clientOf = (env: typeof environment, key: string): RevolutClient => ({
      base: deps.config.revolutBase[env],
      key,
      timeoutMs: deps.config.revolutTimeoutMs,
    });
    let fresh: {
      client: RevolutClient;
      keyEnc: string;
      webhookId: string;
      webhookSecretEnc: string;
      webhookDisputes: boolean;
    } | null = null;
    if (secret) {
      const client = clientOf(environment, secret);
      try {
        // Списъкът проверява ключа. Нашият адрес в акаунта на новия ключ — старият webhook (същият акаунт) или
        // остатък от прекъснат опит: махат се, преди да дойде новият (Revolut пази до 10 на акаунт).
        for (const h of (await listWebhooks(client)).filter((w) => w.url === url)) {
          await deleteWebhook(client, h.id);
        }
        // Друг акаунт (друга среда или друг ключ): старият webhook се маха със стария ключ, ако още може.
        if (
          before.key &&
          before.webhookId &&
          (before.environment !== environment || before.key !== secret)
        ) {
          await deleteWebhook(clientOf(before.environment, before.key), before.webhookId).catch(
            () =>
              deps.logger.warn(
                { webhookId: before.webhookId },
                'revolut: старият webhook не е махнат — махни го в Revolut Business',
              ),
          );
        }
        const hook = await registerWebhook(client, url);
        fresh = {
          client,
          keyEnc: sealKey(deps.config, secret),
          webhookId: hook.id,
          webhookSecretEnc: sealWebhookSecret(deps.config, hook.secret),
          webhookDisputes: hook.disputes,
        };
      } catch (e) {
        if (e instanceof RevolutError && (e.status === 401 || e.status === 403)) {
          throw badRequest('REVOLUT_KEY');
        }
        if (e instanceof RevolutError) throw new HttpError(502, 'REVOLUT_UNAVAILABLE');
        throw e;
      }
    }
    const stored = fresh
      ? {
          keyEnc: fresh.keyEnc,
          webhookId: fresh.webhookId,
          webhookSecretEnc: fresh.webhookSecretEnc,
          webhookDisputes: fresh.webhookDisputes,
        }
      : {};
    try {
      await deps.db.$transaction(async (tx) => {
        await tx.paymentConfig.upsert({
          where: { id: 'revolut' },
          create: { id: 'revolut', environment, active, updatedById: o.userId, ...stored },
          update: { environment, active, updatedById: o.userId, ...stored },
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
    } catch (e) {
      // Записът не мина: новият webhook не бива да остане в Revolut с тайна, която никъде не е пазена.
      if (fresh) await deleteWebhook(fresh.client, fresh.webhookId).catch(() => undefined);
      throw e;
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
        // Срокът тече от получаването на парите — и за платено, което е за проверка.
        invoiceDue:
          moneyIn(p) && p.completedAt && !p.invoicedAt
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
        select: { status: true, reviewReason: true, companyId: true },
      });
      if (!p) throw notFound();
      if (!moneyIn(p) && p.status !== 'REFUNDED') throw conflict('NOT_PAID');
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
        // Парите са дошли: платено, или за проверка след прочетена платена поръчка (не „непрочетено“).
        where: {
          id,
          OR: [{ status: 'COMPLETED' }, { status: 'TO_REVIEW', reviewReason: { not: 'UNREAD' } }],
        },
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
