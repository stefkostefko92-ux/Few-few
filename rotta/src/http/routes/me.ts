import { Router } from 'express';
import { z } from 'zod';
import { driverCap } from '../../billing/cap.js';
import { subscriptionOf } from '../../domain/subscription.js';
import { loadPayrollSettings, type PayrollSettings } from '../../payroll/config.js';
import { loadProfile, seesPositions } from '../../services/tracking.js';
import { answerInvite, pendingInvitations } from '../../services/member-invites.js';
import { conflict, notFound, parse, uuidParam } from '../errors.js';
import { officeOf } from '../guards.js';
import { nowOf, type AppDeps } from '../deps.js';
import { officeMemberships } from './auth.js';

const PrefsBody = z
  .strictObject({
    locale: z.enum(['it', 'en', 'bg']),
    theme: z.enum(['light', 'dark', 'system']),
    /** Звукът при сигнал от шофьор (инв. 81). */
    alertSound: z.boolean(),
  })
  .partial();

/** Кой е влязъл, къде и с какви предпочитания (SPEC инв. 50): езикът, темата и звукът са в базата. */
const payrollFlags = (s: PayrollSettings) => ({
  enabled: s.enabled,
  absences: s.absences,
  trasferte: s.trasferte,
});

export function meRoute(deps: AppDeps): Router {
  const r = Router();
  r.get('/me', async (_req, res) => {
    const o = officeOf(res);
    const user = await deps.db.user.findUniqueOrThrow({
      where: { id: o.userId },
      select: { id: true, name: true, email: true, locale: true, theme: true, alertSound: true },
    });
    const row = o.companyId
      ? await deps.db.company.findUnique({
          where: { id: o.companyId },
          select: {
            id: true,
            name: true,
            trialUntil: true,
            paidUntil: true,
            maxDrivers: true,
            readReceiptsSince: true,
            _count: { select: { drivers: { where: { active: true } } } },
          },
        })
      : null;
    // Абонаментът за лентата в уеба (SPEC инв. 65).
    const company = row
      ? {
          id: row.id,
          name: row.name,
          subscription: {
            ...subscriptionOf(row, nowOf(deps)),
            maxDrivers: await driverCap(deps.db, row.id, nowOf(deps)),
            drivers: row._count.drivers,
          },
          // „Letta“ (инв. 86): офисът показва знаците само при включена настройка.
          readReceipts: row.readReceiptsSince !== null,
        }
      : null;
    const companies = (await officeMemberships(deps, o.userId)).map((m) => m.company);
    // GPS за уеба (инв. 80, 83): включен ли е профилът, вижда ли този вход позициите и пътя, с какви цели;
    // сървърът проверява пак при всяко четене.
    // Консултантът по заплатите не вижда нищо от GPS (инв. 91).
    const profile =
      o.companyId && o.role !== 'PAYROLL' ? await loadProfile(deps.db, o.companyId) : null;
    const live = profile ? seesPositions(profile, o) : false;
    const tracking = profile
      ? {
          active: profile.active,
          live,
          route: live && profile.routeView,
          reconstruction: profile.routeReconstruction,
          purposes: profile.accessPurposes,
          disciplinaryUse: profile.disciplinaryUse,
        }
      : null;
    const { locale, theme, alertSound, ...who } = user;
    res.json({
      user: who,
      company,
      companies,
      role: o.role,
      platformAdmin: o.platformAdmin,
      support: o.support,
      tracking,
      // Presenze (инв. 91) и отсъствията (инв. 92): уебът показва страницата и таба само при включен модул.
      payroll: o.companyId ? payrollFlags(await loadPayrollSettings(deps.db, o.companyId)) : null,
      prefs: { locale, theme, alertSound },
      // Поканите за членство в други фирми — само тук, приема ги самият човек (инв. 44).
      invitations: await pendingInvitations(deps.db, o.userId, nowOf(deps)),
    });
  });

  for (const verb of ['accept', 'decline'] as const) {
    r.post(`/me/invitations/:id/${verb}`, async (req, res) => {
      const o = officeOf(res);
      const id = uuidParam(req);
      const out = await deps.db.$transaction((tx) =>
        answerInvite(tx, o.userId, id, verb === 'accept', nowOf(deps)),
      );
      if (out.status === 'NOT_FOUND') throw notFound();
      if (out.status === 'ALREADY_MEMBER') throw conflict('ALREADY_MEMBER');
      res.json({ ok: true, companyId: out.companyId });
    });
  }

  r.patch('/me', async (req, res) => {
    const body = parse(PrefsBody, req.body);
    const o = officeOf(res);
    const prefs = await deps.db.user.update({
      where: { id: o.userId },
      data: body,
      select: { locale: true, theme: true, alertSound: true },
    });
    res.json({ prefs });
  });
  return r;
}
