import { Router } from 'express';
import { z } from 'zod';
import { messageSelect } from '../../services/chat.js';
import { parse } from '../errors.js';
import { deviceOf, deviceSession } from '../guards.js';
import { nowOf, type AppDeps } from '../deps.js';

/** Чатът на телефона (SPEC инв. 53): само собствените съобщения; изпращането е CHAT_SEND в /sync. */

const AfterQuery = z.object({ after: z.iso.datetime({ offset: true }).optional() });

export function driverChatRoutes(deps: AppDeps): Router {
  const r = Router();
  const auth = deviceSession(deps);

  r.get('/chat', auth, async (req, res) => {
    const dev = deviceOf(res);
    const q = parse(AfterQuery, req.query);
    const messages = await deps.db.message.findMany({
      where: {
        companyId: dev.companyId,
        driverId: dev.driverId,
        ...(q.after ? { createdAt: { gt: new Date(q.after) } } : {}),
      },
      orderBy: { createdAt: 'asc' },
      take: 500,
      select: messageSelect,
    });
    await deps.db.message.updateMany({
      where: {
        companyId: dev.companyId,
        driverId: dev.driverId,
        fromDriver: false,
        readByDriverAt: null,
      },
      data: { readByDriverAt: nowOf(deps) },
    });
    res.json({ messages });
  });

  return r;
}
