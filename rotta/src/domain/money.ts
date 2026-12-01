import { z } from 'zod';

/** Таванът на наложения платеж: 50 000 € в евроцентове (SPEC инв. 25; CHECK в базата). */
export const MAX_COD_CENTS = 5_000_000;

/** Пари — само цели евроцентове. Никога float, никога низ. */
export const centsSchema = z.number().int().min(0).max(MAX_COD_CENTS);
