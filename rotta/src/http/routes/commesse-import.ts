import express, { Router } from 'express';
import { romeYear } from '../../domain/commessa.js';
import { mapRows, parseCsvLines, type ImportError } from '../../domain/csv-import.js';
import { audit } from '../../services/audit.js';
import { commessaStopRows as stopRows, reserveNumbers } from '../../services/commesse.js';
import { customerIndex, importCommesse } from '../../services/order-import.js';
import { badRequest, HttpError } from '../errors.js';
import { companyOf, officeOf, requireRole } from '../guards.js';
import { nowOf, type AppDeps } from '../deps.js';
import { commesseChanged } from './commesse.js';

/**
 * Вносът на commesse от CSV (SPEC инв. 84, правилата на инв. 74): същият шаблон и парсер като курсовете,
 * всичко или нищо, `?dryRun=1` само проверява.
 */
export function commesseImportRoutes(deps: AppDeps): Router {
  const r = Router();
  const text = express.text({ type: () => true, limit: '1mb' });
  const changed = (companyId: string): void => commesseChanged(deps, companyId);

  r.post('/commesse/import', requireRole('DISPATCHER'), text, async (req, res) => {
    if (typeof req.body !== 'string' || !req.body.trim()) throw badRequest('EMPTY_BODY');
    const dryRun = req.query.dryRun === '1';
    const companyId = companyOf(res);
    const csv = parseCsvLines(req.body);
    const parsed = mapRows(csv.rows, csv.lines);
    const customers = await deps.db.customer.findMany({
      where: { companyId },
      select: { id: true, name: true },
    });
    const { commesse, errors } = importCommesse(parsed.trips, customerIndex(customers));
    const sorted: ImportError[] = [...parsed.errors, ...errors]
      .sort((a, b) => a.line - b.line)
      .slice(0, 200);
    const stopCount = commesse.reduce((n, c) => n + c.stops.length, 0);

    if (dryRun) {
      res.json({
        dryRun: true,
        commesse: sorted.length ? 0 : commesse.length,
        stops: sorted.length ? 0 : stopCount,
        errors: sorted,
        preview: sorted.length
          ? []
          : commesse.slice(0, 20).map((c) => ({
              loadDate: c.loadDate,
              reference: c.reference,
              customerName: c.customerName,
              priceCents: c.priceCents,
              stops: c.stops.length,
            })),
      });
      return;
    }
    if (sorted.length) throw new HttpError(422, 'IMPORT_ERRORS', { errors: sorted });

    const year = romeYear(nowOf(deps));
    await deps.db.$transaction(
      async (tx) => {
        let number = await reserveNumbers(tx, companyId, year, commesse.length);
        for (const c of commesse) {
          if (!c.customerId) throw badRequest('IMPORT_ERRORS');
          await tx.commessa.create({
            data: {
              companyId,
              customerId: c.customerId,
              number: number++,
              year,
              reference: c.reference,
              loadDate: new Date(`${c.loadDate}T00:00:00Z`),
              priceCents: c.priceCents,
              createdById: officeOf(res).userId,
              stops: { create: stopRows(companyId, c.stops) },
            },
            select: { id: true },
          });
        }
        await audit(tx, {
          companyId,
          action: 'commessa.import',
          entity: 'Commessa',
          actorUserId: officeOf(res).userId,
          meta: { commesse: commesse.length, stops: stopCount },
        });
      },
      { timeout: 60_000 },
    );
    changed(companyId);
    res.status(201).json({ commesse: commesse.length, stops: stopCount });
  });

  return r;
}
