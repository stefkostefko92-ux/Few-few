import express, { Router } from 'express';
import { mapRows, parseCsvLines, type ImportError } from '../../domain/csv-import.js';
import { centsSchema } from '../../domain/money.js';
import { placeData, scheduleRouting } from '../../routing/jobs.js';
import { audit } from '../../services/audit.js';
import { badRequest, HttpError } from '../errors.js';
import { companyOf, officeOf, requireRole } from '../guards.js';
import { eventsOf, settingsOf, type AppDeps } from '../deps.js';
import { StopBody } from './trip-schema.js';

/**
 * Вносът на поръчки от CSV (SPEC инв. 74): DISPATCHER+, до 1 MB и 500 реда. `?dryRun=1` само проверява;
 * иначе всичко или нищо в една транзакция. Клиентът се намира по име (без значение от главните букви).
 */
export function tripImportRoutes(deps: AppDeps): Router {
  const r = Router();
  const text = express.text({ type: () => true, limit: '1mb' });

  r.post('/trips/import', requireRole('DISPATCHER'), text, async (req, res) => {
    if (typeof req.body !== 'string' || !req.body.trim()) throw badRequest('EMPTY_BODY');
    const dryRun = req.query.dryRun === '1';
    const companyId = companyOf(res);
    const csv = parseCsvLines(req.body);
    const { trips, errors } = mapRows(csv.rows, csv.lines);

    const customers = await deps.db.customer.findMany({
      where: { companyId },
      select: { id: true, name: true },
    });
    const byName = new Map(customers.map((c) => [c.name.trim().toLowerCase(), c.id]));
    const ready = trips.map((t) => {
      const customerId = t.customerName ? byName.get(t.customerName.toLowerCase()) : undefined;
      if (t.customerName && !customerId) {
        errors.push({ line: t.line, field: 'cliente', code: 'CUSTOMER_NOT_FOUND' });
      }
      if (t.priceCents !== null && !centsSchema.safeParse(t.priceCents).success) {
        errors.push({ line: t.line, field: 'prezzo', code: 'AMOUNT' });
      }
      const stops = t.stops.map((s, i) => {
        const p = StopBody.safeParse({ ...s, seq: i + 1 });
        if (!p.success) {
          for (const issue of p.error.issues) {
            errors.push({ line: t.line, field: issue.path.join('.'), code: 'INVALID' });
          }
        }
        return p.success ? p.data : null;
      });
      return { ...t, customerId: customerId ?? null, stops };
    });
    const sorted: ImportError[] = errors.sort((a, b) => a.line - b.line).slice(0, 200);
    const stopCount = ready.reduce((n, t) => n + t.stops.length, 0);

    if (dryRun) {
      res.json({
        dryRun: true,
        trips: sorted.length ? 0 : ready.length,
        stops: sorted.length ? 0 : stopCount,
        errors: sorted,
        preview: sorted.length
          ? []
          : ready.slice(0, 20).map((t) => ({
              date: t.date,
              reference: t.reference,
              customerName: t.customerName,
              priceCents: t.priceCents,
              stops: t.stops.length,
            })),
      });
      return;
    }
    if (sorted.length) throw new HttpError(422, 'IMPORT_ERRORS', { errors: sorted });

    const routing = await settingsOf(deps).routing();
    const ids = await deps.db.$transaction(
      async (tx) => {
        const out: string[] = [];
        for (const t of ready) {
          const trip = await tx.trip.create({
            data: {
              companyId,
              date: new Date(`${t.date}T00:00:00Z`),
              reference: t.reference,
              customerId: t.customerId,
              priceCents: t.priceCents,
              stops: {
                create: t.stops.flatMap((s, i) =>
                  s ? [{ ...s, ...placeData(s), seq: s.seq ?? i + 1, companyId }] : [],
                ),
              },
            },
            select: { id: true },
          });
          await scheduleRouting(tx, routing, trip.id);
          out.push(trip.id);
        }
        await audit(tx, {
          companyId,
          action: 'trip.import',
          entity: 'Trip',
          actorUserId: officeOf(res).userId,
          meta: { trips: out.length, stops: stopCount },
        });
        return out;
      },
      { timeout: 60_000 },
    );
    for (const id of ids) eventsOf(deps).emit(companyId, { type: 'trip', tripId: id });
    res.status(201).json({ trips: ids.length, stops: stopCount });
  });

  return r;
}
