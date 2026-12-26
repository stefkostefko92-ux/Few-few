import { Router, type Request, type Response } from 'express';
import { rateLimit } from 'express-rate-limit';
import { tooMany } from '../http/too-many.js';
import { prisma } from '../db.js';
import { HOUR } from '../time.js';
import { kickOutbox } from '../mail/outbox.js';
import {
  ANNOUNCEMENT_KINDS,
  AnnouncementError,
  AnnouncementSchema,
  earliestEffective,
  sendAnnouncement,
} from '../admin/announcements.js';

/** „Съобщения“ в панела (под requireMaster — src/routes/admin.ts): изпратените и формата; до 5 на час. */
const limiter = rateLimit({
  windowMs: HOUR,
  limit: 5,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  // Грешка във формата или в кода не е пратено обявление — брои се само успешното.
  skipFailedRequests: true,
  handler: tooMany,
  keyGenerator: (req) => req.principal?.user.id ?? 'anonymous',
});

const code = (value: unknown) =>
  typeof value === 'string' && /^[a-zA-Z]{2,20}$/.test(value) ? value : '';

const FORM_FIELDS = ['kind', 'subject', 'body', 'effectiveOn'] as const;

/** Страницата; при грешка — с въведеното (без кода и потвърждението, те се дават наново). */
async function renderAnnouncements(
  req: Request,
  res: Response,
  failed: { err: string; body: unknown } | null = null,
): Promise<void> {
  const entered = (failed?.body ?? {}) as Record<string, unknown>;
  const values = Object.fromEntries(
    FORM_FIELDS.map((name) => {
      const value = entered[name];
      return [name, typeof value === 'string' ? value : ''];
    }),
  );
  const [sent, audience] = await Promise.all([
    prisma.announcement.findMany({
      orderBy: { createdAt: 'desc' },
      take: 50,
      include: { createdBy: { select: { name: true } } },
    }),
    prisma.user.count({
      where: {
        disabledAt: null,
        memberships: {
          some: { role: { in: ['OWNER', 'ADMIN'] }, organization: { deletedAt: null } },
        },
      },
    }),
  ]);
  res.status(failed ? 400 : 200).render('admin/announcements', {
    sent,
    values,
    audience,
    kinds: ANNOUNCEMENT_KINDS,
    earliest: earliestEffective(),
    ok: code(req.query['ok']),
    err: failed?.err ?? '',
    count: Number(req.query['broi']) || 0,
  });
}

export function adminAnnouncementsRouter(): Router {
  const router = Router();

  router.get('/admin/saobshteniya', (req, res) => renderAnnouncements(req, res));

  router.post('/admin/saobshteniya', limiter, async (req, res) => {
    const parsed = AnnouncementSchema.safeParse(req.body);
    if (!parsed.success) return renderAnnouncements(req, res, { err: 'invalid', body: req.body });
    try {
      const result = await sendAnnouncement({ actorId: req.principal!.user.id, form: parsed.data });
      kickOutbox();
      res.redirect(303, `/admin/saobshteniya?ok=sent&broi=${result.recipients}`);
    } catch (error) {
      if (error instanceof AnnouncementError) {
        return renderAnnouncements(req, res, { err: error.code, body: req.body });
      }
      throw error;
    }
  });

  return router;
}
