import { z } from 'zod';
import { centsSchema } from '../../domain/money.js';
import { optText } from '../../domain/registry-schemas.js';
import { MAX_LOADING_DM, STOP_NEEDS, normalizeNeeds } from '../../domain/stop-needs.js';
import { MAX_PALLETS, PALLET_TERMS, PALLET_TYPES } from '../../domain/pallets.js';
import { conflict, notFound } from '../errors.js';
import type { Tx } from '../deps.js';

/** Схемите и проверките на курса и спирките — общи за промяната по полета и за записа наведнъж (инв. 55). */

export const dateOnly = z.iso.date().transform((d) => new Date(`${d}T00:00:00Z`));
const instant = z.iso.datetime({ offset: true }).transform((d) => new Date(d));

/** Полетата за планиране — пише ги само офисът (SPEC инв. 11). „collectedCents“ не е тук. */
export const StopFields = {
  seq: z.number().int().min(1).max(500).optional(),
  kind: z.enum(['PICKUP', 'DELIVERY']),
  customerId: z.uuid().nullable().optional(),
  name: z.string().trim().min(1).max(200),
  address: z.string().trim().min(1).max(300),
  city: optText(120),
  postalCode: optText(16),
  province: optText(8),
  country: z.string().trim().length(2).toUpperCase().optional(),
  lat: z.number().min(-90).max(90).nullable().optional(),
  lng: z.number().min(-180).max(180).nullable().optional(),
  windowFrom: instant.nullable().optional(),
  windowTo: instant.nullable().optional(),
  requiredAt: instant.nullable().optional(),
  notes: optText(1000),
  consignorName: optText(200),
  consigneeName: optText(200),
  goodsDescription: optText(500),
  packageCount: z.number().int().min(0).max(100_000).nullable().optional(),
  grossWeightGrams: z.number().int().min(0).max(100_000_000).nullable().optional(),
  consignorAddress: optText(300),
  packaging: optText(120),
  marks: optText(300),
  dangerousGoods: optText(300),
  expectedCents: centsSchema.nullable().optional(),
  /** Caratteristiche и метрите от пода в десети (SPEC инв. 86). */
  needs: z.array(z.enum(STOP_NEEDS)).max(20).transform(normalizeNeeds).optional(),
  loadingDm: z.number().int().min(1).max(MAX_LOADING_DM).nullable().optional(),
  /** Палетите за размяна (SPEC инв. 100); `palletsReturned` е отделно (`PUT /stops/:id/pallets`). */
  palletType: z.enum(PALLET_TYPES).nullable().optional(),
  /** OTHER иска име: празното не е име (ревюто от 06.12.2026). */
  palletTypeName: z.string().trim().min(1).max(40).nullable().optional(),
  palletCount: z.number().int().min(1).max(MAX_PALLETS).nullable().optional(),
  palletQuality: optText(40),
  palletTerms: z.enum(PALLET_TERMS).nullable().optional(),
};

export interface PalletFields {
  palletType?: string | null;
  palletTypeName?: string | null;
  palletCount?: number | null;
  palletQuality?: string | null;
  palletTerms?: string | null;
}

/** Видът и броят — заедно; OTHER иска име, другите — не; условието и класът — само с вид (като CHECK). */
export function palletsValid(p: PalletFields): boolean {
  const type = p.palletType ?? null;
  if ((type === null) !== (p.palletCount == null)) return false;
  if ((type === 'OTHER') !== (p.palletTypeName != null)) return false;
  return type !== null || (p.palletTerms == null && p.palletQuality == null);
}

/** Размяна по подразбиране, когато има палети, а условието не е казано. */
export const withPalletTerms = <T extends PalletFields>(s: T): T =>
  s.palletType && !s.palletTerms ? { ...s, palletTerms: 'EXCHANGE' } : s;

export const StopBody = z
  .strictObject(StopFields)
  .refine(palletsValid, { message: 'PALLETS', path: ['palletType'] })
  .transform(withPalletTerms);
export const StopPatch = z.strictObject(StopFields).partial();

/** Началото по план — минутата от деня, Europe/Rome (SPEC инв. 85; CHECK в базата). */
export const startMinute = z.number().int().min(0).max(1439).nullable();

export const TripFields = {
  date: dateOnly,
  startMinute: startMinute.optional(),
  reference: optText(64),
  driverId: z.uuid().nullable().optional(),
  vehicleId: z.uuid().nullable().optional(),
  trailerId: z.uuid().nullable().optional(),
  notes: optText(1000),
  /** Възложителят и цената без ДДС (SPEC инв. 71). */
  customerId: z.uuid().nullable().optional(),
  priceCents: centsSchema.nullable().optional(),
  /** „Rientro in sede“ накрая (SPEC инв. 89): флаг, не вид на спирка — само сървърът пише `RETURN`. */
  returnToBase: z.boolean().optional(),
};
export const TripBody = z.strictObject({
  ...TripFields,
  stops: z.array(StopBody).max(200).optional(),
  /** Commesse, чиито спирки влизат след ръчните (SPEC инв. 84): 1–50 различни. */
  commessaIds: z
    .array(z.uuid())
    .min(1)
    .max(50)
    .refine((ids) => new Set(ids).size === ids.length, { message: 'DUPLICATE' })
    .optional(),
});
export const TripPatch = z
  .strictObject({
    ...TripFields,
    status: z.enum(['PLANNED', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED']),
  })
  .partial();

/** Период за планирането: до 31 дни (SPEC инв. 48). */
export const RangeQuery = z
  .object({ from: z.iso.date(), to: z.iso.date() })
  .refine((q) => q.from <= q.to && Date.parse(q.to) - Date.parse(q.from) <= 30 * 86_400_000);

/** Всяко id от входа трябва да е на същата фирма — иначе 404 (инв. 1). */
export async function assertOwned(
  tx: Tx,
  companyId: string,
  refs: {
    driverId?: string | null;
    vehicleId?: string | null;
    trailerId?: string | null;
    customerId?: string | null;
  },
): Promise<void> {
  await assertCustomer(tx, companyId, refs.customerId);
  if (refs.driverId && !(await tx.driver.findFirst({ where: { id: refs.driverId, companyId } }))) {
    throw notFound();
  }
  if (
    refs.vehicleId &&
    !(await tx.vehicle.findFirst({ where: { id: refs.vehicleId, companyId } }))
  ) {
    throw notFound();
  }
  if (
    refs.trailerId &&
    !(await tx.trailer.findFirst({ where: { id: refs.trailerId, companyId } }))
  ) {
    throw notFound();
  }
}

export async function assertCustomer(
  tx: Tx,
  companyId: string,
  customerId?: string | null,
): Promise<void> {
  if (customerId && !(await tx.customer.findFirst({ where: { id: customerId, companyId } }))) {
    throw notFound();
  }
}

export const tripInclude = {
  stops: {
    orderBy: { seq: 'asc' as const },
    include: {
      parcels: true,
      attachments: { select: { id: true, kind: true, createdAt: true, sizeBytes: true } },
      commessa: { select: { id: true, number: true, year: true, reference: true } },
    },
  },
  /** Commesse в курса (SPEC инв. 84) — за редактора; цената и клиентът са за офиса, не за телефона. */
  commesse: {
    select: {
      id: true,
      number: true,
      year: true,
      reference: true,
      priceCents: true,
      customer: { select: { id: true, name: true } },
    },
    orderBy: [{ year: 'asc' as const }, { number: 'asc' as const }],
  },
  driver: { select: { id: true, firstName: true, lastName: true } },
  vehicle: { select: { id: true, plate: true } },
  trailer: { select: { id: true, plate: true } },
  customer: { select: { id: true, name: true } },
};

/** Курс, който вече не е PLANNED, не сменя деня и шофьора (инв. 55): сесията и доказателствата са на стария. */
export function assertPlanned(
  before: { status: string; date: Date; driverId: string | null },
  patch: { date?: Date; driverId?: string | null },
): void {
  if (before.status === 'PLANNED') return;
  const moved = patch.date !== undefined && patch.date.getTime() !== before.date.getTime();
  const reassigned = patch.driverId !== undefined && patch.driverId !== before.driverId;
  if (moved || reassigned) throw conflict('TRIP_STARTED');
}
