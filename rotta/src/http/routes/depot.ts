import { Router } from 'express';
import { z } from 'zod';
import { isItalianPostalCode, isProvinceCode } from '../../domain/italy.js';
import { audit } from '../../services/audit.js';
import { HttpError, parse } from '../errors.js';
import { companyOf, officeOf, requireRole } from '../guards.js';
import type { AppDeps } from '../deps.js';
import { optText } from '../../domain/registry-schemas.js';

/**
 * Базата на фирмата за „Rientro in sede“ (SPEC инв. 89): адресът, в който се връщат камионите, и дали всеки нов
 * курс получава спирката сам. Четат всички роли, пише ADMIN+. Празен низ = няма стойност.
 */
const DepotBody = z
  .strictObject({
    address: optText(300),
    postalCode: optText(16),
    city: optText(120),
    province: z.string().trim().toUpperCase().max(8).nullable().optional(),
    country: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z]{2}$/)
      .optional(),
    autoReturn: z.boolean().optional(),
  })
  // Всички полета с грешка наведнъж — уебът ги оцветява (както данните на превозвача, инв. 70).
  .superRefine((b, ctx) => {
    if ((b.country ?? 'IT') !== 'IT') return;
    const bad = (path: string): void => {
      ctx.addIssue({ code: 'custom', path: [path], message: 'invalid' });
    };
    if (b.province && !isProvinceCode(b.province)) bad('province');
    if (b.postalCode && !isItalianPostalCode(b.postalCode)) bad('postalCode');
  });

const SELECT = {
  depotAddress: true,
  depotPostalCode: true,
  depotCity: true,
  depotProvince: true,
  depotCountry: true,
  autoReturn: true,
} as const;

type DepotRow = {
  depotAddress: string | null;
  depotPostalCode: string | null;
  depotCity: string | null;
  depotProvince: string | null;
  depotCountry: string;
  autoReturn: boolean;
};

const viewOf = (c: DepotRow) => ({
  address: c.depotAddress,
  postalCode: c.depotPostalCode,
  city: c.depotCity,
  province: c.depotProvince,
  country: c.depotCountry,
  autoReturn: c.autoReturn,
});

const blankToNull = (v: string | null | undefined): string | null | undefined =>
  v === '' ? null : v;

export function depotRoutes(deps: AppDeps): Router {
  const r = Router();

  r.get('/company-depot', requireRole('VIEWER'), async (_req, res) => {
    const c = await deps.db.company.findUniqueOrThrow({
      where: { id: companyOf(res) },
      select: SELECT,
    });
    res.json({ depot: viewOf(c) });
  });

  r.put('/company-depot', requireRole('ADMIN'), async (req, res) => {
    const body = parse(DepotBody, req.body);
    const companyId = companyOf(res);
    const data = {
      depotAddress: blankToNull(body.address),
      depotPostalCode: blankToNull(body.postalCode),
      depotCity: blankToNull(body.city),
      depotProvince: blankToNull(body.province),
      depotCountry: body.country,
      autoReturn: body.autoReturn,
    };
    const depot = await deps.db.$transaction(async (tx) => {
      const saved = await tx.company.update({ where: { id: companyId }, data, select: SELECT });
      // Без адрес няма къде да се върне камионът — автоматичното добавяне иска адрес.
      if (saved.autoReturn && !saved.depotAddress) throw new HttpError(422, 'DEPOT_MISSING');
      await audit(tx, {
        companyId,
        action: 'company.depot',
        entity: 'Company',
        entityId: companyId,
        actorUserId: officeOf(res).userId,
        meta: { fields: Object.keys(body), autoReturn: saved.autoReturn },
      });
      return saved;
    });
    res.json({ depot: viewOf(depot) });
  });

  return r;
}
