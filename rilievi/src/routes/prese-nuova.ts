import type { Scheda } from '@prisma/client';
import { Router, type Request, type Response } from 'express';
import { principalOf, requireCapability, requireCsrf } from '../auth/guards.js';
import { spansAziende } from '../auth/scope.js';
import { cercaSchede, schedaPerCartello } from '../cartelli/scheda.js';
import { setFlash } from '../http/flash.js';
import { formValuesDalBody, parsePresa, valoriDaScheda } from '../prese/form.js';
import { createPresa } from '../prese/service.js';
import type { FieldErrors } from '../schede/field-parsers.js';
import { highlight, MAX_QUERY_LENGTH } from '../schede/search.js';
import { businessDay } from '../time.js';
import { aziendePerNuovo, fonteSchede, schedaScelta } from './cartelli-nuovo.js';
import { renderPresaForm, type PresaFormView } from './prese.js';

/**
 * Новата „Scheda presa impianto“ — от картата на уредбата или без карта („Nuovo“ в менюто, бутонът на картата).
 * Както при протокола (verbali-nuovo.ts):
 * - `?scheda=<id>`: фактите на картата (адрес, матрикула, номер, табелата, товарът, въжетата, MRL) и днешният
 *   ден; всичко друго — празно за огледа. Листът пази връзката; фирмата е тази на картата.
 * - `?cerca=<думи>`: търсенето на карта; една намерена — направо попълнената форма.
 * - Без нищо — празната форма с днешния ден: уредба без карта.
 * Карта се взима само ако човекът я вижда (`schede:read`) И пише във фирмата ѝ (`interventi:write`); в кошчето — не.
 */
export const preseNuovaRouter: Router = Router();

const write = requireCapability('interventi:write');

preseNuovaRouter.get('/prese/nuova', write, async (req, res) => {
  const { choices, only } = await aziendePerNuovo(req);
  const fonte = fonteSchede(req);
  const puoCercare = fonte.all || fonte.aziendaIds.length > 0;
  const oggi = businessDay();
  const base: PresaFormView = {
    presa: null,
    values: { data: oggi },
    errors: {},
    base: '',
    aziende: choices,
    azienda: '',
    puoCercare,
  };
  const preset = typeof req.query.azienda === 'string' ? req.query.azienda : '';

  if (req.query.scheda !== undefined) {
    const row = puoCercare ? await schedaPerCartello(fonte, req.query.scheda) : null;
    if (!row) return res.redirect(303, '/prese/nuova');
    return renderPresaForm(res, 200, {
      ...base,
      values: valoriDaScheda(row, oggi),
      azienda: row.aziendaId,
      scheda: schedaScelta(row, spansAziende(fonte) ? [...choices, ...(only ? [only] : [])] : []),
    });
  }

  const query = typeof req.query.cerca === 'string' ? req.query.cerca.trim() : '';
  if (query && puoCercare) {
    const found = await cercaSchede(fonte, query.slice(0, MAX_QUERY_LENGTH));
    if (found.total === 1 && found.rows[0])
      return res.redirect(303, `/prese/nuova?scheda=${encodeURIComponent(found.rows[0].id)}`);
    return renderPresaForm(res, 200, {
      ...base,
      azienda: only?.id ?? (choices.some((a) => a.id === preset) ? preset : ''),
      ricerca: {
        query,
        total: found.total,
        rows: found.rows.map((row) => ({
          ...row,
          segmenti: highlight(row.indirizzo, found.tokens),
        })),
      },
    });
  }

  renderPresaForm(res, 200, {
    ...base,
    azienda:
      only?.id ??
      (choices.some((a) => a.id === preset) ? preset : choices.length === 1 ? choices[0]!.id : ''),
  });
});

async function creaDalBody(req: Request, res: Response): Promise<void> {
  const body = req.body as Record<string, unknown>;
  const parsed = parsePresa(body);
  const { choices, only } = await aziendePerNuovo(req);
  const fonte = fonteSchede(req);
  const voluta = typeof body.scheda === 'string' && body.scheda !== '' ? body.scheda : null;
  const scheda = voluta ? await schedaPerCartello(fonte, voluta) : null;
  const tutte = only ? [only] : choices;
  const azienda = scheda
    ? (tutte.find((a) => a.id === scheda.aziendaId) ?? null)
    : (only ?? choices.find((a) => a.id === body.azienda) ?? null);
  const again = (errors: FieldErrors, conScheda: Scheda | null = null) =>
    renderPresaForm(res, 422, {
      presa: null,
      values: formValuesDalBody(body),
      errors,
      base: '',
      aziende: choices,
      azienda:
        conScheda?.aziendaId ?? only?.id ?? (typeof body.azienda === 'string' ? body.azienda : ''),
      scheda: conScheda ? schedaScelta(conScheda, spansAziende(fonte) ? tutte : []) : null,
      puoCercare: fonte.all || fonte.aziendaIds.length > 0,
    });
  const errori = parsed.ok ? {} : parsed.errors;
  // Пратената карта вече я няма за човека (в кошчето, чужда, подправена, фирмата ѝ е спряна) — листът не се
  // записва; написаното остава, връзката — не.
  if ((voluta && !scheda) || (scheda && !azienda)) return again({ scheda: 'invalid', ...errori });
  if (!azienda) return again({ azienda: 'azienda', ...errori });
  if (!parsed.ok) return again(parsed.errors, scheda);
  const created = await createPresa(
    parsed.data,
    principalOf(req).user.id,
    azienda.id,
    scheda?.id ?? null,
  );
  if (!created) return again({ scheda: 'invalid' });
  setFlash(res, 'ok', 'prese.flash.creata');
  res.redirect(303, `/prese/${created.id}`);
}

preseNuovaRouter.post('/prese', write, requireCsrf, creaDalBody);
