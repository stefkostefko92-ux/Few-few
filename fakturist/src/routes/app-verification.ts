import { Router, type Request, type Response } from 'express';
import { rateLimit } from 'express-rate-limit';
import { prisma } from '../db.js';
import { config } from '../config.js';
import { HttpError, requireOrg, type OrgAccess } from '../auth/guards.js';
import { isId } from '../ids.js';
import { verificationUpload, uploadStatus } from '../http/upload.js';
import { kickOutbox } from '../mail/outbox.js';
import { HOUR } from '../time.js';
import { canIssue } from '../verification/status.js';
import { submitVerification, VerificationError } from '../verification/submit.js';
import {
  renderVerificationTemplate,
  TEMPLATE_KINDS,
  type TemplateKind,
} from '../verification/templates.js';

/**
 * „Проверка на фирмата“ (SPEC 102, 106, 107): страницата — за всеки член (състоянието); подаването и
 * образците — за прекия собственик; кантората — пълномощното от клиента си, създаден от нея.
 */
const submitLimiter = rateLimit({
  windowMs: HOUR,
  limit: 20,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  keyGenerator: (req) => req.principal?.user.id ?? 'anonymous',
});

const ORG_SELECT = {
  id: true,
  kind: true,
  legalName: true,
  eik: true,
  vatNumber: true,
  addressStreet: true,
  addressCity: true,
  postalCode: true,
  verificationStatus: true,
  verificationCode: true,
  verificationRequiredSince: true,
  createdByFirmId: true,
} as const;

const address = (org: { addressStreet: string; addressCity: string; postalCode: string }) =>
  `${org.postalCode} ${org.addressCity}, ${org.addressStreet}`.trim();

async function ownerAccess(req: Request): Promise<OrgAccess> {
  const access = await requireOrg(req, 'billing.manage');
  if (access.viaFirmId !== null) throw new HttpError(404);
  return access;
}

/** Кантората и клиентът ѝ, създаден от нея, с пълномощното между тях (PENDING/ACTIVE). */
async function firmClient(req: Request) {
  const access = await requireOrg(req, 'mandates.manage');
  if (access.viaFirmId !== null) throw new HttpError(404);
  const clientId = String(req.params['clientId']);
  if (!isId(clientId)) throw new HttpError(404);
  const [firm, client, mandate] = await Promise.all([
    prisma.organization.findUniqueOrThrow({
      where: { id: access.organizationId },
      select: ORG_SELECT,
    }),
    prisma.organization.findUnique({ where: { id: clientId }, select: ORG_SELECT }),
    prisma.clientMandate.findUnique({
      where: { firmId_clientId: { firmId: access.organizationId, clientId } },
      select: { id: true, status: true },
    }),
  ]);
  if (firm.kind !== 'ACCOUNTING_FIRM' || !client || !mandate || mandate.status === 'REVOKED') {
    throw new HttpError(404);
  }
  if (client.createdByFirmId !== firm.id) throw new HttpError(404);
  return { access, firm, client, mandate };
}

const field = (body: unknown, key: string): string => {
  const value = (body as Record<string, unknown> | undefined)?.[key];
  return typeof value === 'string' ? value.slice(0, 400) : '';
};

function uploadedFiles(req: Request): Array<{ originalName: string; buffer: Buffer }> {
  const files = (req.files as Express.Multer.File[] | undefined) ?? [];
  return files.map((file) => ({ originalName: file.originalname, buffer: file.buffer }));
}

async function history(organizationId: string) {
  return prisma.verificationRequest.findMany({
    where: { organizationId },
    orderBy: { createdAt: 'desc' },
    take: 5,
    select: {
      id: true,
      status: true,
      createdAt: true,
      decidedAt: true,
      decisionNote: true,
      files: { select: { fileName: true, deletedAt: true }, orderBy: { position: 'asc' } },
    },
  });
}

export function appVerificationRouter(): Router {
  const router = Router();

  router.get('/app/o/:orgId/proverka', async (req, res) => {
    const access = await requireOrg(req, 'documents.read');
    const org = await prisma.organization.findUniqueOrThrow({
      where: { id: access.organizationId },
      select: ORG_SELECT,
    });
    const canSubmit = access.viaFirmId === null && access.role === 'OWNER';
    res.render('app/verification', {
      org,
      mode: 'owner',
      firm: null,
      issuable: canIssue(org.verificationStatus),
      canSubmit,
      requests: canSubmit ? await history(org.id) : [],
      err: /^[a-zA-Z]{1,30}$/.test(String(req.query['greshka'] ?? ''))
        ? String(req.query['greshka'])
        : null,
      sent: req.query['izprateno'] === '1',
    });
  });

  router.post('/app/o/:orgId/proverka', submitLimiter, verificationUpload(), async (req, res) => {
    const access = await ownerAccess(req);
    const back = `/app/o/${access.organizationId}/proverka`;
    await submitFrom(req, res, back, {
      organizationId: access.organizationId,
      viaFirmId: null,
      mandateId: null,
      applicant: field(req.body, 'applicant') === 'PROXY' ? 'PROXY' : 'REPRESENTATIVE',
    });
  });

  router.get('/app/o/:orgId/proverka/obrazets/:kind', async (req, res) => {
    const access = await ownerAccess(req);
    const kind = String(req.params['kind']).replace(/\.pdf$/, '') as TemplateKind;
    if (!TEMPLATE_KINDS.includes(kind) || kind === 'palnomoshtno-kantora') throw new HttpError(404);
    const org = await prisma.organization.findUniqueOrThrow({
      where: { id: access.organizationId },
      select: ORG_SELECT,
    });
    if (!org.verificationCode) throw new HttpError(404);
    await sendTemplate(res, kind, org, null, req.principal!.user);
  });

  // Кантората: пълномощното от клиента си (SPEC 106).
  router.get('/app/o/:orgId/klienti/:clientId/palnomoshtno', async (req, res) => {
    const { firm, client } = await firmClient(req);
    res.render('app/verification', {
      org: client,
      mode: 'firm',
      firm,
      issuable: canIssue(client.verificationStatus),
      canSubmit: client.verificationStatus === 'REQUIRED',
      requests: await history(client.id),
      err: /^[a-zA-Z]{1,30}$/.test(String(req.query['greshka'] ?? ''))
        ? String(req.query['greshka'])
        : null,
      sent: req.query['izprateno'] === '1',
    });
  });

  router.get('/app/o/:orgId/klienti/:clientId/palnomoshtno.pdf', async (req, res) => {
    const { firm, client } = await firmClient(req);
    if (!client.verificationCode) throw new HttpError(404);
    await sendTemplate(res, 'palnomoshtno-kantora', client, firm, req.principal!.user);
  });

  router.post(
    '/app/o/:orgId/klienti/:clientId/palnomoshtno',
    submitLimiter,
    verificationUpload(),
    async (req, res) => {
      const { firm, client, mandate } = await firmClient(req);
      const back = `/app/o/${firm.id}/klienti/${client.id}/palnomoshtno`;
      await submitFrom(req, res, back, {
        organizationId: client.id,
        viaFirmId: firm.id,
        mandateId: mandate.id,
        applicant: 'FIRM',
      });
    },
  );

  return router;
}

async function submitFrom(
  req: Request,
  res: Response,
  back: string,
  target: {
    organizationId: string;
    viaFirmId: string | null;
    mandateId: string | null;
    applicant: 'REPRESENTATIVE' | 'PROXY' | 'FIRM';
  },
): Promise<void> {
  const status = uploadStatus(req);
  if (status !== 'ok') {
    return res.redirect(303, `${back}?greshka=${status === 'tooLarge' ? 'tooLarge' : 'badType'}`);
  }
  if (field(req.body, 'declaration') !== 'on') {
    return res.redirect(303, `${back}?greshka=declaration`);
  }
  try {
    await submitVerification({
      ...target,
      actorId: req.principal!.user.id,
      representativeName: field(req.body, 'representative'),
      signing: field(req.body, 'signing') === 'QES' ? 'QES' : 'HANDWRITTEN',
      files: uploadedFiles(req),
    });
  } catch (error) {
    if (!(error instanceof VerificationError)) throw error;
    if (error.code === 'notFound') throw new HttpError(404);
    return res.redirect(303, `${back}?greshka=${error.code}`);
  }
  kickOutbox();
  res.redirect(303, `${back}?izprateno=1`);
}

async function sendTemplate(
  res: Response,
  kind: TemplateKind,
  org: {
    legalName: string;
    eik: string | null;
    addressStreet: string;
    addressCity: string;
    postalCode: string;
    verificationCode: string | null;
  },
  firm: {
    legalName: string;
    eik: string | null;
    addressStreet: string;
    addressCity: string;
    postalCode: string;
  } | null,
  user: { name: string; email: string },
): Promise<void> {
  const cfg = config();
  const pdf = await renderVerificationTemplate(
    kind,
    {
      legalName: org.legalName,
      eik: org.eik,
      address: address(org),
      code: org.verificationCode!,
      applicantName: user.name,
      applicantEmail: user.email,
      firm: firm ? { legalName: firm.legalName, eik: firm.eik, address: address(firm) } : null,
      policyUrl: `${cfg.PUBLIC_BASE_URL}/poveritelnost`,
    },
    { fontRoot: cfg.PDF_FONT_ROOT },
  );
  res
    .set('Cache-Control', 'no-store')
    .set('Content-Disposition', `attachment; filename="${kind}-${org.eik ?? 'firma'}.pdf"`)
    .type('application/pdf')
    .send(pdf);
}
