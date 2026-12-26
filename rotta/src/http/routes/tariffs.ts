import { Router } from 'express';
import { z } from 'zod';
import { overlaps } from '../../domain/tariff.js';
import { centsSchema } from '../../domain/money.js';
import { STOP_NEEDS } from '../../domain/stop-needs.js';
import { audit } from '../../services/audit.js';
import {
  isoDay,
  loadTariffs,
  priceStops,
  tariffInclude,
  tariffView,
} from '../../services/tariffs.js';
import { badRequest, conflict, notFound, parse, uuidParam } from '../errors.js';
import { companyOf, officeOf, requireRole } from '../guards.js';
import { settingsOf, type AppDeps, type Tx } from '../deps.js';
import { assertCustomer } from './trip-schema.js';

/**
 * Тарифите на фирмата (SPEC инв. 98): четене DISPATCHER+, запис MANAGER+. Сметката е предложение — `quote` не
 * пише нищо; цената на commessa се слага от „Applica tariffa“ (`commesse-price.ts`) или от редактора.
 */

const code = z
  .string()
  .trim()
  .toUpperCase()
  .transform((v) => (v === '' ? null : v))
  .pipe(
    z
      .string()
      .regex(/^[A-Z]{2}$/)
      .nullable(),
  )
  .nullable()
  .optional()
  .transform((v) => v ?? null);
const band = z
  .number()
  .int()
  .min(1)
  .max(100_000)
  .nullable()
  .optional()
  .transform((v) => v ?? null);
const RuleBody = z.strictObject({
  seq: z.number().int().min(1).max(100),
  fromCountry: code,
  fromProvince: code,
  toCountry: code,
  toProvince: code,
  maxKm: band,
  maxKg: band,
  fixedCents: centsSchema.default(0),
  perKmCents: centsSchema.default(0),
  perQuintalCents: centsSchema.default(0),
  perExtraStopCents: centsSchema.default(0),
});
const TariffBody = z.strictObject({
  customerId: z.uuid().nullable().default(null),
  name: z.string().trim().min(1).max(100),
  validFrom: z.iso.date(),
  validTo: z.iso.date().nullable().default(null),
  minCents: centsSchema.nullable().default(null),
  rules: z.array(RuleBody).min(1).max(100),
  surcharges: z
    .array(z.strictObject({ need: z.enum(STOP_NEEDS), cents: centsSchema }))
    .max(STOP_NEEDS.length)
    .default([]),
});
type TariffInput = z.infer<typeof TariffBody>;

const QuoteBody = z.strictObject({
  customerId: z.uuid().nullable().default(null),
  date: z.iso.date(),
  km: z.number().min(0).max(100_000).optional(),
  stops: z
    .array(
      z.strictObject({
        kind: z.enum(['PICKUP', 'DELIVERY', 'RETURN']),
        country: z.string().trim().length(2).toUpperCase().default('IT'),
        province: z
          .string()
          .trim()
          .max(8)
          .nullable()
          .optional()
          .transform((v) => v || null),
        grossWeightGrams: z
          .number()
          .int()
          .min(0)
          .max(100_000_000)
          .nullable()
          .optional()
          .transform((v) => v ?? null),
        needs: z.array(z.enum(STOP_NEEDS)).max(STOP_NEEDS.length).default([]),
        lat: z.number().min(-90).max(90).nullable().optional(),
        lng: z.number().min(-180).max(180).nullable().optional(),
      }),
    )
    .min(1)
    .max(50),
});

const asDate = (d: string) => new Date(`${d}T00:00:00Z`);

/** Правилата, които zod не вижда: датите, повторен ред или надбавка, провинция извън Италия. */
function checkBody(b: TariffInput): void {
  if (b.validTo !== null && b.validTo < b.validFrom) throw badRequest('DATES');
  if (new Set(b.rules.map((r) => r.seq)).size !== b.rules.length) throw badRequest('DUPLICATE_SEQ');
  const italyOnly = (country: string | null, province: string | null) =>
    province === null || country === null || country === 'IT';
  if (
    b.rules.some(
      (r) => !italyOnly(r.fromCountry, r.fromProvince) || !italyOnly(r.toCountry, r.toProvince),
    )
  ) {
    throw badRequest('PROVINCE_ITALY_ONLY');
  }
  if (new Set(b.surcharges.map((s) => s.need)).size !== b.surcharges.length) {
    throw badRequest('DUPLICATE_NEED');
  }
}

/** Заключването на листингите на фирмата до края на транзакцията: записите и триенето вървят един след друг. */
async function lockTariffs(tx: Tx, companyId: string): Promise<void> {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'tariff:' + companyId}))`;
}

/** Под заключване на фирмата: два листинга на един клиент (или два общи) не делят нито един ден. */
async function assertNoOverlap(
  tx: Tx,
  companyId: string,
  b: TariffInput,
  selfId?: string,
): Promise<void> {
  await lockTariffs(tx, companyId);
  const same = await tx.tariff.findMany({
    where: { companyId, customerId: b.customerId, ...(selfId ? { id: { not: selfId } } : {}) },
    select: { validFrom: true, validTo: true },
  });
  const mine = { validFrom: b.validFrom, validTo: b.validTo };
  const clash = same.some((t) =>
    overlaps(mine, {
      validFrom: isoDay(t.validFrom),
      validTo: t.validTo ? isoDay(t.validTo) : null,
    }),
  );
  if (clash) throw conflict('TARIFF_OVERLAP');
}

const tariffData = (b: TariffInput) => ({
  customerId: b.customerId,
  name: b.name,
  validFrom: asDate(b.validFrom),
  validTo: b.validTo ? asDate(b.validTo) : null,
  minCents: b.minCents,
  rules: { create: b.rules },
  surcharges: { create: b.surcharges },
});

/** Одитът носи имената, датите и броя правила — без сумите (SPEC инв. 98). */
const auditMeta = (b: TariffInput) => ({
  name: b.name,
  customerId: b.customerId,
  validFrom: b.validFrom,
  validTo: b.validTo,
  rules: b.rules.length,
  surcharges: b.surcharges.length,
});

export function tariffRoutes(deps: AppDeps): Router {
  const r = Router();
  const READ = requireRole('DISPATCHER');
  const WRITE = requireRole('MANAGER');

  r.get('/tariffs', READ, async (_req, res) => {
    const rows = await deps.db.tariff.findMany({
      where: { companyId: companyOf(res) },
      orderBy: [{ customerId: { sort: 'asc', nulls: 'first' } }, { validFrom: 'desc' }],
      include: tariffInclude,
    });
    res.json({ tariffs: rows.map(tariffView) });
  });

  r.post('/tariffs/quote', READ, async (req, res) => {
    const companyId = companyOf(res);
    const b = parse(QuoteBody, req.body);
    await assertCustomer(deps.db, companyId, b.customerId);
    const tariffs = await loadTariffs(deps.db, companyId, [b.customerId]);
    const osrmUrl = b.km === undefined ? (await settingsOf(deps).routing()).osrmUrl : null;
    res.json({ quote: await priceStops(tariffs, osrmUrl, b) });
  });

  r.post('/tariffs', WRITE, async (req, res) => {
    const companyId = companyOf(res);
    const b = parse(TariffBody, req.body);
    checkBody(b);
    const row = await deps.db.$transaction(async (tx) => {
      await assertCustomer(tx, companyId, b.customerId);
      await assertNoOverlap(tx, companyId, b);
      const created = await tx.tariff.create({
        data: { companyId, ...tariffData(b) },
        include: tariffInclude,
      });
      await audit(tx, {
        companyId,
        action: 'tariff.create',
        entity: 'Tariff',
        entityId: created.id,
        actorUserId: officeOf(res).userId,
        meta: auditMeta(b),
      });
      return created;
    });
    res.status(201).json({ tariff: tariffView(row) });
  });

  r.patch('/tariffs/:id', WRITE, async (req, res) => {
    const companyId = companyOf(res);
    const id = uuidParam(req);
    const b = parse(TariffBody, req.body);
    checkBody(b);
    const row = await deps.db.$transaction(async (tx) => {
      // Първо заключването: паралелно триене не може да мине между проверката и записа.
      await lockTariffs(tx, companyId);
      if (!(await tx.tariff.findFirst({ where: { id, companyId }, select: { id: true } }))) {
        throw notFound();
      }
      await assertCustomer(tx, companyId, b.customerId);
      await assertNoOverlap(tx, companyId, b, id);
      // Правилата и надбавките се сменят изцяло: листингът е един документ.
      await tx.tariffRule.deleteMany({ where: { tariffId: id } });
      await tx.tariffSurcharge.deleteMany({ where: { tariffId: id } });
      const updated = await tx.tariff.update({
        where: { id },
        data: tariffData(b),
        include: tariffInclude,
      });
      await audit(tx, {
        companyId,
        action: 'tariff.update',
        entity: 'Tariff',
        entityId: id,
        actorUserId: officeOf(res).userId,
        meta: auditMeta(b),
      });
      return updated;
    });
    res.json({ tariff: tariffView(row) });
  });

  r.delete('/tariffs/:id', WRITE, async (req, res) => {
    const companyId = companyOf(res);
    const id = uuidParam(req);
    await deps.db.$transaction(async (tx) => {
      await lockTariffs(tx, companyId);
      const old = await tx.tariff.findFirst({
        where: { id, companyId },
        include: { _count: { select: { rules: true, surcharges: true } } },
      });
      if (!old) throw notFound();
      await tx.tariff.delete({ where: { id } });
      // Сложените цени остават: commessa-та пази сумата, не връзка към листинга.
      await audit(tx, {
        companyId,
        action: 'tariff.delete',
        entity: 'Tariff',
        entityId: id,
        actorUserId: officeOf(res).userId,
        meta: {
          name: old.name,
          customerId: old.customerId,
          validFrom: isoDay(old.validFrom),
          validTo: old.validTo ? isoDay(old.validTo) : null,
          rules: old._count.rules,
          surcharges: old._count.surcharges,
        },
      });
    });
    res.status(204).end();
  });

  return r;
}
