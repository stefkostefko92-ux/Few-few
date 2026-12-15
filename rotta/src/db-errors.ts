import { Prisma } from '@prisma/client';

/** Уникалното ограничение в базата (Prisma P2002): паралелен или повторен запис със същия ключ. */
export const isUniqueViolation = (e: unknown): boolean =>
  e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002';
