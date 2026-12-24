import { Router } from 'express';
import { z } from 'zod';
import { hashPassword, passwordSchema } from '../../auth/password.js';
import { canAssignRole, checkMembershipChange, isRole, ROLES } from '../../domain/roles.js';
import { audit } from '../../services/audit.js';
import { revokeAccountDevices } from '../../services/devices.js';
import { companyInvites, upsertInvite } from '../../services/member-invites.js';
import { conflict, forbidden, notFound, parse, uuidParam, type HttpError } from '../errors.js';
import { companyOf, officeOf, requireExactly, requireRole } from '../guards.js';
import { nowOf, type AppDeps } from '../deps.js';

const RoleSchema = z.enum(ROLES);
/**
 * Паролата е задължителна винаги: за нов акаунт е началната, а при съществуващ се пренебрегва (той получава
 * покана). Така формата и отговорът не издават дали имейлът вече има акаунт (прегледът 05.12.2026).
 * Шофьорите се добавят от „Autisti“, не оттук.
 */
const AddBody = z.strictObject({
  email: z
    .email()
    .max(254)
    .transform((v) => v.toLowerCase()),
  name: z.string().trim().min(1).max(120),
  role: RoleSchema.exclude(['DRIVER']),
  password: passwordSchema,
});
const PatchBody = z.strictObject({ role: RoleSchema });
const GrantBody = z.strictObject({
  granteeEmail: z
    .email()
    .max(254)
    .transform((v) => v.toLowerCase()),
  hours: z.number().int().min(1).max(72),
  includePositions: z.boolean().default(false),
  includeFiles: z.boolean().default(false),
});

const mapError = (e: string): HttpError => (e === 'FORBIDDEN' ? forbidden() : conflict(e));

export function memberRoutes(deps: AppDeps): Router {
  const r = Router();

  r.get('/members', requireRole('ADMIN'), async (_req, res) => {
    const companyId = companyOf(res);
    const [members, invites] = await Promise.all([
      deps.db.membership.findMany({
        where: { companyId },
        include: { user: { select: { id: true, name: true, email: true, active: true } } },
        orderBy: { createdAt: 'asc' },
      }),
      companyInvites(deps.db, companyId, nowOf(deps)),
    ]);
    res.json({
      members: members.map((m) => ({ id: m.id, role: m.role, user: m.user })),
      // Висящите покани: името е написаното от фирмата, имейлът — този, който тя е въвела.
      invites: invites.map(({ user, ...i }) => ({ ...i, email: user.email })),
    });
  });

  r.post('/members', requireRole('ADMIN'), async (req, res) => {
    const companyId = companyOf(res);
    const o = officeOf(res);
    const body = parse(AddBody, req.body);
    if (!o.role || !canAssignRole(o.role, body.role)) throw forbidden();
    // Хешът се смята винаги — и времето на отговора не издава дали акаунтът съществува.
    const passwordHash = await hashPassword(body.password);
    const now = nowOf(deps);
    const id = await deps.db.$transaction(async (tx) => {
      const user = await tx.user.findUnique({
        where: { email: body.email },
        select: { id: true },
      });
      if (user) {
        const exists = await tx.membership.findUnique({
          where: { userId_companyId: { userId: user.id, companyId } },
          select: { id: true },
        });
        if (exists) throw conflict('ALREADY_MEMBER');
        // Съществуващ акаунт — само покана, със съгласие (инв. 44). И този на шофьор: отговорът е същият, а
        // поканата му никога не се показва и не се приема (иначе нулирането от неговата фирма дава вход тук).
        return upsertInvite(
          tx,
          { companyId, userId: user.id, role: body.role, name: body.name, actorUserId: o.userId },
          now,
        );
      }
      const created = await tx.user.create({
        data: { email: body.email, name: body.name, passwordHash },
        select: { id: true },
      });
      const m = await tx.membership.create({
        data: { userId: created.id, companyId, role: body.role },
      });
      await audit(tx, {
        companyId,
        action: 'member.add',
        entity: 'Membership',
        entityId: m.id,
        actorUserId: o.userId,
        meta: { role: body.role },
      });
      return m.id;
    });
    res.status(201).json({ id });
  });

  r.delete('/members/invites/:id', requireRole('ADMIN'), async (req, res) => {
    const companyId = companyOf(res);
    const o = officeOf(res);
    const id = uuidParam(req);
    const invite = await deps.db.memberInvite.findFirst({ where: { id, companyId } });
    if (!invite) throw notFound();
    // ADMIN не отменя покана за роля, която сам не може да даде (M1).
    if (!o.role || !canAssignRole(o.role, invite.role)) throw forbidden();
    await deps.db.$transaction(async (tx) => {
      await tx.memberInvite.deleteMany({ where: { id, companyId } });
      await audit(tx, {
        companyId,
        action: 'member.invite.cancel',
        entity: 'MemberInvite',
        entityId: id,
        actorUserId: o.userId,
      });
    });
    res.json({ ok: true });
  });

  async function change(
    companyId: string,
    actorUserId: string,
    actorRole: string | null,
    membershipId: string,
    newRole: (typeof ROLES)[number] | null,
  ): Promise<void> {
    await deps.db.$transaction(async (tx) => {
      const target = await tx.membership.findFirst({ where: { id: membershipId, companyId } });
      if (!target || !isRole(target.role) || !actorRole || !isRole(actorRole)) throw notFound();
      const ownerCount = await tx.membership.count({ where: { companyId, role: 'OWNER' } });
      const err = checkMembershipChange({
        actorRole,
        actorUserId,
        targetUserId: target.userId,
        targetRole: target.role,
        newRole,
        ownerCount,
      });
      if (err) throw mapError(err);
      const driverLink = await tx.driver.findUnique({
        where: { userId: target.userId },
        select: { id: true },
      });
      if (driverLink && newRole !== null) throw conflict('DRIVER_ACCOUNT');
      if (newRole === null) {
        await tx.membership.delete({ where: { id: target.id } });
        // Без членство — без телефон: излизат устройствата, влезли с този акаунт (инв. 44).
        await revokeAccountDevices(tx, target.userId, { companyId }, nowOf(deps), 'MEMBER_REMOVED');
      } else {
        // Вдигаме версията: старата сесия вижда новата роля още на следващата заявка (C2).
        await tx.membership.update({
          where: { id: target.id },
          data: { role: newRole, version: { increment: 1 } },
        });
      }
      await audit(tx, {
        companyId,
        action: newRole === null ? 'member.remove' : 'member.role',
        entity: 'Membership',
        entityId: target.id,
        actorUserId,
        meta: { before: target.role, after: newRole },
      });
    });
  }

  r.patch('/members/:id', requireRole('ADMIN'), async (req, res) => {
    const o = officeOf(res);
    const body = parse(PatchBody, req.body);
    await change(companyOf(res), o.userId, o.role, uuidParam(req), body.role);
    res.json({ ok: true });
  });

  r.delete('/members/:id', requireRole('ADMIN'), async (req, res) => {
    const o = officeOf(res);
    await change(companyOf(res), o.userId, o.role, uuidParam(req), null);
    res.json({ ok: true });
  });

  // ── Разрешение за поддръжка: дава го само OWNER на фирмата, до 72 ч (M2) ──
  r.get('/support-grants', requireExactly('OWNER'), async (_req, res) => {
    const grants = await deps.db.supportGrant.findMany({
      where: { companyId: companyOf(res) },
      include: { grantee: { select: { email: true, name: true } } },
      orderBy: { createdAt: 'desc' },
    });
    res.json({ grants });
  });

  r.post('/support-grants', requireExactly('OWNER'), async (req, res) => {
    const companyId = companyOf(res);
    const o = officeOf(res);
    const body = parse(GrantBody, req.body);
    const grantee = await deps.db.user.findUnique({ where: { email: body.granteeEmail } });
    if (!grantee || !grantee.platformAdmin || grantee.id === o.userId) throw notFound();
    const grant = await deps.db.$transaction(async (tx) => {
      const g = await tx.supportGrant.create({
        data: {
          companyId,
          grantedById: o.userId,
          granteeId: grantee.id,
          includePositions: body.includePositions,
          includeFiles: body.includeFiles,
          expiresAt: new Date(nowOf(deps).getTime() + body.hours * 3_600_000),
        },
      });
      await audit(tx, {
        companyId,
        action: 'support.grant',
        entity: 'SupportGrant',
        entityId: g.id,
        actorUserId: o.userId,
        meta: {
          hours: body.hours,
          includePositions: body.includePositions,
          includeFiles: body.includeFiles,
        },
      });
      return g;
    });
    res.status(201).json({ id: grant.id, expiresAt: grant.expiresAt });
  });

  r.delete('/support-grants/:id', requireExactly('OWNER'), async (req, res) => {
    const companyId = companyOf(res);
    const id = uuidParam(req);
    const done = await deps.db.supportGrant.updateMany({
      where: { id, companyId, revokedAt: null },
      data: { revokedAt: nowOf(deps) },
    });
    if (!done.count) throw notFound();
    await audit(deps.db, {
      companyId,
      action: 'support.revoke',
      entity: 'SupportGrant',
      entityId: id,
      actorUserId: officeOf(res).userId,
    });
    res.json({ ok: true });
  });

  r.get('/audit', requireRole('ADMIN'), async (req, res) => {
    const q = req.query.before;
    const before = typeof q === 'string' && /^\d{1,18}$/.test(q) ? BigInt(q) : undefined;
    const rows = await deps.db.auditLog.findMany({
      where: { companyId: companyOf(res), ...(before ? { id: { lt: before } } : {}) },
      orderBy: { id: 'desc' },
      take: 100,
    });
    res.json({ entries: rows.map((e) => ({ ...e, id: e.id.toString() })) });
  });

  return r;
}
