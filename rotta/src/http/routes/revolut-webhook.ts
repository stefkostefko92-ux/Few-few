import express, { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { loadPaymentSettings } from '../../billing/config.js';
import { reconcile, recordDispute } from '../../billing/reconcile.js';
import { DISPUTE_EVENTS, ORDER_EVENTS } from '../../billing/revolut.js';
import { signatureValid } from '../../billing/signature.js';
import type { AppDeps } from '../deps.js';

/**
 * Известията на Revolut (SPEC инв. 66) — без сесия, до 64 KB. Подписът се проверява върху суровото тяло; после
 * известието е само сигнал: кое е вярно казва прочетената поръчка. Вътрешна грешка → 409 (Revolut праща пак
 * само при 4xx или timeout); 204 — обработено.
 */

const Body = z
  .object({
    event: z.string().min(1).max(60),
    order_id: z.string().min(1).max(100).optional(),
    dispute_id: z.string().min(1).max(100).optional(),
  })
  .passthrough();

const ORDER = new Set<string>(ORDER_EVENTS);
const DISPUTE = new Set<string>(DISPUTE_EVENTS);
const TERMINAL = new Set(['COMPLETED', 'FAILED', 'CANCELLED', 'EXPIRED', 'TO_REVIEW', 'REFUNDED']);

export function revolutWebhookRoutes(deps: AppDeps): Router {
  const r = Router();
  const limiter = rateLimit({
    windowMs: 60_000,
    limit: 300,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    message: { error: 'RATE_LIMITED' },
  });

  r.post(
    '/revolut/webhook',
    limiter,
    express.raw({ type: () => true, limit: '64kb' }),
    async (req, res) => {
      const raw: unknown = req.body;
      if (!Buffer.isBuffer(raw)) {
        res.status(400).json({ error: 'BAD_REQUEST' });
        return;
      }
      const settings = await loadPaymentSettings(deps.db, deps.config).catch(() => null);
      if (!settings) {
        res.status(409).json({ error: 'RETRY' });
        return;
      }
      const ok = signatureValid(
        raw,
        req.get('revolut-request-timestamp'),
        req.get('revolut-signature'),
        settings.webhookSecret,
      );
      if (!ok) {
        res.status(401).json({ error: 'SIGNATURE' });
        return;
      }
      let parsed: z.infer<typeof Body>;
      try {
        parsed = Body.parse(JSON.parse(raw.toString('utf8')) as unknown);
      } catch {
        res.status(400).json({ error: 'BAD_REQUEST' });
        return;
      }
      const billing = { db: deps.db, config: deps.config, logger: deps.logger };
      try {
        if (DISPUTE.has(parsed.event) && parsed.dispute_id) {
          await recordDispute(billing, parsed.dispute_id);
        } else if (ORDER.has(parsed.event) && parsed.order_id) {
          const orderId = parsed.order_id;
          const seen = await deps.db.paymentEvent.findUnique({
            where: { event_orderId: { event: parsed.event, orderId } },
            select: { id: true },
          });
          if (!seen) {
            const payment = await deps.db.payment.findUnique({
              where: { revolutOrderId: orderId },
              select: { id: true },
            });
            // Чужда поръчка (друг продукт на същия акаунт) — не е за нас.
            const status = payment ? await reconcile(billing, payment.id) : null;
            // Записва се само краен изход: известие за още неплатена поръчка не бива да спре следващото.
            if (status && TERMINAL.has(status)) {
              await deps.db.paymentEvent.createMany({
                data: [{ event: parsed.event, orderId }],
                skipDuplicates: true,
              });
            }
          }
        }
      } catch (e) {
        deps.logger.warn(
          { kind: e instanceof Error ? e.name : typeof e, event: parsed.event },
          'revolut: известието не е обработено — ще дойде пак',
        );
        res.status(409).json({ error: 'RETRY' });
        return;
      }
      res.status(204).end();
    },
  );

  return r;
}
