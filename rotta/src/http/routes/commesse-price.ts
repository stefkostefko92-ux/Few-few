import { Router } from 'express';
import { z } from 'zod';
import { audit } from '../../services/audit.js';
import { mapLimit } from '../../services/limit.js';
import {
  isoDay,
  loadTariffs,
  priceStops,
  quoteStopOf,
  type PricedQuote,
} from '../../services/tariffs.js';
import { parse } from '../errors.js';
import { companyOf, officeOf, requireRole } from '../guards.js';
import { settingsOf, type AppDeps } from '../deps.js';
import { commesseChanged } from './commesse.js';

/**
 * „Applica tariffa“ (SPEC инв. 98): цена от тарифата само на отворена commessa без цена и извън курс. Записът е
 * условен (`version`, без цена, без курс, OPEN) — паралелна промяна печели и commessa-та се връща като `CHANGED`.
 * Чужда или липсваща commessa е еднакво `NOT_FOUND`.
 */

const PriceBody = z.strictObject({ ids: z.array(z.uuid()).min(1).max(200) });

/** Общият срок за OSRM в една заявка: след него km са неизвестни (`KM_UNKNOWN`), не чакаме. */
export const PRICE_ROUTING_MS = 20_000;
/** Заявки към OSRM наведнъж. */
const ROUTING_PARALLEL = 4;

type Result = { id: string; priceCents: number; tariffId: string } | { id: string; error: string };

export function commessePriceRoutes(deps: AppDeps): Router {
  const r = Router();

  r.post('/commesse/price', requireRole('DISPATCHER'), async (req, res) => {
    const companyId = companyOf(res);
    const actorUserId = officeOf(res).userId;
    const ids = [...new Set(parse(PriceBody, req.body).ids)];
    const rows = await deps.db.commessa.findMany({
      where: { companyId, id: { in: ids } },
      include: { stops: { orderBy: { seq: 'asc' } } },
    });
    const byId = new Map(rows.map((c) => [c.id, c]));
    const tariffs = await loadTariffs(
      deps.db,
      companyId,
      rows.map((c) => c.customerId),
    );
    const osrmUrl = (await settingsOf(deps).routing()).osrmUrl;
    const deadline = AbortSignal.timeout(PRICE_ROUTING_MS);
    // Първо сметките (OSRM само при нужда, до 4 наведнъж, с общ срок), после записите един по един.
    const quotes = await mapLimit(
      ids,
      ROUTING_PARALLEL,
      async (id): Promise<Result | PricedQuote> => {
        const c = byId.get(id);
        if (!c) return { id, error: 'NOT_FOUND' };
        const blocked =
          c.status === 'CANCELLED'
            ? 'CANCELLED'
            : c.tripId
              ? 'IN_TRIP'
              : c.priceCents !== null
                ? 'HAS_PRICE'
                : null;
        if (blocked) return { id, error: blocked };
        return priceStops(
          tariffs,
          osrmUrl,
          { customerId: c.customerId, date: isoDay(c.loadDate), stops: c.stops.map(quoteStopOf) },
          deadline,
        );
      },
    );
    const results: Result[] = [];
    let priced = 0;
    for (const [i, id] of ids.entries()) {
      const c = byId.get(id);
      const quote = quotes[i]!;
      if ('id' in quote) {
        results.push(quote);
        continue;
      }
      if (!c) continue;
      if (!quote.ok) {
        results.push({ id, error: quote.error });
        continue;
      }
      const done = await deps.db.$transaction(async (tx) => {
        const set = await tx.commessa.updateMany({
          where: {
            id,
            companyId,
            version: c.version,
            priceCents: null,
            tripId: null,
            status: 'OPEN',
          },
          data: { priceCents: quote.totalCents, version: { increment: 1 } },
        });
        if (set.count === 0) return false;
        await audit(tx, {
          companyId,
          action: 'commessa.price.tariff',
          entity: 'Commessa',
          entityId: id,
          actorUserId,
          meta: { tariffId: quote.tariff.id, ruleSeq: quote.ruleSeq },
        });
        return true;
      });
      if (!done) {
        results.push({ id, error: 'CHANGED' });
        continue;
      }
      priced++;
      results.push({ id, priceCents: quote.totalCents, tariffId: quote.tariff.id });
    }
    if (priced > 0) commesseChanged(deps, companyId);
    res.json({ results });
  });

  return r;
}
