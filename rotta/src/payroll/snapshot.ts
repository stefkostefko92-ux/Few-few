import { z } from 'zod';
import { TRASFERTA_BANDS, TRASFERTA_WARNINGS } from '../domain/worktime/trasferta.js';
import { DAY_SOURCES, WARNINGS } from '../domain/worktime/types.js';

/** Снимката на затворения месец (SPEC инв. 91): схемата е единствената истина за четенето ѝ. */

const TrasfertaDaySchema = z.object({
  date: z.string(),
  awayMin: z.number(),
  abroadMin: z.number().nullable(),
  countries: z.array(z.string()),
  overnight: z.boolean(),
  continues: z.boolean(),
  band: z.enum(TRASFERTA_BANDS).nullable(),
  amountCents: z.number().nullable(),
  amountSource: z.enum(['CCNL', 'COMPANY']).nullable().default(null),
  verify: z.boolean().default(false),
  regime: z.string(),
  mealProvided: z.boolean(),
  lodgingProvided: z.boolean(),
  mealAtBase: z.boolean(),
  corrected: z.boolean(),
  warnings: z.array(z.enum(TRASFERTA_WARNINGS)),
});

const DayRowSchema = z.object({
  date: z.string(),
  source: z.enum(DAY_SOURCES).nullable(),
  drivingMin: z.number(),
  otherWorkMin: z.number(),
  availableMin: z.number(),
  breakMin: z.number(),
  adjustWorkMin: z.number(),
  adjustAvailableMin: z.number(),
  workMin: z.number(),
  ordinaryMin: z.number(),
  overtimeMin: z.number(),
  nightMin: z.number(),
  holidayMin: z.number(),
  sundayMin: z.number(),
  // Снимките отпреди отсъствията (SPEC инв. 92): нула минути.
  absenceMin: z.number().default(0),
  holiday: z.boolean(),
  warnings: z.array(z.enum(WARNINGS)),
});

const SnapshotSchema = z.object({
  schema: z.literal(1),
  month: z.string(),
  version: z.number().int(),
  closedAt: z.string(),
  driver: z.object({
    id: z.string(),
    firstName: z.string(),
    lastName: z.string(),
    payrollCode: z.string().nullable(),
  }),
  config: z.record(z.string(), z.unknown()),
  // Командировките (SPEC инв. 93) — само когато модулът е бил включен при затварянето.
  trasferte: z.array(TrasfertaDaySchema).optional(),
  result: z.object({
    month: z.string(),
    days: z.array(DayRowSchema),
    weeks: z.array(
      z.object({
        monday: z.string(),
        workMin: z.number(),
        // Снимките отпреди полето: без часове при друг работодател.
        otherMin: z.number().default(0),
        warnings: z.array(z.enum(WARNINGS)),
      }),
    ),
    totals: z.object({
      drivingMin: z.number(),
      otherWorkMin: z.number(),
      availableMin: z.number(),
      breakMin: z.number(),
      workMin: z.number(),
      ordinaryMin: z.number(),
      overtimeMin: z.number(),
      nightMin: z.number(),
      holidayMin: z.number(),
      sundayMin: z.number(),
      absenceMin: z.number().default(0),
    }),
    warnings: z.array(z.enum(WARNINGS)),
    absences: z
      .array(z.object({ id: z.string(), date: z.string(), minutes: z.number() }))
      .default([]),
  }),
});
export type Snapshot = z.infer<typeof SnapshotSchema>;

export function parseSnapshot(json: string): Snapshot {
  return SnapshotSchema.parse(JSON.parse(json));
}

/** Снимката на текущата версия на месеца; по-старите версии остават в историята. */
export const currentClose = <C extends { version: number }>(m: {
  version: number;
  closes: C[];
}): C | undefined => m.closes.find((c) => c.version === m.version);
