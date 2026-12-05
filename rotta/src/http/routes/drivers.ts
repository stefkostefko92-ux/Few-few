import { Router } from 'express';
import { z } from 'zod';
import { randomToken, sha256Hex } from '../../auth/crypto.js';
import { driverCap } from '../../billing/cap.js';
import { DriverBody } from '../../domain/registry-schemas.js';
import { audit, diff } from '../../services/audit.js';
import { revokeDriverDevices } from '../../services/devices.js';
import {
  AccountError,
  createDriverAccount,
  isDriverOnly,
  newTempPassword,
  resetDriverPassword,
} from '../../services/accounts.js';
import { conflict, notFound, parse, uuidParam } from '../errors.js';
import { companyOf, officeOf, requireRole } from '../guards.js';
import { nowOf, type AppDeps } from '../deps.js';

/** Шофьорите в офиса: регистър, акаунт за входа с парола (инв. 39–40) и код за QR активиране (инв. 8). */

const ACTIVATION_MINUTES = 15;
const email = z
  .email()
  .max(254)
  .transform((v) => v.toLowerCase());

const CreateBody = DriverBody.extend({ email: email.optional() });
const AccountBody = z.strictObject({ email });

const accountError = (e: unknown): never => {
  throw e instanceof AccountError ? conflict(e.code) : e;
};

/**
 * Matricola, видът на заетостта, приемането на информацията и данните за командировките се виждат само в Presenze
 * (инв. 91, 93).
 */
const PAYROLL_FIELDS = [
  'payrollCode',
  'employment',
  'hoursInfoVersion',
  'hoursInfoAt',
  'trasfertista',
  'payrollG1',
  'trasferteInfoAt',
] as const;
type PayrollField = (typeof PAYROLL_FIELDS)[number];
const withoutPayroll = <T extends object>(d: T): Omit<T, PayrollField> =>
  Object.fromEntries(
    Object.entries(d).filter(([k]) => !(PAYROLL_FIELDS as readonly string[]).includes(k)),
  ) as Omit<T, PayrollField>;

export function driverOfficeRoutes(deps: AppDeps): Router {
  const r = Router();

  /** Без хеша: от акаунта офисът вижда само имейла, флага и дали е заключен (инв. 43). */
  r.get('/drivers', requireRole('VIEWER'), async (_req, res) => {
    const now = nowOf(deps);
    const rows = await deps.db.driver.findMany({
      where: { companyId: companyOf(res) },
      include: { user: { select: { email: true, mustChangePassword: true, lockedUntil: true } } },
      orderBy: [{ active: 'desc' }, { lastName: 'asc' }],
    });
    const drivers = rows.map(({ user, ...d }) => ({
      ...withoutPayroll(d),
      account: user
        ? {
            email: user.email,
            mustChangePassword: user.mustChangePassword,
            locked: user.lockedUntil !== null && user.lockedUntil > now,
          }
        : null,
    }));
    res.json({ drivers });
  });

  r.post('/drivers', requireRole('MANAGER'), async (req, res) => {
    const companyId = companyOf(res);
    const actorUserId = officeOf(res).userId;
    const { email: login, ...body } = parse(CreateBody, req.body);
    const temp = login ? await newTempPassword() : null;
    const out = await deps.db
      .$transaction(async (tx) => {
        // Лимитът на плана (SPEC инв. 65); редът на фирмата се заключва — два паралелни шофьора не го минават.
        await tx.$executeRaw`SELECT 1 FROM "Company" WHERE "id" = ${companyId}::uuid FOR UPDATE`;
        // Лимитът е на периода, който тече сега (SPEC инв. 66), не на купения напред.
        const maxDrivers = await driverCap(tx, companyId, nowOf(deps));
        if (
          maxDrivers !== null &&
          (await tx.driver.count({ where: { companyId, active: true } })) >= maxDrivers
        ) {
          throw conflict('DRIVER_LIMIT');
        }
        const d = await tx.driver.create({ data: { ...body, companyId } });
        await audit(tx, {
          companyId,
          action: 'driver.create',
          entity: 'Driver',
          entityId: d.id,
          actorUserId,
        });
        const account =
          login && temp
            ? await createDriverAccount(
                tx,
                { companyId, driver: d, email: login, actorUserId },
                temp,
              )
            : null;
        const driver = await tx.driver.findUniqueOrThrow({ where: { id: d.id } });
        return { driver, account };
      })
      .catch(accountError);
    const driver = withoutPayroll(out.driver);
    res.status(201).json(out.account ? { ...out, driver } : { driver });
  });

  r.post('/drivers/:id/account', requireRole('MANAGER'), async (req, res) => {
    const companyId = companyOf(res);
    const id = uuidParam(req);
    const body = parse(AccountBody, req.body);
    const driver = await deps.db.driver.findFirst({ where: { id, companyId, active: true } });
    if (!driver) throw notFound();
    const temp = await newTempPassword();
    const account = await deps.db
      .$transaction((tx) =>
        createDriverAccount(
          tx,
          { companyId, driver, email: body.email, actorUserId: officeOf(res).userId },
          temp,
        ),
      )
      .catch(accountError);
    res.status(201).json({ account });
  });

  r.post('/drivers/:id/password-reset', requireRole('MANAGER'), async (req, res) => {
    const companyId = companyOf(res);
    const id = uuidParam(req);
    const driver = await deps.db.driver.findFirst({ where: { id, companyId, active: true } });
    if (!driver) throw notFound();
    const temp = await newTempPassword();
    const account = await deps.db
      .$transaction((tx) =>
        resetDriverPassword(
          tx,
          { companyId, driverId: id, userId: driver.userId, actorUserId: officeOf(res).userId },
          temp,
          nowOf(deps),
        ),
      )
      .catch(accountError);
    res.json({ account });
  });

  r.patch('/drivers/:id', requireRole('MANAGER'), async (req, res) => {
    const companyId = companyOf(res);
    const id = uuidParam(req);
    const body = parse(DriverBody.partial(), req.body);
    const driver = await deps.db.$transaction(async (tx) => {
      const before = await tx.driver.findFirst({ where: { id, companyId } });
      if (!before) throw notFound();
      const d = await tx.driver.update({ where: { id }, data: body });
      await audit(tx, {
        companyId,
        action: 'driver.update',
        entity: 'Driver',
        entityId: id,
        actorUserId: officeOf(res).userId,
        meta: { fields: Object.keys(diff(before, body)?.after ?? {}) },
      });
      return d;
    });
    res.json({ driver: withoutPayroll(driver) });
  });

  /** Деактивиране: устройствата се отписват, сесиите се затварят, акаунтът спира (H2, инв. 40). */
  r.post('/drivers/:id/deactivate', requireRole('MANAGER'), async (req, res) => {
    const companyId = companyOf(res);
    const id = uuidParam(req);
    await deps.db.$transaction(async (tx) => {
      const d = await tx.driver.findFirst({ where: { id, companyId } });
      if (!d) throw notFound();
      const now = nowOf(deps);
      await tx.driver.update({ where: { id }, data: { active: false, deactivatedAt: now } });
      if (d.userId && (await isDriverOnly(tx, d.userId, companyId))) {
        await tx.user.update({
          where: { id: d.userId },
          data: { active: false, sessionVersion: { increment: 1 } },
        });
      } else if (d.userId) {
        // Споделен акаунт (стари данни): тук спира само шофирането, акаунтът живее в другата фирма (инв. 44).
        await tx.membership.deleteMany({ where: { userId: d.userId, companyId, role: 'DRIVER' } });
      }
      await revokeDriverDevices(tx, id, now, 'DRIVER_DEACTIVATED');
      await audit(tx, {
        companyId,
        action: 'driver.deactivate',
        entity: 'Driver',
        entityId: id,
        actorUserId: officeOf(res).userId,
      });
    });
    res.json({ ok: true });
  });

  /** Код за активиране на телефон: id.secret, 128 бита, 15 мин, пази се само хешът (инв. 8). */
  r.post('/drivers/:id/activation-code', requireRole('DISPATCHER'), async (req, res) => {
    const companyId = companyOf(res);
    const id = uuidParam(req);
    const driver = await deps.db.driver.findFirst({ where: { id, companyId, active: true } });
    if (!driver) throw notFound();
    const secret = randomToken(16);
    const expiresAt = new Date(nowOf(deps).getTime() + ACTIVATION_MINUTES * 60_000);
    const code = await deps.db.$transaction(async (tx) => {
      const c = await tx.activationCode.create({
        data: {
          companyId,
          driverId: id,
          secretHash: sha256Hex(secret),
          expiresAt,
          createdById: officeOf(res).userId,
        },
      });
      await audit(tx, {
        companyId,
        action: 'device.activation_code',
        entity: 'ActivationCode',
        entityId: c.id,
        actorUserId: officeOf(res).userId,
        subjectDriverId: id,
      });
      return c;
    });
    res.status(201).json({ code: `${code.id}.${secret}`, expiresAt });
  });

  return r;
}
