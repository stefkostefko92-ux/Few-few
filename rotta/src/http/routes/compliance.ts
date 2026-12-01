import { Router } from 'express';
import { z } from 'zod';
import { decryptSecret } from '../../auth/crypto.js';
import { verifyPassword } from '../../auth/password.js';
import { verifyTotp } from '../../auth/totp.js';
import { isValidLiveViewRoles, ROLES } from '../../domain/roles.js';
import { audit } from '../../services/audit.js';
import { closeSessions } from '../../services/devices.js';
import { loadProfile, profileView } from '../../services/tracking.js';
import { HttpError, badRequest, parse } from '../errors.js';
import { companyOf, officeOf, requireExactly, requireRole } from '../guards.js';
import { nowOf, type AppDeps } from '../deps.js';

/**
 * GPS профилът на фирмата (SPEC инв. 12–18). Сменя го само OWNER с повторна парола и TOTP; границите са и
 * CHECK в базата. Изключен профил затваря всички отворени сесии.
 */
const ProfileBody = z.strictObject({
  active: z.boolean(),
  legalBasis: z.enum(['UNION_AGREEMENT', 'INL_AUTHORIZATION']).optional(),
  legalReference: z.string().trim().min(1).max(120).optional(),
  legalDate: z.iso.date().optional(),
  legalDocumentId: z.uuid().optional(),
  samplingSeconds: z.number().int().min(60).max(900),
  retentionDays: z.number().int().min(1).max(90),
  maxSessionHours: z.number().int().min(1).max(24),
  liveViewRoles: z
    .array(z.enum(ROLES))
    .max(4)
    .refine(isValidLiveViewRoles, 'само OWNER, ADMIN, MANAGER, DISPATCHER'),
  password: z.string().max(256).optional(),
  totpCode: z.string().max(10).optional(),
});

const reauthFailed = (): HttpError => new HttpError(401, 'REAUTH_FAILED');

export function complianceRoutes(deps: AppDeps): Router {
  const r = Router();

  r.get('/compliance-profile', requireRole('MANAGER'), async (_req, res) => {
    res.json({ profile: await loadProfile(deps.db, companyOf(res)) });
  });

  r.put('/compliance-profile', requireExactly('OWNER'), async (req, res) => {
    const companyId = companyOf(res);
    const o = officeOf(res);
    const body = parse(ProfileBody, req.body);

    // Правилата на съдържанието — преди повторния вход, за да не се хаби TOTP код.
    if (body.active) {
      if (!body.legalBasis || !body.legalReference || !body.legalDate) {
        throw badRequest('LEGAL_BASIS_REQUIRED');
      }
      if (!body.legalDocumentId) throw badRequest('LEGAL_DOCUMENT_REQUIRED');
      const doc = await deps.db.attachment.findFirst({
        where: { id: body.legalDocumentId, companyId, kind: 'LEGAL_BASIS' },
      });
      if (!doc) throw badRequest('LEGAL_DOCUMENT_REQUIRED');
    }

    const user = await deps.db.user.findUniqueOrThrow({ where: { id: o.userId } });
    if (!body.password || !body.totpCode || !user.totpSecretEnc || !user.totpConfirmedAt) {
      throw reauthFailed();
    }
    if (!(await verifyPassword(user.passwordHash, body.password))) throw reauthFailed();
    const now = nowOf(deps);
    const step = verifyTotp(
      decryptSecret(user.totpSecretEnc, deps.config.totpKey),
      body.totpCode,
      Math.floor(now.getTime() / 1000),
      user.totpLastStep,
    );
    if (step === null) throw reauthFailed();

    const data = {
      active: body.active,
      legalBasis: body.legalBasis ?? null,
      legalReference: body.legalReference ?? null,
      legalDate: body.legalDate ? new Date(`${body.legalDate}T00:00:00Z`) : null,
      legalDocumentId: body.legalDocumentId ?? null,
      samplingSeconds: body.samplingSeconds,
      retentionDays: body.retentionDays,
      maxSessionHours: body.maxSessionHours,
      liveViewRoles: body.liveViewRoles,
      updatedById: o.userId,
    };
    const saved = await deps.db.$transaction(async (tx) => {
      const taken = await tx.user.updateMany({
        where: { id: user.id, OR: [{ totpLastStep: null }, { totpLastStep: { lt: step } }] },
        data: { totpLastStep: step },
      });
      if (taken.count !== 1) throw reauthFailed();
      const before = await tx.complianceProfile.findUnique({ where: { companyId } });
      const p = await tx.complianceProfile.upsert({
        where: { companyId },
        create: { companyId, ...data },
        update: data,
      });
      const closed = body.active
        ? 0
        : await closeSessions(tx, { companyId }, now, 'PROFILE_DISABLED');
      const { liveViewRoles: lb, ...beforeRest } = profileView(before);
      const { liveViewRoles: la, ...afterRest } = profileView(p);
      await audit(tx, {
        companyId,
        action: 'compliance.update',
        entity: 'ComplianceProfile',
        entityId: companyId,
        actorUserId: o.userId,
        meta: {
          before: {
            ...beforeRest,
            legalDate: beforeRest.legalDate?.toISOString() ?? null,
            liveViewRoles: lb,
          },
          after: {
            ...afterRest,
            legalDate: afterRest.legalDate?.toISOString() ?? null,
            liveViewRoles: la,
          },
          closedSessions: closed,
        },
      });
      return p;
    });
    res.json({ profile: profileView(saved) });
  });

  return r;
}
