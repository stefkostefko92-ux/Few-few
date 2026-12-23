import { Router, type Request, type Response } from 'express';
import { rateLimit } from 'express-rate-limit';
import { tooMany } from '../http/too-many.js';
import { z } from 'zod';
import { requireUser } from '../auth/guards.js';
import { PASSWORD_MAX_LENGTH } from '../auth/password.js';
import {
  AccountTokenError,
  findPasswordReset,
  userLocale,
  requestPasswordReset,
  resetPassword,
} from '../accounts/tokens.js';
import { requestEmailVerification, verifyEmail } from '../accounts/email-verification.js';
import { kickOutbox } from '../mail/outbox.js';
import { errorMessage, logger } from '../logger.js';
import { requestRateKey } from '../http/ip.js';
import { MINUTE } from '../time.js';
import { queryLocale, useLocale } from '../http/view.js';

/** Заявки за писма без вход: 5 за 15 минути от адрес (и успешните — всяка праща писмо). */
const mailLimiter = rateLimit({
  windowMs: 15 * MINUTE,
  limit: 5,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  handler: tooMany,
  keyGenerator: requestRateKey,
});

/** Нова парола по връзка: 10 опита за 15 минути от адрес. */
const resetLimiter = rateLimit({
  windowMs: 15 * MINUTE,
  limit: 10,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  handler: tooMany,
  skipSuccessfulRequests: true,
  keyGenerator: requestRateKey,
});

const ForgotForm = z.object({ email: z.string().trim().max(254) });
const ResetForm = z.object({ password: z.string().max(PASSWORD_MAX_LENGTH) });

function noStore(res: Response): void {
  // Токенът е в адреса: страницата не се кешира и не праща Referer към чужди сайтове.
  res.set('Cache-Control', 'no-store').set('Referrer-Policy', 'no-referrer');
}

function tokenParam(req: Request): string {
  const value = req.params['token'];
  return typeof value === 'string' ? value : '';
}

/**
 * „Забравена парола“ и потвърждението на имейла (src/accounts/tokens.ts). Страниците с токен в адреса
 * са `no-store` и `no-referrer`; токенът не стига до лога (safeLogPath).
 */
export function accountRouter(): Router {
  const router = Router();

  router.get('/zabravena-parola', (_req, res) => {
    res.render('auth/forgot', { sent: null, email: '' });
  });

  router.post('/zabravena-parola', mailLimiter, (req, res) => {
    const parsed = ForgotForm.safeParse(req.body);
    const email = parsed.success ? parsed.data.email : '';
    // Отговорът е един и същ и идва веднага — работата е след него, затова и времето не издава дали
    // има профил с този имейл.
    res.render('auth/forgot', { sent: email, email: '' });
    if (email) {
      requestPasswordReset(email)
        .then((outcome) => {
          if (outcome === 'queued') kickOutbox();
        })
        .catch((error: unknown) =>
          logger.error({ err: errorMessage(error) }, 'връзката за нова парола не тръгна'),
        );
    }
  });

  // Страницата по връзката от писмото е на езика на профила (и писмото е на него); `?lang=` го сменя.
  router.get('/nova-parola/:token', async (req, res) => {
    noStore(res);
    const open = await findPasswordReset(tokenParam(req));
    if (!open) return res.status(404).render('auth/link-invalid', { kind: 'reset' });
    useLocale(res, queryLocale(req) ?? open.locale, false);
    res.render('auth/reset', { email: open.email, error: null });
  });

  router.post('/nova-parola/:token', resetLimiter, async (req, res) => {
    noStore(res);
    const token = tokenParam(req);
    const parsed = ResetForm.safeParse(req.body);
    const before = await findPasswordReset(token);
    const locale = queryLocale(req) ?? before?.locale ?? 'bg';
    useLocale(res, locale, false);
    try {
      await resetPassword({ token, password: parsed.success ? parsed.data.password : '' });
      res.redirect(303, `/vhod?ok=reset${locale === 'en' ? '&lang=en' : ''}`);
    } catch (error) {
      if (!(error instanceof AccountTokenError)) throw error;
      if (error.code === 'invalid') {
        return res.status(404).render('auth/link-invalid', { kind: 'reset' });
      }
      const open = await findPasswordReset(token);
      if (!open) return res.status(404).render('auth/link-invalid', { kind: 'reset' });
      res.status(400).render('auth/reset', { email: open.email, error: error.code });
    }
  });

  router.get('/potvardi-imeyl/:token', async (req, res) => {
    noStore(res);
    try {
      const { userId } = await verifyEmail(tokenParam(req));
      if (!req.principal) useLocale(res, queryLocale(req) ?? (await userLocale(userId)), false);
      res.render('auth/verified', { hideVerifyBar: true });
    } catch (error) {
      if (!(error instanceof AccountTokenError)) throw error;
      res.status(404).render('auth/link-invalid', { kind: 'verify' });
    }
  });

  router.post('/app/potvardi-imeyl', requireUser(), async (req, res) => {
    const outcome = await requestEmailVerification(req.principal!.user.id);
    if (outcome === 'queued') kickOutbox();
    res.redirect(303, `/app?verify=${outcome}`);
  });

  return router;
}
