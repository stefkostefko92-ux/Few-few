import { Router } from 'express';
import { z } from 'zod';
import { messageSelect } from '../../services/chat.js';
import { parse } from '../errors.js';
import { deviceOf, deviceSession } from '../guards.js';
import { nowOf, type AppDeps } from '../deps.js';

/** Чатът на телефона (SPEC инв. 53): само собствените съобщения; изпращането е CHAT_SEND в /sync. */

const AfterQuery = z.object({ after: z.iso.datetime({ offset: true }).optional() });
const PAGE = 500;
const OVERLAP_MS = 10_000;

export function driverChatRoutes(deps: AppDeps): Router {
  const r = Router();
  const auth = deviceSession(deps);

  r.get('/chat', auth, async (req, res) => {
    const dev = deviceOf(res);
    const q = parse(AfterQuery, req.query);
    const after = q.after ? new Date(q.after) : null;
    const now = nowOf(deps);
    // Новите след курсора и тези, които офисът е прочел след него — иначе „прочетено“ не стига до телефона.
    const messages = await deps.db.message.findMany({
      where: {
        companyId: dev.companyId,
        driverId: dev.driverId,
        ...(after ? { OR: [{ createdAt: { gt: after } }, { readByOfficeAt: { gt: after } }] } : {}),
      },
      orderBy: { createdAt: 'asc' },
      take: PAGE,
      select: messageSelect,
    });
    await deps.db.message.updateMany({
      where: {
        companyId: dev.companyId,
        driverId: dev.driverId,
        fromDriver: false,
        readByDriverAt: null,
      },
      data: { readByDriverAt: now },
    });
    // Курсорът е по часа на сървъра, 10 s назад: запис в транзакция, която още не се вижда, не се изпуска;
    // повторно доставеното телефонът разпознава по id. Пълна страница — продължава от последното.
    const cursor =
      messages.length === PAGE
        ? messages[PAGE - 1]!.createdAt
        : new Date(now.getTime() - OVERLAP_MS);
    res.json({ messages, cursor: cursor.toISOString() });
  });

  return r;
}
