import { Router } from 'express';
import { z } from 'zod';
import { anteprimaAvvolgimento } from '../argano/anteprima.js';
import { requireCapability } from '../auth/guards.js';
import { anteprimaLimiter } from '../http/limits.js';
import type { Translator } from '../i18n.js';

/**
 * Ъгълът на обхват, докато се пише във формата на изчислението за аргано (на карта и без карта): полетата
 * от адреса → резултатът, готов за показване (`argano/anteprima.ts`). Формулата остава на сървъра
 * (клиентът: „la formula non la renderei visibile“). За който пише карти; без база, без запис.
 * Закача се преди `/calcolo-argano/:id` (accesso.ts).
 */
export const calcoloAnteprimaRouter: Router = Router();

const CAMPI = [
  'macchina',
  'diametroPuleggia',
  'avvolgimentoA',
  'avvolgimentoCalata',
  'avvolgimentoD2',
  'diametroRinvio',
  'fune',
  'altroD',
  'funiDiametro',
] as const;

const querySchema = z.object(
  Object.fromEntries(CAMPI.map((c) => [c, z.string().max(40).optional()])) as Record<
    (typeof CAMPI)[number],
    z.ZodOptional<z.ZodString>
  >,
);

calcoloAnteprimaRouter.get(
  '/calcolo-argano/avvolgimento.json',
  requireCapability('schede:write'),
  anteprimaLimiter,
  (req, res) => {
    const query = querySchema.safeParse(req.query);
    res.set('Cache-Control', 'no-store');
    if (!query.success) {
      res.status(422).json({ errore: 'query' });
      return;
    }
    res.json(anteprimaAvvolgimento(query.data, res.locals.t as Translator));
  },
);
