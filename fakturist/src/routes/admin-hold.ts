import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { tooMany } from '../http/too-many.js';
import { prisma } from '../db.js';
import { HttpError } from '../auth/guards.js';
import { consumeTotpCode } from '../auth/step-up.js';
import { isId } from '../ids.js';
import { HOUR } from '../time.js';
import { isHoldNote, LegalHoldError, setLegalHold } from '../legal/hold.js';

/**
 * „Задържане“ в картата на фирмата (src/legal/hold.ts): мастърът го включва при започнало производство и го
 * маха, когато приключи — с 2FA кода и основание. Работи и за изтрита фирма (надгробието).
 */
const limiter = rateLimit({
  windowMs: HOUR,
  limit: 60,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  handler: tooMany,
  keyGenerator: (req) => req.principal?.user.id ?? 'anonymous',
});

const text = (body: unknown, key: string, max = 600): string => {
  const value = (body as Record<string, unknown> | undefined)?.[key];
  return typeof value === 'string' ? value.slice(0, max) : '';
};

export function adminHoldRouter(): Router {
  const router = Router();
  router.post('/admin/firmi/:id/zadarzhane/:action', limiter, async (req, res) => {
    const id = String(req.params['id']);
    const action = String(req.params['action']);
    if (!isId(id) || (action !== 'vkl' && action !== 'izkl')) throw new HttpError(404);
    const back = `/admin/r/organizations/${id}`;
    const actorId = req.principal!.user.id;
    // Първо основанието: къса бележка да не изразходва еднократния код.
    const note = text(req.body, 'note');
    if (!isHoldNote(note)) return res.redirect(303, `${back}?greshka=hold.note`);
    const codeOk = await prisma.$transaction((tx) =>
      consumeTotpCode(tx, actorId, text(req.body, 'code', 10)),
    );
    if (!codeOk) return res.redirect(303, `${back}?greshka=hold.code`);
    try {
      await setLegalHold({
        organizationId: id,
        actorId,
        on: action === 'vkl',
        note,
      });
    } catch (error) {
      if (!(error instanceof LegalHoldError)) throw error;
      if (error.code === 'notFound') throw new HttpError(404);
      return res.redirect(303, `${back}?greshka=hold.${error.code}`);
    }
    res.redirect(303, `${back}?zadarzhane=${action}`);
  });
  return router;
}
