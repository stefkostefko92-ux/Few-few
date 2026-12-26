import express, { Router } from 'express';
import { z } from 'zod';
import { audit } from '../../services/audit.js';
import { BrandColor, brandOf, LOGO_MAX_BYTES, logoWebp, sendLogo } from '../../services/brand.js';
import { HttpError, parse } from '../errors.js';
import { companyOf, deviceOf, deviceSession, officeOf, requireRole } from '../guards.js';
import type { AppDeps } from '../deps.js';
import { imageError } from './files.js';

/** Логото и цветът на фирмата (SPEC инв. 62): офисът ги чете и (ADMIN+) сменя, телефонът ги чете. */

const ColorBody = z.strictObject({ color: BrandColor.nullable() });

export function brandRoutes(deps: AppDeps): Router {
  const r = Router();
  const raw = express.raw({ type: () => true, limit: LOGO_MAX_BYTES });

  r.get('/brand', requireRole('VIEWER'), async (_req, res) => {
    res.json({ brand: await brandOf(deps.db, companyOf(res)) });
  });

  r.put('/brand', requireRole('ADMIN'), async (req, res) => {
    const { color } = parse(ColorBody, req.body);
    const companyId = companyOf(res);
    await deps.db.$transaction(async (tx) => {
      await tx.company.update({ where: { id: companyId }, data: { brandColor: color } });
      await audit(tx, {
        companyId,
        action: 'company.brand',
        entity: 'Company',
        entityId: companyId,
        actorUserId: officeOf(res).userId,
        meta: { color },
      });
    });
    res.json({ brand: await brandOf(deps.db, companyId) });
  });

  r.put('/brand/logo', requireRole('ADMIN'), raw, async (req, res) => {
    if (!Buffer.isBuffer(req.body) || !req.body.length) throw new HttpError(400, 'EMPTY_BODY');
    const logo = await logoWebp(req.body).catch(imageError);
    const companyId = companyOf(res);
    // Prisma иска собствен ArrayBuffer (Buffer от sharp може да е изглед в общ буфер).
    const data = new Uint8Array(logo.data);
    await deps.db.$transaction(async (tx) => {
      await tx.companyLogo.upsert({
        where: { companyId },
        create: { companyId, data, sha256: logo.sha256 },
        update: { data, sha256: logo.sha256 },
      });
      await audit(tx, {
        companyId,
        action: 'company.logo',
        entity: 'Company',
        entityId: companyId,
        actorUserId: officeOf(res).userId,
        meta: { sha256: logo.sha256 },
      });
    });
    res.json({ brand: await brandOf(deps.db, companyId) });
  });

  r.delete('/brand/logo', requireRole('ADMIN'), async (_req, res) => {
    const companyId = companyOf(res);
    await deps.db.$transaction(async (tx) => {
      const gone = await tx.companyLogo.deleteMany({ where: { companyId } });
      if (gone.count) {
        await audit(tx, {
          companyId,
          action: 'company.logo',
          entity: 'Company',
          entityId: companyId,
          actorUserId: officeOf(res).userId,
          meta: { removed: true },
        });
      }
    });
    res.json({ brand: await brandOf(deps.db, companyId) });
  });

  r.get('/brand/logo', requireRole('VIEWER'), async (req, res) => {
    await sendLogo(deps.db, companyOf(res), req, res);
  });

  return r;
}

export function driverBrandRoutes(deps: AppDeps): Router {
  const r = Router();
  r.get('/brand/logo', deviceSession(deps), async (req, res) => {
    await sendLogo(deps.db, deviceOf(res).companyId, req, res);
  });
  return r;
}
