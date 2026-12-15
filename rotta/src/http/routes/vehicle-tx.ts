import express, { Router } from 'express';
import { z } from 'zod';
import { parseCsvLines } from '../../domain/csv-import.js';
import { TX_KINDS, mapTxRows, txColumnsFromParam } from '../../domain/vehicle-tx.js';
import { dbDate, isoDate } from '../../domain/worktime/time.js';
import { moduleOn } from '../../services/modules.js';
import {
  checkTxImport,
  deleteTxImport,
  listTxImports,
  runTxImport,
  txContext,
} from '../../services/vehicle-tx.js';
import { badRequest, parse, uuidParam } from '../errors.js';
import { companyOf, officeOf, requireRole } from '../guards.js';
import { nowOf, type AppDeps } from '../deps.js';

/**
 * Картите за гориво и пътните такси (SPEC инв. 103): внос от CSV до 2 MB (`?dryRun=1` само проверява), списъкът на
 * вносовете и отмяната им, транзакциите по камион и период. MANAGER+; вносът и транзакциите — само с включен модул
 * „FUEL_TOLL“, списъкът на вносовете и отмяната — и при изключен.
 */

const ImportQuery = z.strictObject({
  kind: z.enum(TX_KINDS),
  dryRun: z.literal('1').optional(),
  columns: z.string().max(2000).optional(),
});
const day = z.iso.date();
const ListQuery = z
  .strictObject({
    vehicleId: z.uuid().optional(),
    kind: z.enum(TX_KINDS).optional(),
    from: day,
    to: day,
  })
  .refine((q) => q.from <= q.to, { path: ['to'] });
const MAX_RANGE_DAYS = 366;
const MAX_TX = 5000;

export function vehicleTxRoutes(deps: AppDeps): Router {
  const r = Router();
  const manager = requireRole('MANAGER');
  const on = moduleOn(deps, 'FUEL_TOLL');
  const text = express.text({ type: () => true, limit: '2mb' });

  r.post('/vehicle-tx/import', manager, on, text, async (req, res) => {
    const q = parse(ImportQuery, req.query);
    if (typeof req.body !== 'string' || !req.body.trim()) throw badRequest('EMPTY_BODY');
    const { rows, lines } = parseCsvLines(req.body);
    let override: (string | null)[] | undefined;
    if (q.columns !== undefined) {
      const columns = txColumnsFromParam(q.kind, q.columns, rows[0]?.length ?? 0);
      if (!columns) throw badRequest('BAD_COLUMNS');
      override = columns;
    }
    const companyId = companyOf(res);
    const ctx = await txContext(deps.db, companyId, nowOf(deps));
    const mapping = mapTxRows(q.kind, rows, ctx, override, lines);
    if (q.dryRun) {
      res.json(await checkTxImport(deps.db, companyId, mapping));
      return;
    }
    const out = await runTxImport(deps.db, companyId, q.kind, mapping, officeOf(res).userId);
    res.status(201).json(out);
  });

  // Списъкът и отмяната — и при изключен модул: внесеното се вижда и се изтрива без ново включване.
  r.get('/vehicle-tx/imports', manager, async (_req, res) => {
    res.json({ imports: await listTxImports(deps.db, companyOf(res)) });
  });

  r.delete('/vehicle-tx/imports/:id', manager, async (req, res) => {
    await deleteTxImport(deps.db, companyOf(res), uuidParam(req), officeOf(res).userId);
    res.json({ ok: true });
  });

  r.get('/vehicle-tx', manager, on, async (req, res) => {
    const q = parse(ListQuery, req.query);
    const from = dbDate(q.from);
    const to = dbDate(q.to);
    if ((to.getTime() - from.getTime()) / 86_400_000 > MAX_RANGE_DAYS) throw badRequest('RANGE');
    const rows = await deps.db.vehicleTx.findMany({
      where: {
        companyId: companyOf(res),
        day: { gte: from, lte: to },
        ...(q.vehicleId ? { vehicleId: q.vehicleId } : {}),
        ...(q.kind ? { kind: q.kind } : {}),
      },
      orderBy: [{ at: 'desc' }, { id: 'asc' }],
      take: MAX_TX + 1,
      select: {
        id: true,
        importId: true,
        kind: true,
        at: true,
        day: true,
        ml: true,
        product: true,
        netCents: true,
        vatCents: true,
        country: true,
        station: true,
        cardLast4: true,
        docNumber: true,
        entry: true,
        exit: true,
        tollClass: true,
        vehicle: { select: { id: true, plate: true } },
      },
    });
    res.json({
      tx: rows.slice(0, MAX_TX).map((t) => ({ ...t, day: isoDate(t.day) })),
      truncated: rows.length > MAX_TX,
    });
  });

  return r;
}
