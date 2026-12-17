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
import { holdModule, isModuleOn } from '../../services/modules.js';
import { dropStopGps } from '../../services/stop-gps.js';
import { loadProfile, profileView } from '../../services/tracking.js';
import { badRequest, conflict, parse } from '../errors.js';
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
  // Инв. 107 (модулът GPS_ETA): изключени, ако не са изпратени.
  etaFromPositions: z.boolean().default(false),
  arrivalDetection: z.boolean().default(false),
  arrivalRadiusM: z.number().int().min(100).max(1000).default(300),
  positionUseClause: z.string().trim().min(1).max(120).optional(),
  // Инв. 109 (модулът TELEMATICS): изключено, ако не е изпратено.
  telematicsPositions: z.boolean().default(false),
  telematicsClause: z.string().trim().min(1).max(120).optional(),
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
    // ETA и пристигането в зоната (инв. 107): с клаузата, която ги покрива; пристигането — само с кой да го види.
    const usesPositions = body.etaFromPositions || body.arrivalDetection;
    if (usesPositions && !body.positionUseClause) throw badRequest('POSITION_USE_CLAUSE_REQUIRED');
    if (body.arrivalDetection && body.liveViewRoles.length === 0) {
      throw badRequest('ARRIVAL_NEEDS_VIEWERS');
    }
    // Позициите от уреда на камиона (инв. 109): само с клаузата по чл. 4, ал. 1 L. 300/1970, която ги покрива.
    if (body.telematicsPositions && !body.telematicsClause) {
      throw badRequest('TELEMATICS_CLAUSE_REQUIRED');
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

    if (usesPositions && !(await isModuleOn(deps.db, companyId, 'GPS_ETA'))) {
      throw conflict('MODULE_OFF');
    }
    if (body.telematicsPositions && !(await isModuleOn(deps.db, companyId, 'TELEMATICS'))) {
      throw conflict('MODULE_OFF');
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
      etaFromPositions: body.etaFromPositions,
      arrivalDetection: body.arrivalDetection,
      arrivalRadiusM: body.arrivalRadiusM,
      positionUseClause: usesPositions ? (body.positionUseClause ?? null) : null,
      telematicsPositions: body.telematicsPositions,
      telematicsClause: body.telematicsPositions ? (body.telematicsClause ?? null) : null,
      updatedById: o.userId,
    };
    const saved = await deps.db.$transaction(async (tx) => {
      // Същата проверка след заключването: CCNL може да е сменен междувременно (SPEC инв. 91).
      await lockPayrollSettings(tx, companyId);
      if (body.disciplinaryUse && forbidsDisciplinary(await loadPayrollSettings(tx, companyId))) {
        throw badRequest('CCNL_FORBIDS_DISCIPLINARY');
      }
      // Модулът под заключване преди профила (редът е като при изключването): изключен междувременно → 409.
      if (usesPositions) await holdModule(tx, companyId, 'GPS_ETA');
      if (body.telematicsPositions) await holdModule(tx, companyId, 'TELEMATICS');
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
      await dropStopGps(tx, companyId, { eta: p.etaFromPositions, near: p.arrivalDetection });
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
