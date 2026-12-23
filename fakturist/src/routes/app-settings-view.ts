import type { Response } from 'express';
import { prisma } from '../db.js';
import type { OrgAccess } from '../auth/guards.js';
import {
  DEFAULT_PDF_STYLE,
  LOGO_POSITIONS,
  PDF_FONTS,
  PDF_TEMPLATES,
} from '../documents/pdf-style.js';

/** Отказаната форма „Данни на фирмата“: причината, полетата с грешка и въведеното — показва се пак. */
export interface ProfileRetry {
  error: string;
  fields: readonly string[];
  values: Record<string, unknown>;
}

/** Страницата „Настройки“ (views/app/settings.ejs) — при отваряне и при отказ на някоя от формите ѝ. */
export async function renderSettings(
  res: Response,
  access: OrgAccess,
  extra: {
    status?: number;
    errors?: Record<string, string>;
    values?: Record<string, unknown>;
    profile?: ProfileRetry;
  } = {},
  saved: string | null = null,
): Promise<void> {
  const { organizationId } = access;
  const [org, style] = await Promise.all([
    prisma.organization.findUniqueOrThrow({ where: { id: organizationId } }),
    prisma.pdfStyle.findUnique({
      where: { organizationId },
      select: {
        font: true,
        template: true,
        accent: true,
        logoPosition: true,
        logoType: true,
        logoWidth: true,
        logoHeight: true,
        updatedAt: true,
      },
    }),
  ]);
  res.status(extra.status ?? 200).render('app/settings', {
    org,
    values: extra.values ?? style ?? DEFAULT_PDF_STYLE,
    hasLogo: Boolean(style?.logoType),
    logoVersion: style?.updatedAt.getTime() ?? 0,
    errors: extra.errors ?? {},
    fonts: Object.entries(PDF_FONTS).map(([key, font]) => ({ key, label: font.label })),
    templates: PDF_TEMPLATES,
    positions: LOGO_POSITIONS,
    saved,
    // „Данни на фирмата“ (SPEC 82) — формата е за прекия собственик; другите виждат данните.
    canEditProfile: access.role === 'OWNER',
    profile: extra.profile ?? null,
  });
}
