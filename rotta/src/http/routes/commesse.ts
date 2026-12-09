import { Router } from 'express';
import { z } from 'zod';
import { COMMESSA_STATES, romeYear } from '../../domain/commessa.js';
import { centsSchema } from '../../domain/money.js';
import { audit, diff } from '../../services/audit.js';
import {
  commessaInclude,
  commessaView,
  commessaStopRows as stopRows,
  reserveNumbers,
} from '../../services/commesse.js';
import { badRequest, conflict, notFound, parse, uuidParam } from '../errors.js';
import { companyOf, officeOf, requireRole } from '../guards.js';
import { eventsOf, nowOf, type AppDeps, type Tx } from '../deps.js';
import { optText } from '../../domain/registry-schemas.js';
import { StopBody, assertCustomer, dateOnly } from './trip-schema.js';

/**
 * Commesse — поръчките на клиентите, въведени от офиса (SPEC инв. 84). Четене VIEWER+, запис DISPATCHER+;
 * в курса влизат през `trip-commesse.ts`, вносът е в `commesse-import.ts`. Състоянието се смята при всяко четене.
 */

const CommessaBody = z.strictObject({
  customerId: z.uuid(),
  reference: optText(64),
  loadDate: dateOnly,
  deliveryDate: dateOnly.nullable().optional(),
  priceCents: centsSchema.nullable().optional(),
  notes: optText(1000),
  stops: z.array(StopBody).min(1).max(50),
});
type CommessaInput = z.infer<typeof CommessaBody>;

const ListQuery = z.object({
  state: z.enum(COMMESSA_STATES).optional(),
  from: z.iso.date().optional(),
  to: z.iso.date().optional(),
  customerId: z.uuid().optional(),
  q: z.string().trim().max(100).optional(),
});

function checkBody(b: CommessaInput): void {
  if (!b.stops.some((s) => s.kind === 'DELIVERY')) throw badRequest('DELIVERY_REQUIRED');
  if (b.deliveryDate && b.deliveryDate.getTime() < b.loadDate.getTime()) throw badRequest('DATES');
}

async function assertCustomers(tx: Tx, companyId: string, b: CommessaInput): Promise<void> {
  // Клиентът на commessa-та е задължителен: assertCustomer хвърля 404 за чужд или несъществуващ.
  await assertCustomer(tx, companyId, b.customerId);
  for (const s of b.stops) await assertCustomer(tx, companyId, s.customerId);
}

/** След успешна транзакция: офисът опреснява списъците с commesse (само сигнал, без данни; инв. 85). */
export const commesseChanged = (deps: AppDeps, companyId: string): void =>
  eventsOf(deps).emit(companyId, { type: 'commesse' });

export function commesseRoutes(deps: AppDeps): Router {
  const r = Router();
  const changed = (companyId: string): void => commesseChanged(deps, companyId);

  r.get('/commesse', requireRole('VIEWER'), async (req, res) => {
    const q = ListQuery.safeParse(req.query);
    if (!q.success) throw badRequest('BAD_QUERY');
    const { state, from, to, customerId, q: text } = q.data;
    const num = text ? /^(\d{1,6})(?:\/(\d{4}))?$/.exec(text) : null;
    const rows = await deps.db.commessa.findMany({
      where: {
        companyId: companyOf(res),
        ...(customerId ? { customerId } : {}),
        ...(from || to
          ? {
              loadDate: {
                ...(from ? { gte: new Date(`${from}T00:00:00Z`) } : {}),
                ...(to ? { lte: new Date(`${to}T00:00:00Z`) } : {}),
              },
            }
          : {}),
        // Състоянието се смята, но статусът и курсът стесняват заявката предварително.
        ...(state === 'ANNULLATA' ? { status: 'CANCELLED' as const } : {}),
        ...(state === 'DA_PIANIFICARE' ? { status: 'OPEN' as const, tripId: null } : {}),
        ...(state && state !== 'ANNULLATA' && state !== 'DA_PIANIFICARE'
          ? { status: 'OPEN' as const, tripId: { not: null } }
          : {}),
        ...(text
          ? {
              OR: [
                { reference: { contains: text, mode: 'insensitive' as const } },
                { notes: { contains: text, mode: 'insensitive' as const } },
                { customer: { name: { contains: text, mode: 'insensitive' as const } } },
                ...(num
                  ? [{ number: Number(num[1]), ...(num[2] ? { year: Number(num[2]) } : {}) }]
                  : []),
              ],
            }
          : {}),
      },
      include: commessaInclude,
      orderBy: [{ loadDate: 'desc' }, { year: 'desc' }, { number: 'desc' }],
      take: 500,
    });
    const commesse = rows.map(commessaView).filter((c) => !state || c.state === state);
    res.json({ commesse });
  });

  r.get('/commesse/:id', requireRole('VIEWER'), async (req, res) => {
    const c = await deps.db.commessa.findFirst({
      where: { id: uuidParam(req), companyId: companyOf(res) },
      include: commessaInclude,
    });
    if (!c) throw notFound();
    res.json({ commessa: commessaView(c) });
  });

  r.post('/commesse', requireRole('DISPATCHER'), async (req, res) => {
    const companyId = companyOf(res);
    const body = parse(CommessaBody, req.body);
    checkBody(body);
    const year = romeYear(nowOf(deps));
    const c = await deps.db.$transaction(async (tx) => {
      await assertCustomers(tx, companyId, body);
      const number = await reserveNumbers(tx, companyId, year, 1);
      const { stops, ...fields } = body;
      const made = await tx.commessa.create({
        data: {
          ...fields,
          companyId,
          number,
          year,
          createdById: officeOf(res).userId,
          stops: { create: stopRows(companyId, stops) },
        },
        include: commessaInclude,
      });
      await audit(tx, {
        companyId,
        action: 'commessa.create',
        entity: 'Commessa',
        entityId: made.id,
        actorUserId: officeOf(res).userId,
        meta: { stops: stops.length },
      });
      return made;
    });
    changed(companyId);
    res.status(201).json({ commessa: commessaView(c) });
  });

  r.put('/commesse/:id', requireRole('DISPATCHER'), async (req, res) => {
    const companyId = companyOf(res);
    const id = uuidParam(req);
    const body = parse(CommessaBody, req.body);
    checkBody(body);
    const c = await deps.db.$transaction(async (tx) => {
      const before = await tx.commessa.findFirst({ where: { id, companyId } });
      if (!before) throw notFound();
      if (before.status === 'CANCELLED') throw conflict('COMMESSA_CANCELLED');
      await assertCustomers(tx, companyId, body);
      const { stops, ...fields } = body;
      // Условно: commessa, която междувременно е влязла в курс, не се пипа (сменя се в курса).
      const changed = await tx.commessa.updateMany({
        where: { id, companyId, tripId: null, status: 'OPEN' },
        data: { ...fields, version: { increment: 1 } },
      });
      if (changed.count !== 1) throw conflict('COMMESSA_IN_TRIP');
      await tx.commessaStop.deleteMany({ where: { commessaId: id } });
      await tx.commessaStop.createMany({
        data: stopRows(companyId, stops).map((s) => ({ ...s, commessaId: id })),
      });
      await audit(tx, {
        companyId,
        action: 'commessa.update',
        entity: 'Commessa',
        entityId: id,
        actorUserId: officeOf(res).userId,
        meta: { ...(diff(before, fields) ?? {}), stops: stops.length },
      });
      return tx.commessa.findUniqueOrThrow({ where: { id }, include: commessaInclude });
    });
    changed(companyId);
    res.json({ commessa: commessaView(c) });
  });

  r.post('/commesse/:id/cancel', requireRole('DISPATCHER'), async (req, res) => {
    const companyId = companyOf(res);
    const id = uuidParam(req);
    const c = await deps.db.$transaction(async (tx) => {
      const done = await tx.commessa.updateMany({
        where: { id, companyId, tripId: null },
        data: { status: 'CANCELLED', version: { increment: 1 } },
      });
      if (done.count !== 1) {
        if (!(await tx.commessa.findFirst({ where: { id, companyId } }))) throw notFound();
        throw conflict('COMMESSA_IN_TRIP');
      }
      await audit(tx, {
        companyId,
        action: 'commessa.cancel',
        entity: 'Commessa',
        entityId: id,
        actorUserId: officeOf(res).userId,
      });
      return tx.commessa.findUniqueOrThrow({ where: { id }, include: commessaInclude });
    });
    changed(companyId);
    res.json({ commessa: commessaView(c) });
  });

  r.delete('/commesse/:id', requireRole('DISPATCHER'), async (req, res) => {
    const companyId = companyOf(res);
    const id = uuidParam(req);
    await deps.db.$transaction(async (tx) => {
      // Само commessa, която никога не е била в курс: нито курс сега, нито копие на спирка някъде.
      const gone = await tx.commessa.deleteMany({
        where: { id, companyId, tripId: null, tripStops: { none: {} } },
      });
      if (gone.count !== 1) {
        if (!(await tx.commessa.findFirst({ where: { id, companyId } }))) throw notFound();
        throw conflict('COMMESSA_LINKED');
      }
      await audit(tx, {
        companyId,
        action: 'commessa.delete',
        entity: 'Commessa',
        entityId: id,
        actorUserId: officeOf(res).userId,
      });
    });
    changed(companyId);
    res.status(204).end();
  });

  return r;
}
