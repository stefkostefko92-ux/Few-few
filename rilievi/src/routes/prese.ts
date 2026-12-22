import { Router, type Request, type Response } from 'express';
import { principalOf, requireCapability, requireCsrf } from '../auth/guards.js';
import { canIn } from '../auth/scope.js';
import { setFlash } from '../http/flash.js';
import { firmaSalvata, pathFirma } from '../interventi/firma.js';
import { improntaLeggibile } from '../interventi/sigillo.js';
import {
  AIUTO_CAMPI,
  AIUTO_GRUPPI,
  CAMPI_ANOMALIA,
  ESITI_CON_SINTESI,
  MAX_ANOMALIE,
  MAX_NOTA_CONTROLLO,
  PRIORITA,
  SCALE,
  SEZIONI,
} from '../prese/campi.js';
import { sigilloPresaIntatto } from '../prese/conferma.js';
import { formValuesDalBody, formValuesFromPresa, parsePresa } from '../prese/form.js';
import { getPresa, listPrese, updatePresa, type PresaFull } from '../prese/service.js';
import { foglioPresa } from '../prese/vista.js';
import type { FieldErrors, FormValues } from '../schede/field-parsers.js';
import type { Ricerca, SchedaScelta } from './cartelli-nuovo.js';
import { scope } from './interventi.js';
import { aziendaFilterOf, aziendeOf, notFound } from './schede-shared.js';

/**
 * „Scheda presa impianto“ (собственикът, 20 декември 2026): списък, страница, редакция на черновата. Новият —
 * prese-nuova.ts; подписът, потвърждението, PDF-ът и имейлът — prese-firma.ts. Правата са тези на асистенцията
 * (`interventi:read` / `interventi:write`); обхватът е по фирма, чужд лист — 404. Потвърденият не се пише по никой
 * път.
 */
export const preseRouter: Router = Router();

const read = requireCapability('interventi:read');
const write = requireCapability('interventi:write');

export const loadPresa = (req: Request) =>
  getPresa(scope(req, 'interventi:read'), String(req.params.id));

const puoScrivere = (req: Request, row: PresaFull) =>
  !row.confermatoAt && canIn(principalOf(req).user, 'interventi:write', row.aziendaId);

export interface PresaFormView {
  presa: PresaFull | null;
  values: FormValues;
  errors: FieldErrors;
  base: string;
  aziende: Array<{ id: string; name: string }>;
  azienda: string;
  conflict?: boolean;
  scheda?: SchedaScelta | null;
  ricerca?: Ricerca | null;
  puoCercare?: boolean;
}

export function renderPresaForm(res: Response, status: number, view: PresaFormView): void {
  res.status(status).render('prese/form', {
    titleKey: view.presa ? 'prese.modifica' : 'prese.new',
    sezioni: SEZIONI,
    aiutoCampi: AIUTO_CAMPI,
    aiutoGruppi: AIUTO_GRUPPI,
    scale: SCALE,
    priorita: PRIORITA,
    maxAnomalie: MAX_ANOMALIE,
    campiAnomalia: CAMPI_ANOMALIA,
    maxNotaControllo: MAX_NOTA_CONTROLLO,
    esitiConSintesi: ESITI_CON_SINTESI,
    scheda: null,
    ricerca: null,
    puoCercare: false,
    ...view,
  });
}

/** Каквото листът само за четене (`_foglio.ejs`) иска — и на страницата, и при подписа. */
export function vistaFoglio(res: Response, row: PresaFull) {
  return { presa: row, sezioniFoglio: foglioPresa(row, res.locals.t, res.locals.fmt) };
}

preseRouter.get('/prese', read, async (req, res) => {
  const readScope = scope(req, 'interventi:read');
  const azienda = aziendaFilterOf(req, readScope);
  const [page, aziende] = await Promise.all([
    listPrese({ scope: readScope, azienda, page: req.query.p }),
    aziendeOf(req, readScope),
  ]);
  res.render('prese/list', { titleKey: 'prese.list', page, aziende, aziendaFilter: azienda ?? '' });
});

preseRouter.get('/prese/:id', read, async (req, res) => {
  const row = await loadPresa(req);
  if (!row) return notFound(req, res);
  const tecnico = firmaSalvata(row.firmaTecnico);
  const cliente = firmaSalvata(row.firmaCliente);
  // Потвърденият лист навън — само с непокътнат печат: иначе без PDF и без имейл (prese-firma.ts).
  const sigillo = row.confermatoAt ? sigilloPresaIntatto(row) : null;
  res.render('prese/show', {
    titleKey: 'prese.titolo',
    ...vistaFoglio(res, row),
    firme: {
      tecnico: tecnico ? pathFirma(tecnico) : null,
      cliente: cliente ? pathFirma(cliente) : null,
    },
    modifica: puoScrivere(req, row),
    invia: sigillo === true && canIn(principalOf(req).user, 'interventi:write', row.aziendaId),
    sigillo,
    impronta: sigillo && row.impronta ? improntaLeggibile(row.impronta) : null,
  });
});

preseRouter.get('/prese/:id/modifica', write, async (req, res) => {
  const row = await loadPresa(req);
  if (!row || !canIn(principalOf(req).user, 'interventi:write', row.aziendaId))
    return notFound(req, res);
  if (row.confermatoAt) {
    setFlash(res, 'info', 'prese.chiusa');
    res.redirect(303, `/prese/${row.id}`);
    return;
  }
  renderPresaForm(res, 200, {
    presa: row,
    values: formValuesFromPresa(row),
    errors: {},
    base: row.updatedAt.toISOString(),
    aziende: [],
    azienda: row.aziendaId,
  });
});

preseRouter.post('/prese/:id', write, requireCsrf, async (req, res) => {
  const row = await loadPresa(req);
  if (!row || !canIn(principalOf(req).user, 'interventi:write', row.aziendaId))
    return notFound(req, res);
  const body = req.body as Record<string, unknown>;
  const base = typeof body.base === 'string' ? body.base : '';
  if (row.confermatoAt) {
    setFlash(res, 'error', 'prese.chiusa');
    res.redirect(303, `/prese/${row.id}`);
    return;
  }
  const parsed = parsePresa(body);
  const again = (status: number, errors: FieldErrors, conflict = false) =>
    renderPresaForm(res, status, {
      presa: row,
      values: formValuesDalBody(body),
      errors,
      base: conflict ? row.updatedAt.toISOString() : base,
      aziende: [],
      azienda: row.aziendaId,
      conflict,
    });
  if (!parsed.ok) return again(422, parsed.errors);
  const esito = await updatePresa(
    scope(req, 'interventi:write'),
    row.id,
    base,
    parsed.data,
    principalOf(req).user.id,
  );
  if (esito === 'missing') return notFound(req, res);
  if (esito === 'chiusa') {
    setFlash(res, 'error', 'prese.chiusa');
    res.redirect(303, `/prese/${row.id}`);
    return;
  }
  // Написаното от човека остава във формата; `base` — записаното от другия.
  if (esito === 'conflict') return again(409, {}, true);
  setFlash(res, 'ok', 'prese.flash.salvata');
  res.redirect(303, `/prese/${row.id}`);
});
