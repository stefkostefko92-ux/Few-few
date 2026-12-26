import express, { Router, type Request, type Response } from 'express';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import {
  AiError,
  type OrderExtraction,
  type OrderInput,
  type OrderModel,
} from '../../ai/vertex.js';
import { orderModelOf } from '../../ai/order-model.js';
import { clampText, draftFromModel } from '../../domain/ai-order.js';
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
  // Заявките към модела, които още текат, по фирма: таванът брои и тях (одитът се пише чак след отговора).
  const inflight = new Map<string, number>();
  let inflightAll = 0;
  const take = (companyId: string) => {
    inflight.set(companyId, (inflight.get(companyId) ?? 0) + 1);
    inflightAll++;
  };
  const release = (companyId: string) => {
    const n = (inflight.get(companyId) ?? 1) - 1;
    if (n > 0) inflight.set(companyId, n);
    else inflight.delete(companyId);
    inflightAll = Math.max(0, inflightAll - 1);
  };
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
      const now = nowOf(deps);
      // Таванът за разхода: опитите от днес по Рим (и неуспешните) плюс заявките в ход в този процес —
      // на фирмата (429) и на всички фирми заедно (503: платформата, не фирмата).
      const since = { action: ACTION, at: { gte: romeInstant(romeDate(now), 0) } };
      const used = await deps.db.auditLog.count({ where: { companyId, ...since } });
      if (used + (inflight.get(companyId) ?? 0) >= deps.config.aiOrdersDailyLimit) {
        throw new HttpError(429, 'AI_DAILY_LIMIT');
      }
      const all = await deps.db.auditLog.count({ where: since });
      if (all + inflightAll >= deps.config.aiPlatformDailyLimit) {
        throw new HttpError(503, 'AI_PLATFORM_LIMIT');
      }
      take(companyId);
      try {
        await extractDraft(deps, res, model, input);
      } finally {
        release(companyId);
      }
    },
  );

  return r;
}

/**
 * Извличането и черновата. Клиентът, който затвори заявката (или nginx при изтекло време), прекъсва модела:
 * `CLIENT_CLOSED` в одита. Всеки опит след извикването на модела влиза в одита — и при грешка след него.
 */
async function extractDraft(deps: AppDeps, res: Response, model: OrderModel, input: OrderInput) {
  const companyId = companyOf(res);
  const record = (meta: Record<string, string | number | string[]>) =>
    audit(deps.db, {
      companyId,
      action: ACTION,
      entity: 'Commessa',
      actorUserId: officeOf(res).userId,
      meta: { input: input.kind, bytes: bytesOf(input), ...meta },
    });
  const none = { stops: 0, warnings: [], inputTokens: 0, outputTokens: 0 };
  const ac = new AbortController();
  const onClose = () => {
    if (!res.writableFinished) ac.abort();
  };
  res.on('close', onClose);
  let out: OrderExtraction;
  try {
    out = await model.extract(input, ac.signal);
  } catch (e) {
    const code = ac.signal.aborted
      ? 'CLIENT_CLOSED'
      : e instanceof AiError
        ? e.code
        : 'AI_UNAVAILABLE';
    await record({ outcome: code, ...none });
    deps.logger.warn({ code, error: e instanceof Error ? e.name : 'unknown' }, 'ai draft failed');
    if (ac.signal.aborted) return;
    throw new HttpError(e instanceof AiError ? e.status : 502, code);
  } finally {
    res.off('close', onClose);
  }

  let answer: ReturnType<typeof draftFromModel>;
  try {
    const candidates = await customerCandidates(
      deps,
      companyId,
      out.order.customerName,
      out.order.customerVat,
    );
    answer = draftFromModel(out.order, candidates);
  } catch (e) {
    await record({
      outcome: 'ERROR',
      ...none,
      inputTokens: out.usage.input,
      outputTokens: out.usage.output,
    });
    throw e;
  }
  const { draft, warnings, notes } = answer;
  await record({
    outcome: 'ok',
    stops: draft.stops.length,
    warnings: [...new Set(warnings.map((w) => w.code))],
    inputTokens: out.usage.input,
    outputTokens: out.usage.output,
  });
  res.json({ draft, warnings, notes, model: model.id });
}

/** Само кандидатите от регистъра на фирмата: по ДДС номер (цифрите) или по името; решава `matchCustomer`. */
async function customerCandidates(
  deps: AppDeps,
  companyId: string,
  name: string | null,
  vat: string | null,
) {
  // Текстът от модела минава през същото чистене като черновата: NUL и невидимите знаци не стигат до базата.
  const cleanName = clampText(name, 200);
  const doc = identityOf('customers', { name: cleanName, vatNumber: clampText(vat, 40) });
  const or = [
    ...(doc.vat && doc.vat.length >= 8
      ? [{ vatNumber: { contains: doc.vat } }, { taxCode: { contains: doc.vat } }]
      : []),
    ...(cleanName
      ? [{ name: { equals: cleanName.replace(/\s+/g, ' '), mode: 'insensitive' as const } }]
      : []),
  ];
  if (!or.length) return [];
  return deps.db.customer.findMany({
    where: { companyId, OR: or },
    select: { id: true, name: true, vatNumber: true, taxCode: true },
    take: 50,
  });
}
