import type { Prisma } from '@prisma/client';
import express, { Router } from 'express';
import { z } from 'zod';
import { romeYear } from '../../domain/commessa.js';
import { isUniqueViolation } from '../../db-errors.js';
import { audit } from '../../services/audit.js';
import { commessaInclude, commessaStopRows, reserveNumbers } from '../../services/commesse.js';
import { renderPod } from '../../services/pod.js';
import { HttpError, badRequest, notFound, parse, uuidParam } from '../errors.js';
import { nowOf, type AppDeps } from '../deps.js';
import {
  apiAccessLog,
  apiKeyAuth,
  apiKeyOf,
  failedAuthLimiter,
  perKeyLimiter,
  requireScope,
} from '../public-api/auth.js';
import { openApiDocument } from '../public-api/openapi.js';
import { OrderBody } from '../public-api/order-body.js';
import {
  apiOrderView,
  apiTripSelect,
  apiTripView,
  decodeCursor,
  encodeCursor,
} from '../public-api/views.js';
import { assertCommessaCustomers, checkCommessa } from './commessa-body.js';
import { commesseChanged } from './commesse.js';

/**
 * Публичното API на `/api/public/v1` (SPEC инв. 104): сървър към сървър, Bearer ключ на фирмата, без бисквитки
 * и без CORS. Фирмата идва само от ключа. Ключ за един клиент вижда само каквото вижда порталът му (инв. 73):
 * курсовете, в които е възложител, и спирките, на които е клиент; поръчва само за себе си.
 */

/** Курсовете, които порталът на клиента `c` показва. */
const tripsOf = (c: string | null): Prisma.TripWhereInput =>
  c
    ? { OR: [{ customerId: c }, { stops: { some: { customerId: c, kind: { not: 'RETURN' } } } }] }
    : {};

/** Спирките, чийто POD клиентът `c` вижда: своите и всички в курс, който е поръчал. */
const stopsOf = (c: string | null): Prisma.StopWhereInput =>
  c ? { OR: [{ customerId: c }, { trip: { customerId: c } }] } : {};

const customerScope = () => new HttpError(403, 'CUSTOMER_SCOPE');

const DAY = 86_400_000;
const MAX_DAYS = 31;

const TripsQuery = z.strictObject({
  from: z.iso.date(),
  to: z.iso.date(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
  cursor: z.string().max(200).optional(),
});

export function publicApiRoutes(deps: AppDeps): Router {
  const r = Router();
  r.use(apiAccessLog(deps));
  r.get('/openapi.json', (_req, res) => {
    res.json(openApiDocument);
  });
  r.use(failedAuthLimiter());
  r.use(apiKeyAuth(deps));
  r.use(perKeyLimiter());
  r.use(express.json({ limit: '256kb' }));

  r.get('/trips', requireScope('trips:read'), async (req, res) => {
    const q = TripsQuery.safeParse(req.query);
    if (!q.success) throw badRequest('BAD_QUERY');
    const from = new Date(`${q.data.from}T00:00:00Z`);
    const to = new Date(`${q.data.to}T00:00:00Z`);
    const days = (to.getTime() - from.getTime()) / DAY + 1;
    if (days < 1 || days > MAX_DAYS) throw badRequest('BAD_RANGE');
    const after = q.data.cursor === undefined ? null : decodeCursor(q.data.cursor);
    if (q.data.cursor !== undefined && !after) throw badRequest('BAD_CURSOR');
    const key = apiKeyOf(res);
    const rows = await deps.db.trip.findMany({
      where: {
        companyId: key.companyId,
        date: { gte: from, lte: to },
        AND: [
          tripsOf(key.customerId),
          after
            ? { OR: [{ date: { gt: after.date } }, { date: after.date, id: { gt: after.id } }] }
            : {},
        ],
      },
      select: apiTripSelect,
      orderBy: [{ date: 'asc' }, { id: 'asc' }],
      take: q.data.limit + 1,
    });
    const page = rows.slice(0, q.data.limit);
    const last = page.at(-1);
    res.json({
      trips: page.map((t) => apiTripView(t, key.customerId, nowOf(deps))),
      nextCursor: rows.length > q.data.limit && last ? encodeCursor(last.date, last.id) : null,
    });
  });

  r.get('/trips/:id', requireScope('trips:read'), async (req, res) => {
    const key = apiKeyOf(res);
    const t = await deps.db.trip.findFirst({
      where: { id: uuidParam(req), companyId: key.companyId, ...tripsOf(key.customerId) },
      select: apiTripSelect,
    });
    if (!t) throw notFound();
    res.json({ trip: apiTripView(t, key.customerId, nowOf(deps)) });
  });

  r.get('/stops/:id/pod.pdf', requireScope('pod:read'), async (req, res) => {
    const key = apiKeyOf(res);
    const id = uuidParam(req);
    // Само приключена доставка: POD на взимане или на чакаща спирка няма какво да докаже.
    const done = await deps.db.stop.count({
      where: {
        id,
        companyId: key.companyId,
        kind: 'DELIVERY',
        status: 'DONE',
        ...stopsOf(key.customerId),
      },
    });
    if (!done) throw notFound();
    const pdf = await renderPod(deps.db, deps.config, key.companyId, id);
    if (!pdf) throw notFound();
    await audit(deps.db, {
      companyId: key.companyId,
      action: 'pod.download',
      entity: 'Stop',
      entityId: id,
      meta: { apiKeyId: key.id },
    });
    res.type('application/pdf').send(pdf);
  });

  r.get('/customers', requireScope('orders:write'), async (_req, res) => {
    const key = apiKeyOf(res);
    const customers = await deps.db.customer.findMany({
      where: { companyId: key.companyId, ...(key.customerId ? { id: key.customerId } : {}) },
      select: { id: true, name: true, vatNumber: true },
      orderBy: { name: 'asc' },
      take: 5000,
    });
    res.json({ customers });
  });

  r.post('/orders', requireScope('orders:write'), async (req, res) => {
    const key = apiKeyOf(res);
    const companyId = key.companyId;
    const body = parse(OrderBody, req.body);
    checkCommessa(body);
    const c = key.customerId;
    // Ключ за един клиент: само за него, спирки без друг клиент и без цена — цената определя превозвачът.
    if (
      c &&
      (body.customerId !== c ||
        body.stops.some((s) => s.customerId && s.customerId !== c) ||
        (body.priceCents ?? null) !== null)
    ) {
      throw customerScope();
    }
    // Спирка без клиент получава клиента на ключа: така той я вижда и в курс на друг възложител (инв. 73).
    const stops = c ? body.stops.map((s) => ({ ...s, customerId: s.customerId ?? c })) : body.stops;
    const replay = async (): Promise<boolean> => {
      if (!body.externalId) return false;
      // externalId е уникален за клиента: системите на двама клиенти номерират поотделно.
      const found = await deps.db.commessa.findFirst({
        where: { companyId, customerId: body.customerId, externalId: body.externalId },
        include: commessaInclude,
      });
      if (!found) return false;
      res.setHeader('Idempotent-Replayed', 'true');
      res.json({ order: apiOrderView(found, c) });
      return true;
    };
    if (await replay()) return;
    const year = romeYear(nowOf(deps));
    const made = await deps.db
      .$transaction(async (tx) => {
        await assertCommessaCustomers(tx, companyId, body);
        const number = await reserveNumbers(tx, companyId, year, 1);
        const { stops: _stops, ...fields } = body;
        const row = await tx.commessa.create({
          data: {
            ...fields,
            companyId,
            number,
            year,
            createdById: null,
            stops: { create: commessaStopRows(companyId, stops) },
          },
          include: commessaInclude,
        });
        await audit(tx, {
          companyId,
          action: 'commessa.create',
          entity: 'Commessa',
          entityId: row.id,
          meta: { stops: stops.length, apiKeyId: key.id },
        });
        return row;
      })
      .catch((e: unknown) => {
        // Два едновременни повтора: уникалното (фирма, клиент, externalId) пуска само първия.
        if (body.externalId && isUniqueViolation(e)) return null;
        throw e;
      });
    if (!made) {
      if (await replay()) return;
      throw notFound();
    }
    commesseChanged(deps, companyId);
    res.status(201).json({ order: apiOrderView(made, c) });
  });

  r.get('/orders/:id', requireScope('orders:write'), async (req, res) => {
    const key = apiKeyOf(res);
    const order = await deps.db.commessa.findFirst({
      where: {
        id: uuidParam(req),
        companyId: key.companyId,
        ...(key.customerId ? { customerId: key.customerId } : {}),
      },
      include: commessaInclude,
    });
    if (!order) throw notFound();
    res.json({ order: apiOrderView(order, key.customerId) });
  });

  return r;
}
