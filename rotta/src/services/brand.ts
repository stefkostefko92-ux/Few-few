import type { Request, Response } from 'express';
import type { PrismaClient } from '@prisma/client';
import { z } from 'zod';
import { sha256Hex } from '../auth/crypto.js';
import { HttpError } from '../http/errors.js';
import { normalizeImage } from '../media/image.js';

/** Логото и цветът на фирмата (SPEC инв. 62). */

export const LOGO_MAX_BYTES = 2 * 1024 * 1024;
const LOGO_MAX_PIXELS = 16_000_000;
const LOGO_SIDE = 512;

/** `#RRGGBB`; пази се с главни букви (CHECK в базата). */
export const BrandColor = z
  .string()
  .regex(/^#[0-9a-fA-F]{6}$/)
  .transform((s) => s.toUpperCase());

export interface BrandView {
  name: string;
  color: string | null;
  logo: { sha256: string; updatedAt: Date } | null;
}

export async function brandOf(db: PrismaClient, companyId: string): Promise<BrandView> {
  const c = await db.company.findUniqueOrThrow({
    where: { id: companyId },
    select: { name: true, brandColor: true, logo: { select: { sha256: true, updatedAt: true } } },
  });
  return { name: c.name, color: c.brandColor, logo: c.logo };
}

/** За телефона: само SHA-256 — сваля логото, когато се смени. */
export async function brandForDevice(
  db: PrismaClient,
  companyId: string,
): Promise<{ name: string; color: string | null; logo: string | null }> {
  const b = await brandOf(db, companyId);
  return { name: b.name, color: b.color, logo: b.logo?.sha256 ?? null };
}

/** Проверката на изображенията, после WebP без метаданни до 512 × 512 px. */
export async function logoWebp(input: Buffer): Promise<{ data: Buffer; sha256: string }> {
  const { data } = await normalizeImage(input, {
    maxBytes: LOGO_MAX_BYTES,
    maxPixels: LOGO_MAX_PIXELS,
    maxSide: LOGO_SIDE,
  });
  return { data, sha256: sha256Hex(data) };
}

/** WebP с ETag = SHA-256; при същия If-None-Match — 304 без тяло. */
export async function sendLogo(
  db: PrismaClient,
  companyId: string,
  req: Request,
  res: Response,
): Promise<void> {
  const logo = await db.companyLogo.findUnique({ where: { companyId } });
  if (!logo) throw new HttpError(404, 'NO_LOGO');
  const etag = `"${logo.sha256}"`;
  res.setHeader('ETag', etag);
  res.setHeader('Cache-Control', 'private, no-cache');
  if (req.headers['if-none-match'] === etag) {
    res.status(304).end();
    return;
  }
  res.type('image/webp').send(logo.data);
}
