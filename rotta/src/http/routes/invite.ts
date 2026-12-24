import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { sha256Hex } from '../../auth/crypto.js';
import { hashPassword, passwordSchema } from '../../auth/password.js';
import { loadPaymentSettings } from '../../billing/config.js';
import { audit } from '../../services/audit.js';
import { conflict, HttpError, notFound, parse } from '../errors.js';
import { nowOf, type AppDeps } from '../deps.js';

/**
 * Поканата за собственика (SPEC инв. 65) — без сесия: името на фирмата и имейлът, после новата парола.
 * Еднократна; изтекла или използвана → 410. После обичаен вход (OWNER задава TOTP при първия).
 */

const Token = z.string().regex(/^[A-Za-z0-9_-]{20,100}$/);
/** `termsVersion` — условията и договорът по чл. 28 GDPR, приети преди първия вход (ако са въведени). */
const Body = z.strictObject({
  password: passwordSchema,
  termsVersion: z.string().trim().min(1).max(40).optional(),
});

export function inviteRoutes(deps: AppDeps): Router {
  const r = Router();
  const limiter = rateLimit({
    windowMs: 15 * 60_000,
    limit: deps.config.authRateLimit,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    message: { error: 'RATE_LIMITED' },
  });

  async function load(raw: unknown) {
    const token = Token.safeParse(raw);
    if (!token.success) throw notFound();
    const invite = await deps.db.ownerInvite.findUnique({
      where: { tokenHash: sha256Hex(token.data) },
      include: {
        company: { select: { name: true } },
      },
    });
    if (!invite) throw notFound();
    if (invite.usedAt) throw new HttpError(410, 'INVITE_USED');
    if (invite.expiresAt <= nowOf(deps)) throw new HttpError(410, 'INVITE_EXPIRED');
    return invite;
  }

  r.get('/invite/:token', limiter, async (req, res) => {
    const invite = await load(req.params.token);
    const user = await deps.db.user.findUniqueOrThrow({
      where: { id: invite.userId },
      select: { email: true },
    });
    const { terms } = await loadPaymentSettings(deps.db, deps.config);
    res.json({ company: invite.company.name, email: user.email, terms });
  });

  r.post('/invite/:token', limiter, async (req, res) => {
    const invite = await load(req.params.token);
    const { password, termsVersion } = parse(Body, req.body);
    const { terms } = await loadPaymentSettings(deps.db, deps.config);
    if (terms && termsVersion !== terms.version) throw conflict('TERMS_CHANGED');
    const passwordHash = await hashPassword(password);
    const now = nowOf(deps);
    await deps.db.$transaction(async (tx) => {
      // Условно: две едновременни заявки с един токен — само едната минава.
      const used = await tx.ownerInvite.updateMany({
        where: { id: invite.id, usedAt: null },
        data: { usedAt: now },
      });
      if (used.count !== 1) throw new HttpError(410, 'INVITE_USED');
      await tx.user.update({
        where: { id: invite.userId },
        data: {
          passwordHash,
          mustChangePassword: false,
          failedLogins: 0,
          lockedUntil: null,
          sessionVersion: { increment: 1 },
        },
      });
      await audit(tx, {
        companyId: invite.companyId,
        action: 'owner.invite.accept',
        entity: 'User',
        entityId: invite.userId,
        actorUserId: invite.userId,
        ...(terms
          ? {
              meta: {
                termsVersion: terms.version,
                conditionsUrl: terms.conditionsUrl,
                dpaUrl: terms.dpaUrl,
              },
            }
          : {}),
      });
    });
    res.json({ ok: true });
  });

  return r;
}
