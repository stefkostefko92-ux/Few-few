import { Router } from 'express';
import { z } from 'zod';
import { chatList, messageSelect, MessageText, postFromOffice } from '../../services/chat.js';
import { notFound, parse, uuidParam } from '../errors.js';
import { companyOf, officeOf, requireRole } from '../guards.js';
import { signalDrivers } from '../../services/driver-events.js';
import { driverEventsOf, eventsOf, nowOf, type AppDeps } from '../deps.js';

/** Чатът в офиса (SPEC инв. 52): чете VIEWER и нагоре, пише DISPATCHER и нагоре; поддръжката само чете. */

const SendBody = z.strictObject({ body: MessageText });
const PageQuery = z.object({ before: z.iso.datetime({ offset: true }).optional() });
const PAGE = 200;

export function chatRoutes(deps: AppDeps): Router {
  const r = Router();

  r.get('/chats', requireRole('VIEWER'), async (_req, res) => {
    res.json({ chats: await chatList(deps.db, companyOf(res)) });
  });

  r.get('/chats/:driverId', requireRole('VIEWER'), async (req, res) => {
    const companyId = companyOf(res);
    const driverId = uuidParam(req, 'driverId');
    const q = parse(PageQuery, req.query);
    const driver = await deps.db.driver.findFirst({
      where: { id: driverId, companyId },
      select: { id: true },
    });
    if (!driver) throw notFound();
    const newestFirst = await deps.db.message.findMany({
      where: {
        companyId,
        driverId,
        ...(q.before ? { createdAt: { lt: new Date(q.before) } } : {}),
      },
      orderBy: { createdAt: 'desc' },
      take: PAGE,
      select: messageSelect,
    });
    // Прочитането е действие — поддръжката (само четене) не отбелязва нищо.
    if (!officeOf(res).support) {
      await deps.db.message.updateMany({
        where: { companyId, driverId, fromDriver: true, readByOfficeAt: null },
        data: { readByOfficeAt: nowOf(deps) },
      });
    }
    res.json({ messages: newestFirst.reverse() });
  });

  r.post('/chats/:driverId', requireRole('DISPATCHER'), async (req, res) => {
    const companyId = companyOf(res);
    const driverId = uuidParam(req, 'driverId');
    const body = parse(SendBody, req.body);
    const now = nowOf(deps);
    const drivers = new Set<string>();
    const message = await deps.db.$transaction(async (tx) => {
      const driver = await tx.driver.findFirst({
        where: { id: driverId, companyId, active: true },
      });
      if (!driver) throw notFound();
      return postFromOffice(
        tx,
        { companyId, driverId, userId: officeOf(res).userId, body: body.body },
        now,
        drivers,
      );
    });
    eventsOf(deps).emit(companyId, { type: 'chat', driverId });
    signalDrivers(driverEventsOf(deps), companyId, drivers);
    res.status(201).json({ message });
  });

  return r;
}
