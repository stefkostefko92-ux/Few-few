import { z } from 'zod';

/**
 * Схемите на палетите и ADR без зависимости (SPEC инв. 100, 101): trip-schemas ги ползва, а модулите с
 * куките — също, без кръгов импорт през queries.
 */

export const PALLET_TYPES = ['EPAL', 'EUR_UIC', 'OTHER'] as const;
export type PalletType = (typeof PALLET_TYPES)[number];
export const PALLET_TERMS = ['EXCHANGE', 'SOLD', 'FREE'] as const;
export type PalletTerms = (typeof PALLET_TERMS)[number];
export const VALUED_TYPES = ['EPAL', 'EUR_UIC'] as const;

/** Полетата на спирката (по избор) — в курса и в commessa-та. */
export const PalletStopFields = {
  palletType: z.enum(PALLET_TYPES).nullable().optional(),
  palletTypeName: z.string().nullable().optional(),
  palletCount: z.number().nullable().optional(),
  palletQuality: z.string().nullable().optional(),
  palletTerms: z.enum(PALLET_TERMS).nullable().optional(),
};

export const ADR_WARNINGS = ['ADR_DRIVER_CERT', 'ADR_VEHICLE_CERT', 'ADR_CHECKS'] as const;
export const AdrBlock = z.object({
  warnings: z.array(z.enum(ADR_WARNINGS)),
  check: z.object({
    document: z.boolean(),
    instructions: z.boolean(),
    equipment: z.boolean(),
    at: z.string().nullable(),
  }),
});
export type AdrBlock = z.infer<typeof AdrBlock>;
export type AdrChecks = Pick<AdrBlock['check'], 'document' | 'instructions' | 'equipment'>;
