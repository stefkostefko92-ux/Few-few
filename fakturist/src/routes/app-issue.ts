import { isSubmissionClash, issuedWithToken, submissionToken } from '../documents/submission.js';
import { Router, type Request, type Response } from 'express';
import { prisma } from '../db.js';
import { HttpError, requireOrg, type OrgAccess } from '../auth/guards.js';
import { roleCan } from '../auth/roles.js';
import { issueDocument, IssueRejected, IssueRequestSchema } from '../documents/issue.js';
import { formToIssueRequest } from '../documents/form.js';
import { inputToFormValues } from '../documents/form-values.js';
import { isPdfLanguage } from '../documents/pdf-labels.js';
import { AnnulError, isAnnulReason, replaceable, type AnnulReason } from '../documents/annul.js';
import { kickOutbox } from '../mail/outbox.js';
import { buyerFromParty, saveBuyerAsParty } from '../catalog/document-prefill.js';
import { ADVANCE_IN_PROFORMA } from '../documents/advance.js';
import { annulProtocolPdf } from '../documents/annul-protocol.js';
import { createProforma, ProformaRequestSchema } from '../proforma/proforma.js';
import { param } from './app-shared.js';
import { formIssues, schemaIssues } from './app-issue-errors.js';
import { ANNUL_MESSAGES, bodyString, renderNewDocument } from './app-issue-view.js';
import { partyIdFromAddress } from '../peppol/ids.js';
import { recipientUnreachable } from '../peppol/recipient.js';
import { PEPPOL_UNREACHABLE } from '../documents/issue-parts.js';
import { ID } from '../ids.js';
import { sofiaToday } from '../time.js';
import { canIssue, verificationEnforced } from '../verification/status.js';

/** „Приспадни аванс по фактура №“ (src/documents/advance.ts) — до 10 цифри или нищо. */
function advanceOf(body: unknown): { advanceNumber?: string } {
  const advance = (body as { advance?: { number?: unknown } } | null)?.advance;
  const value = typeof advance?.number === 'string' ? advance.number.trim() : '';
  return /^\d{1,10}$/.test(value) ? { advanceNumber: value } : {};
}

/** Фирмата (или кантората, през която е достъпът) още не може да издава (SPEC 101). */
async function notIssuable(access: {
  organizationId: string;
  viaFirmId: string | null;
}): Promise<boolean> {
  if (!verificationEnforced()) return false;
  const ids = access.viaFirmId
    ? [access.organizationId, access.viaFirmId]
    : [access.organizationId];
  const orgs = await prisma.organization.findMany({
    where: { id: { in: ids } },
    select: { verificationStatus: true },
  });
  return orgs.some((org) => !canIssue(org.verificationStatus));
}

/** Към адреса на издадения документ: отметката „Запази получателя“ не е изпълнена — страницата го казва. */
const BUYER_NOT_SAVED = '&kontragent=ne';

/** true — запазен, вече го има или не е поискано. */
async function saveBuyer(req: Request, organizationId: string): Promise<boolean> {
  if (bodyString(req, 'saveBuyer') !== 'on') return true;
  return saveBuyerAsParty({
    organizationId,
    actorId: req.principal!.user.id,
    buyer: (req.body as { buyer?: unknown }).buyer,
  });
}

/**
 * Издаването от формата (views/app/document-new.ejs): нов документ, предварително попълнен от контрагент
 * (`?party=`) или — „Анулирай и издай нов“ (`?zamenya=`, SPEC 47) — от анулирания документ.
 */
export function appIssueRouter(): Router {
  const router = Router();

  router.get('/app/o/:orgId/nov', async (req, res) => {
    const access = await requireOrg(req, 'documents.issue');
    // Непроверена фирма (или кантора) не издава (SPEC 101) — формата води към проверката.
    if (await notIssuable(access)) {
      return res.redirect(303, `/app/o/${access.organizationId}/proverka`);
    }
    const replacing = req.query['zamenya'];
    if (typeof replacing === 'string') {
      if (!roleCan(access.role, 'documents.cancel')) throw new HttpError(404);
      const old = await prisma
        .$transaction((tx) => replaceable(tx, access.organizationId, replacing))
        .catch((error: unknown) => {
          if (error instanceof AnnulError) throw new HttpError(404);
          throw error;
        });
      return renderNewDocument(req, res, access.organizationId, null, {
        ...inputToFormValues(old.input),
        pdfLanguage: old.pdfLanguage,
        replaces: old.id,
      });
    }
    // „Издай фактура“ от проформа: формата идва с нейните данни и днешни дати.
    const fromProforma = req.query['ot-proforma'];
    if (typeof fromProforma === 'string') {
      const proforma = ID.test(fromProforma)
        ? await prisma.proforma.findFirst({
            where: { id: fromProforma, organizationId: access.organizationId, status: 'OPEN' },
            select: { id: true, input: true, pdfLanguage: true },
          })
        : null;
      if (!proforma) throw new HttpError(404);
      const today = sofiaToday();
      return renderNewDocument(req, res, access.organizationId, null, {
        ...inputToFormValues(proforma.input),
        typeCode: '380',
        issueDate: today,
        taxPointDate: today,
        pdfLanguage: proforma.pdfLanguage,
        fromProforma: proforma.id,
      });
    }
    // „Документ към него“ от контрагентите: получателят идва попълнен.
    const buyer = await buyerFromParty(access.organizationId, req.query['party']);
    // „Нова проформа“ от списъка: видът идва избран.
    const kind = req.query['vid'] === 'proforma' ? { typeCode: 'proforma' } : {};
    await renderNewDocument(req, res, access.organizationId, null, {
      ...kind,
      ...(buyer ? { buyer } : {}),
    });
  });

  router.post('/app/o/:orgId/nov', async (req, res) => {
    const access = await requireOrg(req, 'documents.issue');
    const refuse = (issues: Parameters<typeof renderNewDocument>[3]) =>
      renderNewDocument(req, res, access.organizationId, issues, req.body, 400);
    const replacesId = bodyString(req, 'replaces');
    const reason = bodyString(req, 'annulReason');
    let replaces: { documentId: string; reason: AnnulReason } | undefined;
    if (replacesId) {
      if (!roleCan(access.role, 'documents.cancel')) throw new HttpError(404);
      if (!isAnnulReason(reason)) {
        return refuse([
          { rule: 'ANNUL', path: 'annulReason', message: ANNUL_MESSAGES.invalidReason },
        ]);
      }
      replaces = { documentId: replacesId, reason };
    }
    if (bodyString(req, 'typeCode') === 'proforma' && !replacesId) {
      return createProformaFromForm(req, res, access);
    }
    const fromProforma = bodyString(req, 'fromProforma');
    if (fromProforma !== undefined && !ID.test(fromProforma)) throw new HttpError(400);
    const request = IssueRequestSchema.safeParse(formToIssueRequest(req.body));
    if (!request.success) {
      return refuse(schemaIssues(request.error));
    }
    // Двоен клик / повторно изпращане: ключът вече е издал документ → към него, не втори номер.
    const userId = req.principal!.user.id;
    const token = submissionToken(bodyString(req, 'issueToken'));
    const issuedPath = (id: string) => `/app/o/${access.organizationId}/d/${id}?issued=1`;
    const earlier = token
      ? await issuedWithToken({ userId, token, organizationId: access.organizationId })
      : null;
    if (earlier) return res.redirect(303, issuedPath(earlier));
    const peppol = bodyString(req, 'sendPeppol') === 'on';
    try {
      // Преди транзакцията: заявка към доставчика, не под заключването на фирмата.
      const receiver = peppol && partyIdFromAddress(request.data.buyer.electronicAddress);
      if (receiver && (await recipientUnreachable({ ...access, receiverPartyId: receiver }))) {
        throw new IssueRejected([PEPPOL_UNREACHABLE]);
      }
      const language = bodyString(req, 'pdfLanguage');
      const result = await issueDocument(access, userId, request.data, {
        replaces,
        pdfLanguage: isPdfLanguage(language) ? language : 'bg',
        fromProforma,
        peppol,
        ...advanceOf(req.body),
        ...(token ? { submission: { userId, token } } : {}),
      });
      const buyerSaved = await saveBuyer(req, access.organizationId);
      // Писмата към шкафчето (и известията за анулирането) тръгват веднага след транзакцията.
      if (result.delivery || replaces) kickOutbox();
      res.redirect(303, issuedPath(result.id) + (buyerSaved ? '' : BUYER_NOT_SAVED));
    } catch (error) {
      const issues = formIssues(error);
      // Втората от две едновременни заявки пада на ключа или на свършеното от първата (авансът „вече е
      // приспаднат“, документът „вече е анулиран“) — и двете водят до издадения документ.
      if (token && (issues || isSubmissionClash(error))) {
        const done = await issuedWithToken({
          userId,
          token,
          organizationId: access.organizationId,
        });
        if (done) return res.redirect(303, issuedPath(done));
      }
      if (!issues) throw error;
      await refuse(issues);
    }
  });

  // Протоколът за анулиране (чл. 116, ал. 4 ЗДДС) — само за анулиран документ на фирмата.
  router.get('/app/o/:orgId/d/:docId/protokol.pdf', async (req, res) => {
    const access = await requireOrg(req, 'documents.read');
    const document = await prisma.document.findFirst({
      where: {
        id: param(req, 'docId'),
        organizationId: access.organizationId,
        status: 'CANCELLED',
      },
      select: {
        organizationId: true,
        number: true,
        typeCode: true,
        issueDate: true,
        input: true,
        cancelledAt: true,
        cancelReason: true,
        cancelledBy: { select: { name: true } },
        replacedBy: { select: { number: true, issueDate: true } },
      },
    });
    if (!document) throw new HttpError(404);
    const pdf = await annulProtocolPdf(document);
    res
      .set('Cache-Control', 'private, no-store')
      .type('application/pdf')
      .set('Content-Disposition', `attachment; filename="protokol-${document.number ?? 'doc'}.pdf"`)
      .send(pdf);
  });

  return router;
}

/** Проформа от формата: същият вход и същите проверки като фактура, своя номерация (src/proforma/). */
async function createProformaFromForm(req: Request, res: Response, access: OrgAccess) {
  const parsed = ProformaRequestSchema.safeParse({
    ...(formToIssueRequest(req.body) as Record<string, unknown>),
    typeCode: '380',
  });
  if (!parsed.success || advanceOf(req.body).advanceNumber) {
    const issues = parsed.success ? [ADVANCE_IN_PROFORMA] : schemaIssues(parsed.error);
    return renderNewDocument(req, res, access.organizationId, issues, req.body, 400);
  }
  try {
    const language = bodyString(req, 'pdfLanguage');
    const created = await createProforma(
      access,
      req.principal!.user.id,
      parsed.data,
      isPdfLanguage(language) ? language : 'bg',
      submissionToken(bodyString(req, 'issueToken')),
    );
    const buyerSaved = await saveBuyer(req, access.organizationId);
    res.redirect(
      303,
      `/app/o/${access.organizationId}/proformi/${created.id}?ok=created${buyerSaved ? '' : BUYER_NOT_SAVED}`,
    );
  } catch (error) {
    const issues = formIssues(error);
    if (!issues) throw error;
    await renderNewDocument(req, res, access.organizationId, issues, req.body, 400);
  }
}
