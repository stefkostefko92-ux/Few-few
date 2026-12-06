import express, { Router, type Request } from 'express';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { AiError, type OrderExtraction, type OrderInput } from '../../ai/vertex.js';
import { orderModelOf } from '../../ai/order-model.js';
import { draftFromModel } from '../../domain/ai-order.js';
import { romeDate } from '../../domain/deadlines.js';
import { romeInstant } from '../../domain/month.js';
import { identityOf } from '../../domain/registry-match.js';
import { audit } from '../../services/audit.js';
import { moduleOn } from '../../services/modules.js';
import { badRequest, HttpError, parse } from '../errors.js';
import { companyOf, officeOf, requireRole } from '../guards.js';
import { nowOf, type AppDeps } from '../deps.js';

/**
 * Commessa от документ (SPEC инв. 108): PDF или текстът на имейл → чернова от Claude във Vertex AI (ЕС).
 * Нищо не се записва освен одита (без съдържание); commessa се появява само след `POST /commesse` от човек.
 */

export const AI_PDF_MAX_BYTES = 10 * 1024 * 1024;
const TextBody = z.strictObject({ text: z.string().trim().min(1).max(20_000) });
const ACTION = 'commessa.ai_draft';

function inputOf(req: Request): OrderInput {
  if (req.is('application/pdf')) {
    if (!Buffer.isBuffer(req.body) || !req.body.length) throw badRequest('EMPTY_BODY');
    if (req.body.subarray(0, 5).toString('latin1') !== '%PDF-') throw badRequest('NOT_PDF');
    return { kind: 'pdf', data: req.body };
  }
  return { kind: 'text', text: parse(TextBody, req.body).text };
}

const bytesOf = (input: OrderInput): number =>
  input.kind === 'pdf' ? input.data.length : Buffer.byteLength(input.text, 'utf8');

export function commesseDraftRoutes(deps: AppDeps): Router {
  const r = Router();
  const perUser = rateLimit({
    windowMs: 10 * 60_000,
    limit: 10,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    keyGenerator: (_req, res) => officeOf(res).userId,
    message: { error: 'RATE_LIMITED' },
  });
  const pdf = express.raw({ type: 'application/pdf', limit: AI_PDF_MAX_BYTES });

  r.post(
    '/commesse/draft',
    requireRole('DISPATCHER'),
    moduleOn(deps, 'AI_ORDERS'),
    perUser,
    pdf,
    async (req, res) => {
      const input = inputOf(req);
      const model = await orderModelOf(deps);
      if (!model) throw new HttpError(503, 'AI_NOT_CONFIGURED');
      const companyId = companyOf(res);
      const userId = officeOf(res).userId;
      const now = nowOf(deps);
      // Мек таван за разхода: броят се и неуспешните опити от днес по Рим.
      const used = await deps.db.auditLog.count({
        where: { companyId, action: ACTION, at: { gte: romeInstant(romeDate(now), 0) } },
      });
      if (used >= deps.config.aiOrdersDailyLimit) throw new HttpError(429, 'AI_DAILY_LIMIT');

      const record = (meta: Record<string, string | number | string[]>) =>
        audit(deps.db, {
          companyId,
          action: ACTION,
          entity: 'Commessa',
          actorUserId: userId,
          meta: { input: input.kind, bytes: bytesOf(input), ...meta },
        });
      let out: OrderExtraction;
      try {
        out = await model.extract(input);
      } catch (e) {
        const failure = e instanceof AiError ? e : null;
        await record({
          outcome: failure?.code ?? 'AI_UNAVAILABLE',
          stops: 0,
          warnings: [],
          inputTokens: 0,
          outputTokens: 0,
        });
        deps.logger.warn(
          {
            code: failure?.code ?? 'AI_UNAVAILABLE',
            error: e instanceof Error ? e.name : 'unknown',
          },
          'ai draft failed',
        );
        throw new HttpError(failure?.status ?? 502, failure?.code ?? 'AI_UNAVAILABLE');
      }

      const candidates = await customerCandidates(
        deps,
        companyId,
        out.order.customerName,
        out.order.customerVat,
      );
      const { draft, warnings, notes } = draftFromModel(out.order, candidates);
      await record({
        outcome: 'ok',
        stops: draft.stops.length,
        warnings: [...new Set(warnings.map((w) => w.code))],
        inputTokens: out.usage.input,
        outputTokens: out.usage.output,
      });
      res.json({ draft, warnings, notes, model: model.id });
    },
  );

  return r;
}

/** Само кандидатите от регистъра на фирмата: по ДДС номер (цифрите) или по името; решава `matchCustomer`. */
async function customerCandidates(
  deps: AppDeps,
  companyId: string,
  name: string | null,
  vat: string | null,
) {
  const doc = identityOf('customers', { name, vatNumber: vat });
  const or = [
    ...(doc.vat && doc.vat.length >= 8
      ? [{ vatNumber: { contains: doc.vat } }, { taxCode: { contains: doc.vat } }]
      : []),
    ...(name?.trim()
      ? [{ name: { equals: name.trim().replace(/\s+/g, ' '), mode: 'insensitive' as const } }]
      : []),
  ];
  if (!or.length) return [];
  return deps.db.customer.findMany({
    where: { companyId, OR: or },
    select: { id: true, name: true, vatNumber: true, taxCode: true },
    take: 50,
  });
}
