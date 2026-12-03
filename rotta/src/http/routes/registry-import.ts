import express, { Router } from 'express';
import { z } from 'zod';
import { parseCsvLines } from '../../domain/csv-import.js';
import {
  REGISTRY_KINDS,
  columnsFromParam,
  mapRegistryRows,
  type RegistryKind,
} from '../../domain/registry-import.js';
import { checkRegistryImport, runRegistryImport } from '../../services/registry-import.js';
import { badRequest, parse } from '../errors.js';
import { companyOf, officeOf, requireRole } from '../guards.js';
import { nowOf, type AppDeps } from '../deps.js';

/**
 * Пренасянето от друг софтуер (SPEC инв. 82): `POST /import/:kind`, CSV до 1 MB. Правата са като при ръчното
 * създаване — шофьорите MANAGER и нагоре, останалите DISPATCHER и нагоре. `?dryRun=1` само проверява.
 */
const Query = z.strictObject({
  dryRun: z.literal('1').optional(),
  columns: z.string().max(2000).optional(),
});

const MIN_ROLE: { [K in RegistryKind]: 'MANAGER' | 'DISPATCHER' } = {
  drivers: 'MANAGER',
  vehicles: 'DISPATCHER',
  trailers: 'DISPATCHER',
  customers: 'DISPATCHER',
};

export function registryImportRoutes(deps: AppDeps): Router {
  const r = Router();
  const text = express.text({ type: () => true, limit: '1mb' });

  for (const kind of REGISTRY_KINDS) {
    r.post(`/import/${kind}`, requireRole(MIN_ROLE[kind]), text, async (req, res) => {
      const q = parse(Query, req.query);
      if (typeof req.body !== 'string' || !req.body.trim()) throw badRequest('EMPTY_BODY');
      const { rows, lines } = parseCsvLines(req.body);
      let override: (string | null)[] | undefined;
      if (q.columns !== undefined) {
        const columns = columnsFromParam(kind, q.columns, rows[0]?.length ?? 0);
        if (!columns) throw badRequest('BAD_COLUMNS');
        override = columns;
      }
      const mapping = mapRegistryRows(kind, rows, override, lines);
      const companyId = companyOf(res);
      const now = nowOf(deps);
      if (q.dryRun) {
        res.json(await checkRegistryImport(deps.db, companyId, kind, mapping, now));
        return;
      }
      const out = await runRegistryImport(
        deps.db,
        companyId,
        kind,
        mapping,
        officeOf(res).userId,
        now,
      );
      res.status(201).json(out);
    });
  }

  return r;
}
