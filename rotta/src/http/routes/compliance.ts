import { Router } from 'express';
import { z } from 'zod';
import { requireReauth } from '../../auth/reauth.js';
import { isValidLiveViewRoles, ROLES } from '../../domain/roles.js';
import { ACCESS_PURPOSES } from '../../domain/track.js';
import { SAMPLING_SECONDS } from '../../domain/tracking.js';
import { loadPayrollSettings, lockPayrollSettings } from '../../payroll/config.js';
import { forbidsDisciplinary } from '../../payroll/disciplinary.js';
import { audit } from '../../services/audit.js';
import { closeSessions } from '../../services/devices.js';
import { loadProfile, profileView } from '../../services/tracking.js';
import { badRequest, parse } from '../errors.js';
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
  samplingSeconds: z.number().int().min(SAMPLING_SECONDS.min).max(SAMPLING_SECONDS.max),
  samplingJustification: z.string().trim().min(10).max(500).optional(),
  retentionDays: z.number().int().min(1).max(90),
  maxSessionHours: z.number().int().min(1).max(24),
  liveViewRoles: z
    .array(z.enum(ROLES))
    .max(4)
    .refine(isValidLiveViewRoles, 'само OWNER, ADMIN, MANAGER, DISPATCHER'),
  // Инв. 83: целите на четенето, пътят и реконструкцията — изключени, ако не са изпратени.
  accessPurposes: z
    .array(z.enum(ACCESS_PURPOSES))
    .max(ACCESS_PURPOSES.length)
    .refine((a) => new Set(a).size === a.length, 'без повторения')
    .default([]),
  routeView: z.boolean().default(false),
  routeClause: z.string().trim().min(1).max(120).optional(),
  routeReconstruction: z.boolean().default(false),
  disciplinaryUse: z.boolean().default(false),
  password: z.string().max(256).optional(),
  totpCode: z.string().max(10).optional(),
});

export function complianceRoutes(deps: AppDeps): Router {
  const r = Router();

  r.get('/compliance-profile', requireRole('MANAGER'), async (_req, res) => {
    const companyId = companyOf(res);
    const doc = await deps.db.complianceProfile.findUnique({
      where: { companyId },
      select: { legalDocumentId: true },
    });
    // Документът за основанието се пази при промяна — офисът не го качва наново всеки път.
    res.json({
      profile: {
        ...(await loadProfile(deps.db, companyId)),
        legalDocumentId: doc?.legalDocumentId ?? null,
      },
    });
  });

  r.put('/compliance-profile', requireExactly('OWNER'), async (req, res) => {
    const companyId = companyOf(res);
    const o = officeOf(res);
    const body = parse(ProfileBody, req.body);

    // Правилата на съдържанието — преди повторния вход, за да не се хаби TOTP код.
    // Под 300 s — само с писмена обосновка (DPIA; Garante docweb 9023246: 120 s с 365 дни — прекомерно).
    if (body.samplingSeconds < 300 && !body.samplingJustification) {
      throw badRequest('SAMPLING_JUSTIFICATION_REQUIRED');
    }
    // Пътят — само с клаузата, която го покрива; позициите изобщо — само с цел (инв. 83).
    if (body.routeView && !body.routeClause) throw badRequest('ROUTE_CLAUSE_REQUIRED');
    if (body.routeReconstruction && !body.routeView) throw badRequest('RECONSTRUCTION_NEEDS_ROUTE');
    if ((body.routeView || body.liveViewRoles.length > 0) && body.accessPurposes.length === 0) {
      throw badRequest('PURPOSES_REQUIRED');
    }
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

    // CCNL Logistica, чл. 11 septies, ал. 3: сателитните уреди не служат за дисциплинарни мерки (SPEC инв. 91).
    if (
      body.disciplinaryUse &&
      forbidsDisciplinary(await loadPayrollSettings(deps.db, companyId))
    ) {
      throw badRequest('CCNL_FORBIDS_DISCIPLINARY');
    }

    const now = nowOf(deps);
    await requireReauth(deps.db, deps.config.totpKey, o.userId, body.password, body.totpCode, now);

    const data = {
      active: body.active,
      legalBasis: body.legalBasis ?? null,
      legalReference: body.legalReference ?? null,
      legalDate: body.legalDate ? new Date(`${body.legalDate}T00:00:00Z`) : null,
      legalDocumentId: body.legalDocumentId ?? null,
      samplingSeconds: body.samplingSeconds,
      samplingJustification:
        body.samplingSeconds < 300 ? (body.samplingJustification ?? null) : null,
      retentionDays: body.retentionDays,
      maxSessionHours: body.maxSessionHours,
      liveViewRoles: body.liveViewRoles,
      accessPurposes: body.accessPurposes,
      routeView: body.routeView,
      routeClause: body.routeView ? (body.routeClause ?? null) : null,
      routeReconstruction: body.routeReconstruction,
      disciplinaryUse: body.disciplinaryUse,
      updatedById: o.userId,
    };
    const saved = await deps.db.$transaction(async (tx) => {
      // Същата проверка след заключването: CCNL може да е сменен междувременно (SPEC инв. 91).
      await lockPayrollSettings(tx, companyId);
      if (body.disciplinaryUse && forbidsDisciplinary(await loadPayrollSettings(tx, companyId))) {
        throw badRequest('CCNL_FORBIDS_DISCIPLINARY');
      }
      const before = await tx.complianceProfile.findUnique({ where: { companyId } });
      // От кога важи дисциплинарната употреба: повторен запис не я мести, изключването я маха (инв. 83).
      const disciplinarySince = body.disciplinaryUse
        ? before?.disciplinaryUse && before.disciplinarySince
          ? before.disciplinarySince
          : now
        : null;
      const p = await tx.complianceProfile.upsert({
        where: { companyId },
        create: { companyId, ...data, disciplinarySince },
        update: { ...data, disciplinarySince },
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
