import { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import { writeAudit } from '../audit.js';
import { principalOf, requireCapability, requireCsrf } from '../auth/guards.js';
import { canIn } from '../auth/scope.js';
import { aziendaLogo } from '../aziende/service.js';
import { config } from '../config.js';
import { setFlash } from '../http/flash.js';
import { copiaLimiter, mailLimiter, pdfLimiter } from '../http/limits.js';
import { improntaLeggibile } from '../interventi/sigillo.js';
import { copiaEmailSchema } from '../legale/informativa.js';
import { sendMail, type MailResult } from '../mail/mailer.js';
import { presaMail } from '../mail/templates.js';
import {
  confermaPresa,
  parseFirmePresa,
  sigilloPresaIntatto,
  valoriFirmePresa,
  type CampoFirmaPresa,
  type ErroriFirmaPresa,
} from '../prese/conferma.js';
import { renderPresaPdf } from '../prese/pdf.js';
import type { PresaFull } from '../prese/service.js';
import { improntaPresa } from '../prese/sigillo.js';
import { dayFromDate } from '../time.js';
import { informativaDi } from './firma-copia.js';
import { scope } from './interventi.js';
import { loadPresa, vistaFoglio } from './prese.js';
import { notFound } from './schede-shared.js';

/**
 * „Firma e conferma“ на „Scheda presa impianto“ — като протокола (verbali-firma.ts): окончателният лист само за
 * четене, отпечатъкът му и под него подписите на техника и на собственика или администратора, с пръст. Без изход
 * листът не се подписва — обратно към формата. После PDF/A и имейл — само при непокътнат печат; адресът не се пази.
 */
export const preseFirmaRouter: Router = Router();

const read = requireCapability('interventi:read');
const write = requireCapability('interventi:write');

interface FirmaView {
  copiaEmail?: string;
  erroreCopia?: boolean;
  values: Record<CampoFirmaPresa, string>;
  errors: ErroriFirmaPresa;
  conflict?: boolean;
}

async function renderFirma(
  res: Response,
  status: number,
  row: PresaFull,
  view: FirmaView,
): Promise<void> {
  const impronta = improntaPresa(row);
  res.status(status).render('prese/firma', {
    titleKey: 'prese.conferma.titolo',
    scripts: ['firma'],
    ...vistaFoglio(res, row),
    senzaFirme: true,
    base: row.updatedAt.toISOString(),
    improntaHex: impronta,
    improntaTesto: improntaLeggibile(impronta),
    informativa: await informativaDi(row.aziendaId),
    copiaEmail: '',
    erroreCopia: false,
    ...view,
  });
}

const valoriVuoti = (req: Request): Record<CampoFirmaPresa, string> => ({
  firmaTecnico: '',
  firmaTecnicoNome: principalOf(req).user.name,
  firmaCliente: '',
  firmaClienteNome: '',
});

/** Листът за подпис: само чернова, само с право на запис във фирмата, само с изход. */
async function bozzaDaFirmare(req: Request, res: Response): Promise<PresaFull | null> {
  const row = await loadPresa(req);
  if (!row || !canIn(principalOf(req).user, 'interventi:write', row.aziendaId)) {
    notFound(req, res);
    return null;
  }
  if (row.confermatoAt) {
    setFlash(res, 'info', 'prese.chiusa');
    res.redirect(303, `/prese/${row.id}`);
    return null;
  }
  if (row.esito === null) {
    setFlash(res, 'error', 'prese.esitoMancante');
    res.redirect(303, `/prese/${row.id}/modifica`);
    return null;
  }
  return row;
}

/** Потвърденият лист като PDF/A — за свалянето и за писмото. */
async function pdfPresa(res: Response, row: PresaFull): Promise<{ pdf: Buffer; filename: string }> {
  const logo = row.azienda.logoType ? await aziendaLogo(row.aziendaId) : null;
  const pdf = await renderPresaPdf(row, {
    t: res.locals.t,
    fmt: res.locals.fmt,
    fontDir: config().PDF_FONT_DIR,
    logo: logo?.data ?? null,
  });
  return { pdf, filename: `scheda-presa-impianto-${dayFromDate(row.data)}.pdf` };
}

/** Писмото с PDF-а; 'failed' и при нарушен печат (не тръгва нищо). Одитът — без адреса. */
async function inviaPresa(
  res: Response,
  row: PresaFull,
  to: string,
  actorId: string,
): Promise<MailResult> {
  if (!row.confermatoAt || !sigilloPresaIntatto(row)) return 'failed';
  const { pdf, filename } = await pdfPresa(res, row);
  const esito = await sendMail(
    presaMail({ to, data: res.locals.fmt.day(row.data), azienda: row.azienda.name, pdf, filename }),
  );
  if (esito === 'sent')
    await writeAudit({
      actorId,
      action: 'PRESA_EMAIL',
      aziendaId: row.aziendaId,
      targetType: 'presa',
      targetId: row.id,
    });
  return esito;
}

preseFirmaRouter.get('/prese/:id/firma', write, async (req, res) => {
  const row = await bozzaDaFirmare(req, res);
  if (!row) return;
  await renderFirma(res, 200, row, { values: valoriVuoti(req), errors: {} });
});

preseFirmaRouter.post('/prese/:id/conferma', write, requireCsrf, copiaLimiter, async (req, res) => {
  const row = await bozzaDaFirmare(req, res);
  if (!row) return;
  const body = req.body as Record<string, unknown>;
  const copiaEmail = typeof body.copiaEmail === 'string' ? body.copiaEmail.slice(0, 254) : '';
  const copia = copiaEmailSchema.safeParse(copiaEmail);
  const vista = {
    base: typeof body.base === 'string' ? body.base : '',
    impronta: typeof body.impronta === 'string' ? body.impronta : '',
  };
  // Подписаното не е това, което е в базата: листът наново, подписите — празни, имената остават.
  const cambiato = (current: PresaFull) =>
    renderFirma(res, 409, current, {
      values: { ...valoriFirmePresa(body), firmaTecnico: '', firmaCliente: '' },
      errors: {},
      conflict: true,
      copiaEmail,
    });
  if (vista.base !== row.updatedAt.toISOString() || vista.impronta !== improntaPresa(row))
    return cambiato(row);
  if (!copia.success)
    return renderFirma(res, 422, row, {
      values: valoriFirmePresa(body),
      errors: {},
      copiaEmail,
      erroreCopia: true,
    });
  const parsed = parseFirmePresa(body);
  if (!parsed.ok)
    return renderFirma(res, 422, row, {
      values: valoriFirmePresa(body),
      errors: parsed.errors,
      copiaEmail,
    });
  const actorId = principalOf(req).user.id;
  const esito = await confermaPresa(
    scope(req, 'interventi:write'),
    row.id,
    vista,
    parsed.data,
    actorId,
  );
  if (esito === 'missing') return notFound(req, res);
  if (esito === 'conflict' || esito === 'incompleto') {
    const current = await bozzaDaFirmare(req, res);
    if (current) await cambiato(current);
    return;
  }
  if (typeof esito === 'object') {
    // Щрихи, които вече стоят на друг документ: подписът се рисува наново, на ръка; другият остава.
    const values = valoriFirmePresa(body);
    const errors: ErroriFirmaPresa = {};
    for (const campo of esito.ripetute) {
      values[campo] = '';
      errors[campo] = 'ripetuta';
    }
    return renderFirma(res, 422, row, { values, errors, copiaEmail });
  }
  if (esito === 'ok' && copia.data) {
    const confermata = await loadPresa(req);
    const inviata = confermata ? await inviaPresa(res, confermata, copia.data, actorId) : 'failed';
    setFlash(
      res,
      inviata === 'sent' ? 'ok' : 'error',
      inviata === 'sent' ? 'prese.flash.confermataCopia' : 'prese.flash.confermataCopiaNo',
    );
    res.redirect(303, `/prese/${row.id}`);
    return;
  }
  setFlash(
    res,
    esito === 'ok' ? 'ok' : 'info',
    esito === 'ok' ? 'prese.flash.confermata' : 'prese.chiusa',
  );
  res.redirect(303, `/prese/${row.id}`);
});

/** Печатът не съвпада: обратно на страницата на листа, която обяснява (и вече е записала в лога). */
function sigilloRotto(res: Response, row: PresaFull): void {
  setFlash(res, 'error', 'prese.sigillo.bloccato');
  res.redirect(303, `/prese/${row.id}`);
}

/** PDF/A — само от потвърден лист с непокътнат печат; черновата няма PDF. */
preseFirmaRouter.get('/prese/:id/pdf', read, pdfLimiter, async (req, res) => {
  const row = await loadPresa(req);
  if (!row || !row.confermatoAt) return notFound(req, res);
  if (!sigilloPresaIntatto(row)) return sigilloRotto(res, row);
  const { pdf, filename } = await pdfPresa(res, row);
  res
    .status(200)
    .set({
      'Content-Type': 'application/pdf',
      'Content-Disposition': `${req.query.inline === '1' ? 'inline' : 'attachment'}; filename="${filename}"`,
      'Content-Length': String(pdf.length),
      'Cache-Control': 'no-store',
    })
    .end(pdf);
});

const emailSchema = z.string().trim().max(254).email();

preseFirmaRouter.post('/prese/:id/invia', write, mailLimiter, requireCsrf, async (req, res) => {
  const row = await loadPresa(req);
  if (!row || !row.confermatoAt || !canIn(principalOf(req).user, 'interventi:write', row.aziendaId))
    return notFound(req, res);
  if (!sigilloPresaIntatto(row)) return sigilloRotto(res, row);
  const to = emailSchema.safeParse((req.body as Record<string, unknown>).email);
  if (!to.success) {
    setFlash(res, 'error', 'prese.flash.emailNonValida');
    res.redirect(303, `/prese/${row.id}`);
    return;
  }
  const result = await inviaPresa(res, row, to.data, principalOf(req).user.id);
  setFlash(
    res,
    result === 'sent' ? 'ok' : 'error',
    result === 'sent' ? 'prese.flash.inviata' : 'prese.flash.nonInviata',
  );
  res.redirect(303, `/prese/${row.id}`);
});
