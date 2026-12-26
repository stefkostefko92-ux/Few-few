import { Router } from 'express';
import sharp from 'sharp';
import { z } from 'zod';
import type { PrismaClient } from '@prisma/client';
import type { AppConfig } from '../../config.js';
import { buildConsignment, type CarrierData, type TripData } from '../../documents/consignment.js';
import { consignmentPdf, type SignatureImage } from '../../documents/pdf.js';
import { loadImage } from '../../services/attachments.js';
import { audit } from '../../services/audit.js';
import { optText } from '../../domain/registry-schemas.js';
import { loadPayrollSettings, lockPayrollSettings } from '../../payroll/config.js';
import { requireInfoContact } from '../../payroll/info.js';
import { conflict, notFound, parse, uuidParam } from '../errors.js';
import {
  isIban,
  isItalianPostalCode,
  isItalianTaxCode,
  isProvinceCode,
} from '../../domain/italy.js';
import { companyOf, officeOf, requireRole } from '../guards.js';
import type { AppDeps } from '../deps.js';
import { assertFiles } from './files.js';

/**
 * Документите на превоза (SPEC инв. 70): данните на превозвача, товарителницата/CMR в PDF за доставка и
 * данните на курса в JSON за eFTI платформа. Rotta не е сертифицирана eFTI платформа — JSON-ът го казва.
 */

const code = (max: number) => z.string().trim().toUpperCase().max(max).nullable().optional();
const ProfileBody = z
  .strictObject({
    legalName: optText(200),
    taxCode: code(16),
    address: optText(300),
    postalCode: optText(16),
    city: optText(120),
    province: code(8),
    country: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z]{2}$/)
      .optional(),
    phone: optText(32),
    email: z.email().max(254).nullable().optional(),
    pec: z.email().max(254).nullable().optional(),
    alboNumber: optText(32),
    // За фактурите (SPEC инв. 71); интервалите не са част от IBAN.
    iban: z
      .string()
      .transform((v) => v.replace(/\s/g, '').toUpperCase())
      .pipe(z.string().max(34))
      .nullable()
      .optional(),
    reaOffice: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z]{2}$/)
      .nullable()
      .optional(),
    reaNumber: optText(20),
  })
  // Контролните знаци хващат грешка при писане тук, не във фактурата (domain/italy.ts). Всички полета с грешка
  // се връщат наведнъж — уебът ги оцветява.
  .superRefine((b, ctx) => {
    const bad = (path: string): void => {
      ctx.addIssue({ code: 'custom', path: [path], message: 'invalid' });
    };
    if (b.iban && !isIban(b.iban)) bad('iban');
    if ((b.country ?? 'IT') === 'IT') {
      if (b.taxCode && !isItalianTaxCode(b.taxCode)) bad('taxCode');
      if (b.province && !isProvinceCode(b.province)) bad('province');
      if (b.postalCode && !isItalianPostalCode(b.postalCode)) bad('postalCode');
    } else if (b.taxCode && !/^[A-Z0-9]{8,16}$/.test(b.taxCode)) {
      bad('taxCode');
    }
  });

const PROFILE = {
  name: true,
  vatNumber: true,
  legalName: true,
  taxCode: true,
  address: true,
  postalCode: true,
  city: true,
  province: true,
  country: true,
  phone: true,
  email: true,
  pec: true,
  alboNumber: true,
  iban: true,
  reaOffice: true,
  reaNumber: true,
} as const;

export const EFTI_NOTICE =
  'Dati strutturati per lo scambio con una piattaforma eFTI certificata o interoperabile (Reg. (UE) 2020/1056; ' +
  'LVe, DL 193/2026). Rotta non è una piattaforma eFTI certificata e questo file non è una lettera di vettura ' +
  'elettronica.';

const signatureSelect = {
  where: { kind: 'SIGNATURE' as const },
  orderBy: { createdAt: 'desc' as const },
  take: 1,
  select: { id: true, companyId: true, sha256: true, createdAt: true },
};

async function loadTrip(db: PrismaClient, companyId: string, tripId: string) {
  return db.trip.findFirst({
    where: { id: tripId, companyId },
    include: {
      vehicle: { select: { plate: true } },
      trailer: { select: { plate: true } },
      company: { select: PROFILE },
      stops: {
        orderBy: { seq: 'asc' },
        include: {
          parcels: { select: { barcode: true }, orderBy: { barcode: 'asc' } },
          attachments: signatureSelect,
        },
      },
    },
  });
}
type LoadedTrip = NonNullable<Awaited<ReturnType<typeof loadTrip>>>;

const carrierOf = (t: LoadedTrip): CarrierData => t.company;
const tripDataOf = (t: LoadedTrip): TripData => t;

async function signatureImage(
  config: AppConfig,
  att: { id: string; companyId: string; sha256: string; createdAt: Date } | undefined,
): Promise<SignatureImage | null> {
  if (!att) return null;
  try {
    const png = await sharp(await loadImage(config, att))
      .resize({ width: 600, withoutEnlargement: true })
      .flatten({ background: '#ffffff' })
      .png()
      .toBuffer();
    return { png, at: att.createdAt };
  } catch {
    return { png: null, at: att.createdAt };
  }
}

export function documentRoutes(deps: AppDeps): Router {
  const r = Router();

  r.get('/company-profile', requireRole('VIEWER'), async (_req, res) => {
    const profile = await deps.db.company.findUniqueOrThrow({
      where: { id: companyOf(res) },
      select: PROFILE,
    });
    res.json({ profile });
  });

  r.put('/company-profile', requireRole('ADMIN'), async (req, res) => {
    const body = parse(ProfileBody, req.body);
    // Празен низ = няма стойност.
    const data = Object.fromEntries(
      Object.entries(body).map(([k, v]) => [k, v === '' ? null : v]),
    ) as typeof body;
    const companyId = companyOf(res);
    const profile = await deps.db.$transaction(async (tx) => {
      // Едновременно включване на Presenze не вижда стария контакт: заключването на настройките е общо.
      await lockPayrollSettings(tx, companyId);
      const saved = await tx.company.update({ where: { id: companyId }, data, select: PROFILE });
      // Имейлът или PEC-ът може да е единственият контакт за правата в информацията за Presenze (инв. 91).
      await requireInfoContact(tx, companyId, await loadPayrollSettings(tx, companyId));
      await audit(tx, {
        companyId,
        action: 'company.profile',
        entity: 'Company',
        entityId: companyId,
        actorUserId: officeOf(res).userId,
        meta: { fields: Object.keys(data) },
      });
      return saved;
    });
    res.json({ profile });
  });

  r.get('/stops/:id/consignment.pdf', requireRole('VIEWER'), async (req, res) => {
    assertFiles(res);
    const companyId = companyOf(res);
    const stop = await deps.db.stop.findFirst({
      where: { id: uuidParam(req), companyId },
      select: { id: true, tripId: true, kind: true },
    });
    if (!stop) throw notFound();
    if (stop.kind !== 'DELIVERY') throw conflict('NOT_DELIVERY');
    const trip = await loadTrip(deps.db, companyId, stop.tripId);
    if (!trip) throw notFound();
    const c = buildConsignment(tripDataOf(trip), carrierOf(trip), stop.id);
    if (!c) throw notFound();
    const sigOf = (id: string | null) => trip.stops.find((s) => s.id === id)?.attachments[0];
    const pdf = await consignmentPdf(
      c,
      {
        sender: await signatureImage(deps.config, sigOf(c.pickupStopId)),
        consignee: await signatureImage(deps.config, sigOf(c.stopId)),
      },
      new Date(),
    );
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader(
      'Content-Disposition',
      `inline; filename="lettera-di-vettura-${c.reference.replace(/[^\w.-]+/g, '_')}.pdf"`,
    );
    res.type('application/pdf').send(pdf);
  });

  r.get('/trips/:id/consignments.json', requireRole('VIEWER'), async (req, res) => {
    const companyId = companyOf(res);
    const trip = await loadTrip(deps.db, companyId, uuidParam(req));
    if (!trip) throw notFound();
    const sig = (id: string | null) => {
      const a = trip.stops.find((s) => s.id === id)?.attachments[0];
      return a ? { at: a.createdAt.toISOString(), sha256: a.sha256 } : null;
    };
    const consignments = trip.stops
      .map((s) => buildConsignment(tripDataOf(trip), carrierOf(trip), s.id))
      .filter((c) => c !== null)
      .map((c) => ({
        ...c,
        cashOnDelivery:
          c.cashOnDelivery === null ? null : { amountCents: c.cashOnDelivery, currency: 'EUR' },
        signatures: { sender: sig(c.pickupStopId), consignee: sig(c.stopId) },
      }));
    const date = trip.date.toISOString().slice(0, 10);
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="rotta-${date}-${trip.id.slice(0, 8)}.json"`,
    );
    res.json({
      schema: 'rotta.consignments/1',
      notice: EFTI_NOTICE,
      generatedAt: new Date().toISOString(),
      trip: { id: trip.id, reference: trip.reference, date },
      consignments,
    });
  });

  return r;
}
