import { Prisma } from '@prisma/client';
import { Router } from 'express';
import { z } from 'zod';
import { requireReauth } from '../../auth/reauth.js';
import { hashPassword } from '../../auth/password.js';
import { randomToken } from '../../auth/crypto.js';
import { driverCaps } from '../../billing/cap.js';
import { ContractParty } from '../../contract/document.js';
import { extendedUntil, subscriptionOf } from '../../domain/subscription.js';
import { audit } from '../../services/audit.js';
import { inviteUrl, issueInvite, sendInvite } from '../../services/owner-invite.js';
import { Reauth } from '../../settings/schema.js';
import { conflict, notFound, parse, uuidParam } from '../errors.js';
import { officeOf, requirePlatformAdmin } from '../guards.js';
import { nowOf, settingsOf, type AppDeps } from '../deps.js';

/**
 * Фирмите от мастър панела (SPEC инв. 65): списък с абонамента, нова фирма със собственик и покана, нова
 * покана, удължаване (с повторен вход и причина в одита).
 */

const CreateBody = z.strictObject({
  name: z.string().trim().min(2).max(120),
  vatNumber: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z]{2}[0-9A-Z]{2,13}$/)
    .optional(),
  ownerName: z.string().trim().min(2).max(120),
  ownerEmail: z
    .email()
    .max(254)
    .transform((e) => e.trim().toLowerCase()),
  trialDays: z.number().int().min(0).max(90).default(30),
});

const ExtendBody = z
  .strictObject({
    days: z.number().int().min(1).max(3660).nullable(),
    maxDrivers: z.number().int().min(1).max(10_000).nullable(),
    reason: z.string().trim().min(3).max(200),
  })
  .extend(Reauth.shape);

export function masterCompanyRoutes(deps: AppDeps): Router {
  const r = Router();
  r.use('/master/companies', requirePlatformAdmin);

  r.get('/master/companies', async (_req, res) => {
    const now = nowOf(deps);
    const rows = await deps.db.company.findMany({
      orderBy: { createdAt: 'desc' },
      take: 1000,
      select: {
        id: true,
        name: true,
        vatNumber: true,
        createdAt: true,
        trialUntil: true,
        paidUntil: true,
        maxDrivers: true,
        closureScheduledFor: true,
        contractParty: true,
        memberships: {
          where: { role: 'OWNER' },
          orderBy: { createdAt: 'asc' },
          take: 1,
          select: { user: { select: { name: true, email: true } } },
        },
        invites: {
          where: { usedAt: null },
          orderBy: { createdAt: 'desc' },
          take: 1,
          select: { expiresAt: true },
        },
        _count: { select: { drivers: { where: { active: true } } } },
      },
    });
    const caps = await driverCaps(deps.db, rows, now);
    res.json({
      companies: rows.map((c) => ({
        id: c.id,
        name: c.name,
        vatNumber: c.vatNumber,
        createdAt: c.createdAt,
        owner: c.memberships[0]?.user ?? null,
        pendingInvite: c.invites[0] ? { expiresAt: c.invites[0].expiresAt } : null,
        drivers: c._count.drivers,
        maxDrivers: caps.get(c.id) ?? null,
        subscription: subscriptionOf(c, now),
        closureScheduledFor: c.closureScheduledFor,
        // Попълнените данни за договора (инв. 67); стар или повреден запис — празно.
        contractParty: ContractParty.safeParse(c.contractParty).data ?? null,
      })),
    });
  });

  r.post('/master/companies', async (req, res) => {
    const body = parse(CreateBody, req.body);
    const o = officeOf(res);
    const now = nowOf(deps);
    const unusable = await hashPassword(randomToken(32));
    const out = await deps.db
      .$transaction(async (tx) => {
        const existing = await tx.user.findUnique({
          where: { email: body.ownerEmail },
          include: { driver: { select: { id: true } } },
        });
        // Акаунтът на шофьор е само за шофиране (инв. 44).
        if (existing?.driver) throw conflict('DRIVER_ACCOUNT');
        const company = await tx.company.create({
          data: {
            name: body.name,
            vatNumber: body.vatNumber ?? null,
            trialUntil: new Date(now.getTime() + body.trialDays * 86_400_000),
          },
          select: { id: true, name: true },
        });
        const user =
          existing ??
          (await tx.user.create({
            data: { email: body.ownerEmail, name: body.ownerName, passwordHash: unusable },
          }));
        await tx.membership.create({
          data: { userId: user.id, companyId: company.id, role: 'OWNER' },
        });
        const token = existing
          ? null
          : await issueInvite(
              tx,
              { companyId: company.id, userId: user.id, actorUserId: o.userId },
              now,
            );
        await audit(tx, {
          companyId: company.id,
          action: 'master.company.create',
          entity: 'Company',
          entityId: company.id,
          actorUserId: o.userId,
          meta: { trialDays: body.trialDays, invite: Boolean(token) },
        });
        return { company, token, user };
      })
      .catch((e: unknown) => {
        if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
          throw conflict('VAT_EXISTS');
        }
        throw e;
      });
    let invite: { sent: boolean; url: string | null } | null = null;
    if (out.token) {
      const url = inviteUrl(deps.config.publicUrl, out.token);
      const sent = await sendInvite(
        { db: deps.db, settings: settingsOf(deps), mailerFactory: deps.mailerFactory },
        { email: out.user.email, name: out.user.name, company: out.company.name },
        url,
      );
      invite = { sent, url: sent ? null : url };
    }
    res.status(201).json({ company: out.company, invite });
  });

  r.post('/master/companies/:id/invite', async (req, res) => {
    const id = uuidParam(req);
    const o = officeOf(res);
    const now = nowOf(deps);
    const owner = await deps.db.membership.findFirst({
      where: { companyId: id, role: 'OWNER' },
      orderBy: { createdAt: 'asc' },
      select: {
        user: { select: { id: true, email: true, name: true } },
        company: { select: { name: true } },
      },
    });
    if (!owner) throw notFound();
    const token = await deps.db.$transaction(async (tx) => {
      const t = await issueInvite(
        tx,
        { companyId: id, userId: owner.user.id, actorUserId: o.userId },
        now,
      );
      await audit(tx, {
        companyId: id,
        action: 'master.company.invite',
        entity: 'Company',
        entityId: id,
        actorUserId: o.userId,
      });
      return t;
    });
    const url = inviteUrl(deps.config.publicUrl, token);
    const sent = await sendInvite(
      { db: deps.db, settings: settingsOf(deps), mailerFactory: deps.mailerFactory },
      { email: owner.user.email, name: owner.user.name, company: owner.company.name },
      url,
    );
    res.json({ invite: { sent, url: sent ? null : url } });
  });

  r.post('/master/companies/:id/extend', async (req, res) => {
    const id = uuidParam(req);
    const { days, maxDrivers, reason, password, totpCode } = parse(ExtendBody, req.body);
    const o = officeOf(res);
    const now = nowOf(deps);
    await requireReauth(deps.db, deps.config.totpKey, o.userId, password, totpCode, now);
    const updated = await deps.db.$transaction(async (tx) => {
      // Същото заключване като при плащане: удължаване и платен период едновременно не губят месеци.
      const locked = await tx.$queryRaw<{ id: string }[]>`
        SELECT "id" FROM "Company" WHERE "id" = ${id}::uuid FOR UPDATE`;
      if (locked.length === 0) throw notFound();
      const company = await tx.company.findUniqueOrThrow({
        where: { id },
        select: { trialUntil: true, paidUntil: true },
      });
      const dates =
        days === null
          ? { trialUntil: null, paidUntil: null }
          : { paidUntil: extendedUntil(company, days, now) };
      const c = await tx.company.update({
        where: { id },
        data: { ...dates, maxDrivers },
        select: { trialUntil: true, paidUntil: true, maxDrivers: true },
      });
      await audit(tx, {
        companyId: id,
        action: 'master.company.extend',
        entity: 'Company',
        entityId: id,
        actorUserId: o.userId,
        meta: { days, maxDrivers, reason },
      });
      return c;
    });
    res.json({ subscription: subscriptionOf(updated, now), maxDrivers: updated.maxDrivers });
  });

  return r;
}
