import type { AppModule, PrismaClient } from '@prisma/client';
import type { NextFunction, Request, Response } from 'express';
import { conflict } from '../http/errors.js';
import { companyOf } from '../http/guards.js';
import type { AppDeps, Tx } from '../http/deps.js';

/**
 * Модулите, които фирмата включва сама (SPEC инв. 102): без запис в `ModuleConsent` модулът е изключен.
 * Редът тук е редът в `GET /modules`.
 */
export const APP_MODULES = [
  'PALLET_VOUCHERS',
  'FUEL_TOLL',
  'API',
  'SDI',
  'GPS_ETA',
  'AI_ORDERS',
  'TELEMATICS',
] as const satisfies readonly AppModule[];

export const isAppModule = (m: string): m is AppModule =>
  (APP_MODULES as readonly string[]).includes(m);

export async function isModuleOn(
  db: Pick<PrismaClient, 'moduleConsent'>,
  companyId: string,
  module: AppModule,
): Promise<boolean> {
  const row = await db.moduleConsent.findUnique({
    where: { companyId_module: { companyId, module } },
    select: { enabledAt: true },
  });
  return row !== null;
}

/** Пазачът на маршрутите на модула: след проверката на ролята, при изключен модул → 409 `MODULE_OFF`. */
export function moduleOn(deps: AppDeps, module: AppModule) {
  return async (_req: Request, res: Response, next: NextFunction): Promise<void> => {
    if (!(await isModuleOn(deps.db, companyOf(res), module))) throw conflict('MODULE_OFF');
    next();
  };
}

/**
 * В транзакцията на запис: редът на съгласието под споделено заключване. Изключването (DELETE) чака записа, а
 * запис след изключването вижда `MODULE_OFF` — нов ваучер или стойност при изключен модул няма (ревюто от 06.12.2026).
 */
export async function holdModule(tx: Tx, companyId: string, module: AppModule): Promise<void> {
  const rows = await tx.$queryRaw<{ ok: number }[]>`
    SELECT 1 AS "ok" FROM "ModuleConsent"
    WHERE "companyId" = ${companyId}::uuid AND "module" = ${module}::"AppModule" FOR SHARE`;
  if (!rows.length) throw conflict('MODULE_OFF');
}
