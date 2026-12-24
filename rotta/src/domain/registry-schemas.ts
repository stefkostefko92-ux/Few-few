import { z } from 'zod';
import { EURO_CLASSES } from './excise.js';
import { MASS_KG_MAX, MASS_KG_MIN } from './fuel-class.js';
import { isItalianTaxCode, isVatNumber } from './italy.js';

/**
 * Схемите на регистрите — един източник за ръчното създаване (routes/registry, routes/drivers) и за пренасянето
 * от друг софтуер (SPEC инв. 82).
 */
const text = (max: number) => z.string().trim().min(1).max(max);
/** Незадължителен текст: празното и липсващото се пазят като null. Общо за всички форми на сървъра. */
export const optText = (max: number) => z.string().trim().max(max).nullable().optional();

export const DRIVER_LOCALES = ['it', 'bg', 'en', 'ro', 'es-419'] as const;

export const DriverBody = z.strictObject({
  firstName: text(80),
  lastName: text(80),
  phone: optText(32),
  locale: z.enum(DRIVER_LOCALES).optional(),
});

const plate = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z0-9 -]{2,15}$/);

export const VehicleBody = z.strictObject({ plate, description: optText(200) });

/**
 * Камионът носи масата при пълно натоварване — за класа тегло на MIT (SPEC инв. 90) — и класа Евро за справката
 * за акциза (инв. 103); ремаркето — не.
 */
export const TruckBody = VehicleBody.extend({
  massKg: z.number().int().min(MASS_KG_MIN).max(MASS_KG_MAX).nullable().optional(),
  euroClass: z.enum(EURO_CLASSES).nullable().optional(),
});

/** Същото при пренасянето (инв. 82): клетките са текст, подготвен от полетата (registry-fields). */
export const TruckImportBody = VehicleBody.extend({
  massKg: z
    .string()
    .regex(/^\d{1,6}$/)
    .transform(Number)
    .pipe(z.number().int().min(MASS_KG_MIN).max(MASS_KG_MAX))
    .optional(),
  euroClass: z.enum(EURO_CLASSES).optional(),
});

export const CustomerBody = z.strictObject({
  name: text(200),
  vatNumber: optText(32),
  email: z.email().max(254).nullable().optional(),
  phone: optText(32),
  address: optText(300),
  podEmail: z.boolean().optional(),
  // За фактурите (SPEC инв. 71).
  taxCode: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9]{11,16}$/)
    .nullable()
    .optional(),
  sdiCode: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9]{6,7}$/)
    .nullable()
    .optional(),
  pec: z.email().max(254).nullable().optional(),
  postalCode: optText(16),
  city: optText(120),
  province: z.string().trim().toUpperCase().max(8).nullable().optional(),
  country: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z]{2}$/)
    .optional(),
});

/**
 * Контролните знаци на номерата на клиента спрямо държавата му (M24) — грешка при писане се хваща във формата,
 * не в SdI. Отделно от `CustomerBody`, защото при промяна държавата може да е от записа.
 */
export const CustomerIds = z
  .object({
    vatNumber: z.string().nullable().optional(),
    taxCode: z.string().nullable().optional(),
    country: z.string(),
  })
  .superRefine((b, ctx) => {
    if (b.vatNumber && !isVatNumber(b.vatNumber, b.country)) {
      ctx.addIssue({ code: 'custom', path: ['vatNumber'], message: 'invalid' });
    }
    if (b.taxCode && b.country === 'IT' && !isItalianTaxCode(b.taxCode)) {
      ctx.addIssue({ code: 'custom', path: ['taxCode'], message: 'invalid' });
    }
  });
