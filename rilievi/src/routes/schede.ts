import { Router, type Request, type RequestHandler } from 'express';
import { allegatiDi } from '../allegati/service.js';
import { ordiniDellaScheda } from '../ordini/invio.js';
import { moduliDellaScheda } from '../ordini/modulo-scheda.js';
import { contaDaApprovare, ordineConsentito } from '../schede/approvazione.js';
import { isPartial, principalOf, requireCapability, requireCsrf } from '../auth/guards.js';
import { canAnywhere, canIn, canInPerTogliere, spansAziende } from '../auth/scope.js';
import { cartelliDellaScheda } from '../cartelli/scheda.js';
import { verbaliDellaScheda } from '../verbali/service.js';
import { preseDellaScheda } from '../prese/service.js';
import { buoniDellaScheda } from '../buoni/elenco.js';
import { preventiviDellaScheda } from '../preventivi/elenco.js';
import { linkGestionale } from '../aziende/gestionale.js';
import { cercaNelGestionale } from '../aziende/gestionale-client.js';
import { collegamentoGestionale } from '../aziende/gestionale-collegamento.js';
import { esatte, linkNuovaSchedaDa, ordinaPerMatricola } from '../aziende/gestionale-ricerca.js';
import { gestionaleLimiter } from '../http/limits.js';
import { ordineSezioniDi } from '../aziende/sezioni.js';
import { setFlash } from '../http/flash.js';
import { businessDay } from '../time.js';
import { discrepanzeDi } from '../ordini/collegati.js';
import {
  displaySections,
  emptyFormValues,
  formValuesFromScheda,
  schedaTitle,
} from '../schede/format.js';
import { fogliDi } from '../schizzi/service.js';
import { listSchede } from '../schede/list.js';
import { inMaiuscolo } from '../schede/maiuscole.js';
import { riferimentiNormativi } from '../schede/regime.js';
import { highlight } from '../schede/search.js';
import { createScheda, getScheda, trashScheda, updateScheda } from '../schede/service.js';
import { formValuesFromBody, parseScheda, type FieldErrors } from '../schede/validation.js';
import {
  AZIENDA_ERROR_KEY,
  aziendeForNew,
  controlloDiscrepanze,
  renderForm,
  type FormView,
} from './schede-form.js';
import {
  aziendaFilterOf,
  aziendeOf,
  loadScheda,
  notFound,
  queryOf,
  scope,
} from './schede-shared.js';

export const schedeRouter: Router = Router();

const read = requireCapability('schede:read');
const write = requireCapability('schede:write');
const remove = requireCapability('schede:delete');

schedeRouter.get('/schede', read, async (req, res) => {
  const query = queryOf(req);
  const readScope = scope(req, 'schede:read');
  const azienda = aziendaFilterOf(req, readScope);
  const [page, aziende] = await Promise.all([
    listSchede({ scope: readScope, azienda, query, page: req.query.p }),
    aziendeOf(req, readScope),
  ]);
  const view = { page, query, highlight, aziende, aziendaFilter: azienda ?? '' };
  if (isPartial(req)) {
    res.render('schede/_results', view);
    return;
  }
  // Картите, които чакат одобрение (точка C7) — лента за който одобрява.
  const daApprovareN = canAnywhere(principalOf(req).user, 'schede:approve')
    ? await contaDaApprovare(scope(req, 'schede:approve'))
    : 0;
  res.render('schede/list', { ...view, daApprovareN });
});

/** Текстовите полета, които гестионалът попълва, и мярката им (същата като на полето в `fields.ts`). */
const TESTI_GESTIONALE = { matricola: 40, indirizzo: 200, marca: 120 } as const;
/** Числовите — само цяло число без знак; формата проверява границите при запис, както винаги. */
const NUMERI_GESTIONALE = ['portataKg', 'capienzaPersone', 'fermate', 'annoInstallazione'] as const;

/**
 * „Nuovo rilievo in Rilievi“ от гестионала (ERP Ascensori, етап 2; етап 3 — път A): матрикулата, адресът и
 * техническите данни на импианта попълват празната форма — нищо не се записва до „Salva“. Текстът се чисти
 * като всяко поле (без управляващи знаци, до мярката му); число, което не е цяло, остава празно.
 */
export function daGestionale(query: Request['query']): Record<string, string> {
  const pulito = (v: unknown, max: number) =>
    typeof v === 'string'
      ? v
          .replace(/\p{Cc}/gu, ' ')
          .replace(/\s+/g, ' ')
          .trim()
          .slice(0, max)
      : '';
  const out: Record<string, string> = {};
  for (const [campo, max] of Object.entries(TESTI_GESTIONALE)) {
    const v = pulito(query[campo], max);
    if (v) out[campo] = v;
  }
  for (const campo of NUMERI_GESTIONALE) {
    const v = pulito(query[campo], 7);
    if (/^\d{1,6}$/.test(v)) out[campo] = v;
  }
  return out;
}

/** Таванът на „Cerca nel gestionale“ важи само за търсенето — обикновеното отваряне на формата не се брои. */
const soloRicerca: RequestHandler = (req, res, next) =>
  typeof req.query.cercaGestionale === 'string' ? gestionaleLimiter(req, res, next) : next();

schedeRouter.get('/schede/nuova', write, soloRicerca, async (req, res) => {
  const { choices, only } = await aziendeForNew(req);
  const preset = typeof req.query.azienda === 'string' ? req.query.azienda : '';
  const azienda =
    only?.id ??
    (choices.some((a) => a.id === preset) ? preset : choices.length === 1 ? choices[0]!.id : '');
  // „Duplica“ (точка C4): новата карта взима полетата на друга (видима за човека, във фирма, в която пише),
  // без самоличността на уредбата (матрикула, номер, бон) и с днешната дата; снимки и скици — не.
  const da = typeof req.query.da === 'string' ? req.query.da : null;
  const origine = da ? await getScheda(scope(req, 'schede:read'), da) : null;
  const scrivibile = (aziendaId: string) =>
    only ? only.id === aziendaId : choices.some((a) => a.id === aziendaId);
  if (da && (!origine || !scrivibile(origine.aziendaId))) return notFound(req, res);
  const values = origine
    ? {
        ...formValuesFromScheda(origine, res.locals.fmt),
        data: businessDay(),
        matricola: '',
        numeroImpianto: '',
        buonoLavoro: '',
      }
    : { ...emptyFormValues(businessDay()), ...daGestionale(req.query) };
  const scelta = origine?.aziendaId ?? azienda;
  // „Cerca nel gestionale“ (етап 3, път B): само за нова карта на фирма с адрес и ключ. Едно точно съвпадение —
  // новата карта се отваря попълнена през връзката на път A; няколко — списък; нито едно или грешка — бележка.
  const collegamento = !origine && scelta ? await collegamentoGestionale(scelta) : null;
  const cercata =
    typeof req.query.cercaGestionale === 'string'
      ? req.query.cercaGestionale.trim().slice(0, 40)
      : '';
  let ricercaGestionale: NonNullable<FormView['ricercaGestionale']> = {
    attiva: collegamento !== null,
    cercata,
    stato: null,
    risultati: [],
  };
  if (collegamento && cercata) {
    const esito = await cercaNelGestionale(collegamento.url, collegamento.chiave, cercata);
    if (!esito.ok) ricercaGestionale = { ...ricercaGestionale, stato: esito.motivo };
    else {
      const uniche = esatte(esito.righe, cercata);
      if (uniche.length === 1) return res.redirect(303, linkNuovaSchedaDa(uniche[0]!, scelta));
      const ordinate = ordinaPerMatricola(esito.righe, cercata);
      ricercaGestionale = {
        ...ricercaGestionale,
        stato: ordinate.length ? 'scegli' : 'nessuno',
        risultati: ordinate.map((r) => ({
          titolo: r.matricola,
          dettagli: [
            r.indirizzo,
            [r.marca, r.modello].filter(Boolean).join(' '),
            r.condominio?.nome,
          ]
            .filter(Boolean)
            .join(' · '),
          link: linkNuovaSchedaDa(r, scelta),
        })),
      };
    }
  }
  await renderForm(req, res, 200, {
    ricercaGestionale,
    scheda: null,
    values,
    errors: {},
    base: '',
    conflict: false,
    aziende: choices,
    azienda: scelta,
    ordineSezioni: await ordineSezioniDi(scelta || null),
    ...(origine ? { duplicataDa: schedaTitle(origine, res.locals.t) } : {}),
  });
});

schedeRouter.post('/schede', write, requireCsrf, async (req, res) => {
  const user = principalOf(req).user;
  // „Solo lettere maiuscole“: при отметката текстовете се вдигат преди проверката — и без JavaScript.
  const body = inMaiuscolo(req.body as Record<string, unknown>);
  const parsed = parseScheda(body);
  // Само фирма, в която човекът пише (MASTER — всяка активна); с една — винаги тя, каквото и да е пратил.
  const { choices, only } = await aziendeForNew(req);
  const azienda = only ?? choices.find((a) => a.id === body.azienda) ?? null;
  // Редът на разделите — на избраната фирма, само ако е измежду позволените.
  const ordineSezioni = await ordineSezioniDi(azienda?.id ?? null);
  if (!parsed.ok || !azienda) {
    const errors: FieldErrors = azienda ? {} : { [AZIENDA_ERROR_KEY]: 'azienda' };
    await renderForm(req, res, 422, {
      scheda: null,
      values: formValuesFromBody(body),
      errors: { ...errors, ...(parsed.ok ? {} : parsed.errors) },
      base: '',
      conflict: false,
      aziende: choices,
      // Само фирма, в която пише: чужд id не носи данните на чуждата фирма в страницата.
      azienda: azienda?.id ?? '',
      ordineSezioni,
    });
    return;
  }
  const discrepanze = controlloDiscrepanze(res, body, null);
  if (discrepanze.manca) {
    // Картата и модулите казват различни неща: записът чака потвърждение на точно тези разлики.
    await renderForm(req, res, 422, {
      scheda: null,
      values: formValuesFromBody(body),
      errors: {},
      base: '',
      conflict: false,
      aziende: choices,
      azienda: azienda.id,
      conferma: true,
      ordineSezioni,
    });
    return;
  }
  const scheda = await createScheda(
    {
      ...parsed.data,
      discrepanzeConfermate: discrepanze.impronta,
    },
    user.id,
    azienda.id,
  );
  setFlash(res, 'ok', 'flash.schedaCreated');
  res.redirect(303, `/schede/${scheda.id}`);
});

schedeRouter.get('/schede/:id', read, async (req, res) => {
  const scheda = await loadScheda(req);
  if (!scheda) return notFound(req, res);
  res.render('schede/show', {
    scheda,
    // Снимките и клиповете по раздели; качва, надписва и трие който пише във фирмата (не в кошчето).
    allegati: await allegatiDi(scheda.id),
    modifica: !scheda.deletedAt && canIn(principalOf(req).user, 'schede:write', scheda.aziendaId),
    // Изтекъл абонамент: снимка се трие и тогава (условията, чл. 12.5 в) — само връзката за изтриване.
    elimina:
      !scheda.deletedAt &&
      canInPerTogliere(principalOf(req).user, 'schede:write', scheda.aziendaId),
    showAzienda: spansAziende(scope(req, 'schede:read')),
    // Импиантът в гестионала на фирмата (ERP Ascensori, етап 0) — само връзка, отваряна от човека.
    gestionale: linkGestionale(scheda.azienda.urlGestionale, scheda.matricola),
    ident: schedaTitle(scheda, res.locals.t),
    sections: displaySections(scheda, res.locals.t, res.locals.fmt, scheda.azienda.ordineSezioni),
    // Кое важи по годината и CE (D.M. 23/07/2009) и напомнянето за извънредната проверка (D.P.R. 162/1999).
    normativa: riferimentiNormativi(scheda as unknown as Record<string, unknown>, res.locals.t),
    // Записани с потвърждение (или отпреди проверката) — да се виждат и след записа.
    discrepanze: discrepanzeDi(formValuesFromScheda(scheda, res.locals.fmt), res.locals.t),
    // Листовете на скицника — и когато фирмата вече го е изключила (нарисуваното остава).
    schizzi: await fogliDi(scheda.id),
    // Табелите „Avviso di fermo impianto“, попълнени от картата — за който вижда табелите на фирмата.
    cartelli: canIn(principalOf(req).user, 'interventi:read', scheda.aziendaId)
      ? await cartelliDellaScheda(scope(req, 'interventi:read'), scheda.id)
      : null,
    // Протоколите „Verbale di chiusura cantiere“ от картата — за който вижда асистенцията на фирмата.
    verbali: canIn(principalOf(req).user, 'interventi:read', scheda.aziendaId)
      ? await verbaliDellaScheda(scope(req, 'interventi:read'), scheda.id)
      : null,
    // „Scheda presa impianto“ от картата — за който вижда асистенцията на фирмата.
    prese: canIn(principalOf(req).user, 'interventi:read', scheda.aziendaId)
      ? await preseDellaScheda(scope(req, 'interventi:read'), scheda.id)
      : null,
    // „Buono di lavoro“ от картата — за който вижда асистенцията на фирмата.
    buoni: canIn(principalOf(req).user, 'interventi:read', scheda.aziendaId)
      ? await buoniDellaScheda(scope(req, 'interventi:read'), scheda.id)
      : null,
    // Офертите от картата (C1) — само във фирма с включени оферти, за който ги вижда.
    preventivi: canIn(principalOf(req).user, 'preventivi:read', scheda.aziendaId)
      ? await preventiviDellaScheda(scope(req, 'preventivi:read'), scheda.id)
      : null,
    // Одобрението, поръчките към доставчиците и версиите (routes/schede-approvazione.ts, ordini-invio.ts).
    flusso: {
      approva: canIn(principalOf(req).user, 'schede:approve', scheda.aziendaId),
      consentito: ordineConsentito(scheda, scheda.azienda),
      moduli: moduliDellaScheda(scheda),
      ordini: await ordiniDellaScheda(scheda.id),
    },
  });
});

schedeRouter.get('/schede/:id/modifica', write, async (req, res) => {
  const scheda = await getScheda(scope(req, 'schede:write'), String(req.params.id));
  if (!scheda) return notFound(req, res);
  await renderForm(req, res, 200, {
    scheda,
    values: formValuesFromScheda(scheda, res.locals.fmt),
    errors: {},
    base: scheda.updatedAt.toISOString(),
    conflict: false,
    aziende: [],
    azienda: scheda.aziendaId,
  });
});

schedeRouter.post('/schede/:id', write, requireCsrf, async (req, res) => {
  const scheda = await getScheda(scope(req, 'schede:write'), String(req.params.id));
  if (!scheda) return notFound(req, res);
  const body = inMaiuscolo(req.body as Record<string, unknown>);
  const base = typeof body.base === 'string' ? body.base : '';
  const parsed = parseScheda(body);
  const formView = { scheda, base, aziende: [], azienda: scheda.aziendaId };
  if (!parsed.ok) {
    await renderForm(req, res, 422, {
      ...formView,
      values: formValuesFromBody(body),
      errors: parsed.errors,
      conflict: false,
    });
    return;
  }
  // Потвърдените при последния запис разлики не се питат пак — само нови или променени.
  const discrepanze = controlloDiscrepanze(res, body, scheda.discrepanzeConfermate);
  if (discrepanze.manca) {
    await renderForm(req, res, 422, {
      ...formView,
      values: formValuesFromBody(body),
      errors: {},
      conflict: false,
      conferma: true,
    });
    return;
  }
  const outcome = await updateScheda(
    scope(req, 'schede:write'),
    scheda.id,
    base,
    {
      ...parsed.data,
      discrepanzeConfermate: discrepanze.impronta,
    },
    principalOf(req).user.id,
  );
  if (outcome === 'missing') return notFound(req, res);
  if (outcome === 'conflict') {
    // Въведеното остава на екрана; човекът решава след като види новата версия.
    await renderForm(req, res, 409, {
      ...formView,
      values: formValuesFromBody(body),
      errors: {},
      conflict: true,
    });
    return;
  }
  setFlash(res, 'ok', 'flash.schedaSaved');
  res.redirect(303, `/schede/${scheda.id}`);
});

schedeRouter.get('/schede/:id/elimina', remove, async (req, res) => {
  const scheda = await getScheda(scope(req, 'schede:delete'), String(req.params.id));
  if (!scheda) return notFound(req, res);
  res.render('schede/confirm', { scheda, ident: schedaTitle(scheda, res.locals.t), mode: 'trash' });
});

schedeRouter.post('/schede/:id/elimina', remove, requireCsrf, async (req, res) => {
  const ok = await trashScheda(
    scope(req, 'schede:delete'),
    String(req.params.id),
    principalOf(req).user.id,
  );
  if (!ok) return notFound(req, res);
  setFlash(res, 'ok', 'flash.schedaTrashed');
  res.redirect(303, '/schede');
});
