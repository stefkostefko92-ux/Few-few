import { sofiaMonthStart, sofiaToday } from '../time.js';
import { Router } from 'express';
import { prisma } from '../db.js';
import { audit } from '../audit.js';
import { HttpError, requireMaster, requireUser } from '../auth/guards.js';
import {
  ADMIN_RESOURCES,
  countResource,
  getResource,
  listResource,
  MAX_PAGE,
  PAGE_SIZE,
  resourceBySlug,
} from '../admin/registry.js';
import { FEATURES, FEATURE_GROUPS } from '../features.js';
import { invalidatePublicPlans } from '../billing/public-plans.js';
import { money } from '../http/view.js';
import { transferStatus } from '../accounts/transfer.js';
import { adminQueue } from '../admin/queue.js';
import { adminSettingsRouter } from './admin-settings.js';
import { adminActionsRouter } from './admin-actions.js';
import { adminMastersRouter } from './admin-masters.js';
import { PlanForm } from '../admin/plan-form.js';
import { adminTerminationRouter } from './admin-termination.js';
import { adminGrantRouter } from './admin-grant.js';
import { adminHandoverRouter } from './admin-handover.js';
import { adminCompanyRouter } from './admin-company.js';
import { adminVerificationRouter } from './admin-verification.js';
import { adminHoldRouter } from './admin-hold.js';
import { grantView } from '../billing/grant.js';
import { adminAnnouncementsRouter } from './admin-announcements.js';
import { adminSourcesRouter } from './admin-sources.js';

/**
 * Регистърът по групи за менюто на панела (views/admin/_nav.ejs). „Планове“ са отделна връзка в главните,
 * затова не се повтарят в групата „Плащания“.
 */
const ADMIN_NAV = (['accounts', 'documents', 'billing', 'platform'] as const).map((id) => ({
  id,
  items: ADMIN_RESOURCES.filter((r) => r.group === id && r.slug !== 'plans').map((r) => ({
    slug: r.slug,
    label: r.label,
  })),
}));

/** Страницата от адреса: цяло число от 1 до тавана; всичко друго е първата. */
function pageOf(raw: unknown): number {
  const page = typeof raw === 'string' && /^\d{1,6}$/.test(raw) ? Number(raw) : 1;
  return Math.min(MAX_PAGE, Math.max(1, page));
}

function organizationOf(model: string, row: Record<string, unknown>): string | null {
  const id = model === 'Organization' ? row['id'] : row['organizationId'];
  return typeof id === 'string' ? id : null;
}

export function adminRouter(): Router {
  const router = Router();
  router.use('/admin', requireUser(), requireMaster());
  router.use('/admin', (_req, res, next) => {
    res.locals.adminNav = ADMIN_NAV;
    next();
  });
  router.use(adminSettingsRouter());
  router.use(adminActionsRouter());
  router.use(adminMastersRouter());
  router.use(adminTerminationRouter());
  router.use(adminGrantRouter());
  router.use(adminHandoverRouter());
  router.use(adminCompanyRouter());
  router.use(adminVerificationRouter());
  router.use(adminHoldRouter());
  router.use(adminSourcesRouter());
  router.use(adminAnnouncementsRouter());

  router.get('/admin', async (_req, res) => {
    const monthStart = sofiaMonthStart();
    const [counts, issuedThisMonth, firms, companies, revenue, recent] = await Promise.all([
      Promise.all(
        ADMIN_RESOURCES.map(async (r) => ({ resource: r, count: await countResource(r) })),
      ),
      prisma.document.count({ where: { status: 'ISSUED', issuedAt: { gte: monthStart } } }),
      prisma.organization.count({ where: { kind: 'ACCOUNTING_FIRM', deletedAt: null } }),
      prisma.organization.count({ where: { kind: 'COMPANY', deletedAt: null } }),
      prisma.payment.aggregate({
        where: { status: 'COMPLETED', paidAt: { gte: monthStart } },
        _sum: { amountCents: true },
      }),
      prisma.auditLog.findMany({ orderBy: { id: 'desc' }, take: 15 }),
    ]);
    const queue = await adminQueue();
    res.render('admin/dashboard', {
      queue,
      counts,
      issuedThisMonth,
      firms,
      companies,
      revenue: money(revenue._sum.amountCents ?? 0, 'EUR', res.locals.lang),
      recent,
    });
  });

  router.get('/admin/r/:slug', async (req, res) => {
    const resource = resourceBySlug(String(req.params['slug']));
    if (!resource) throw new HttpError(404);
    const q = typeof req.query['q'] === 'string' ? req.query['q'].slice(0, 100) : '';
    const page = pageOf(req.query['p']);
    const { rows, total } = await listResource(resource, q, page);
    res.render('admin/list', {
      resource,
      rows,
      total,
      q,
      page,
      pages: Math.max(1, Math.ceil(total / PAGE_SIZE)),
    });
  });

  router.get('/admin/r/:slug/:id', async (req, res) => {
    const resource = resourceBySlug(String(req.params['slug']));
    if (!resource) throw new HttpError(404);
    const row = await getResource(resource, String(req.params['id']).slice(0, 100));
    if (!row) throw new HttpError(404);
    // Достъпът на мастъра до данни на клиенти се записва (кой какво е отворил) — одитна следа.
    await prisma.$transaction((tx) =>
      audit(tx, {
        actorId: req.principal!.user.id,
        // Картата на самата фирма — в нейния одит, както прегледът на проверката ѝ.
        organizationId: organizationOf(resource.model, row),
        action: 'admin.viewed',
        targetType: resource.model,
        targetId: String(row['id'] ?? ''),
      }),
    );
    // Фирма без собственик (добавена от кантора) — картата показва прехвърлянето.
    const transfer =
      resource.model === 'Organization' ? await transferStatus(String(row['id'])) : null;
    // Картата на фирмата — и ръчно даденият план (SPEC 71).
    const grant = resource.model === 'Organization' ? await grantView(String(row['id'])) : null;
    // Проверката на фирмата (SPEC 105, 107): статусът и последната заявка — за „Отнеми“ и „Освободи ЕИК“.
    const verification =
      resource.model === 'Organization'
        ? await prisma.verificationRequest.findFirst({
            where: { organizationId: String(row['id']) },
            orderBy: { createdAt: 'desc' },
            select: { id: true, status: true, createdAt: true },
          })
        : null;
    // „Накратко“ в картата: кой е собственикът.
    const owners =
      resource.model === 'Organization'
        ? await prisma.membership.findMany({
            where: { organizationId: String(row['id']), role: 'OWNER' },
            select: { user: { select: { name: true, email: true } } },
          })
        : [];
    // Пълномощно към изтрита, прекратена или отказана фирма не се потвърждава — бутонът не се показва.
    const mandateBlocked =
      resource.model === 'ClientMandate' &&
      (await prisma.organization.count({
        where: {
          id: String(row['clientId']),
          OR: [
            { deletedAt: { not: null } },
            { terminatedAt: { not: null } },
            { verificationStatus: 'REJECTED' },
          ],
        },
      })) > 0;
    const planFlash = req.query['plan'];
    const error = typeof req.query['greshka'] === 'string' ? req.query['greshka'] : null;
    res.render('admin/record', {
      today: sofiaToday(),
      resource,
      row,
      transfer,
      grant,
      verification,
      owners,
      mandateBlocked,
      planFlash: planFlash === 'ok' || planFlash === 'ended' ? planFlash : null,
      revoked: req.query['otneta'] === '1',
      terminationDone: req.query['prekratyavane'] === '1',
      handoverDone: req.query['predadeno'] === '1',
      profileDone: req.query['danni'] === '1',
      verificationDone:
        req.query['proverkaFirma'] === 'otnemi' || req.query['proverkaFirma'] === 'osvobodi'
          ? String(req.query['proverkaFirma'])
          : null,
      holdDone:
        req.query['zadarzhane'] === 'vkl' || req.query['zadarzhane'] === 'izkl'
          ? String(req.query['zadarzhane'])
          : null,
      error: error && /^[a-zA-Z.]{1,40}$/.test(error) ? error : null,
      check:
        typeof req.query['proverka'] === 'string' && /^[a-zA-Z-]{1,40}$/.test(req.query['proverka'])
          ? req.query['proverka']
          : null,
    });
  });

  // --- Функции (глобално включване) ------------------------------------------------------------------
  router.get('/admin/funktsii', async (req, res) => {
    const flags = await prisma.featureFlag.findMany();
    const enabled = new Map(flags.map((flag) => [flag.code, flag.enabled]));
    res.render('admin/features', {
      features: FEATURES,
      groups: FEATURE_GROUPS,
      enabled,
      saved: req.query['ok'] === '1',
    });
  });

  router.post('/admin/funktsii', async (req, res) => {
    const body = req.body as Record<string, unknown>;
    const actorId = req.principal!.user.id;
    await prisma.$transaction(async (tx) => {
      for (const feature of FEATURES) {
        const enabled = body[`f_${feature.code}`] === 'on';
        await tx.featureFlag.upsert({
          where: { code: feature.code },
          create: { code: feature.code, enabled, updatedById: actorId },
          update: { enabled, updatedById: actorId },
        });
      }
      await audit(tx, { actorId, action: 'admin.features.saved' });
    });
    res.redirect(303, '/admin/funktsii?ok=1');
  });

  // --- Планове и цени --------------------------------------------------------------------------------
  router.get('/admin/planove/:code', async (req, res) => {
    const plan = await prisma.plan.findUnique({ where: { code: String(req.params['code']) } });
    if (!plan) throw new HttpError(404);
    res.render('admin/plan', {
      plan,
      features: FEATURES,
      errors: {},
      values: null,
      saved: req.query['ok'] === '1',
    });
  });

  router.post('/admin/planove/:code', async (req, res) => {
    const plan = await prisma.plan.findUnique({ where: { code: String(req.params['code']) } });
    if (!plan) throw new HttpError(404);
    const parsed = PlanForm.safeParse(req.body);
    if (!parsed.success) {
      const errors: Record<string, string> = {};
      for (const issue of parsed.error.issues)
        errors[String(issue.path[0] ?? 'form')] ??= issue.message;
      return res.status(400).render('admin/plan', {
        plan,
        features: FEATURES,
        errors,
        values: req.body as Record<string, unknown>,
        saved: false,
      });
    }
    const data = parsed.data;
    await prisma.$transaction(async (tx) => {
      await tx.plan.update({
        where: { id: plan.id },
        data: {
          nameBg: data.nameBg,
          nameEn: data.nameEn,
          priceMonthlyCents: data.priceMonthly,
          priceYearlyCents: data.priceYearly,
          perClientCompanyCents: data.perClientCompany,
          includedClientCompanies: data.includedClientCompanies,
          maxUsers: data.maxUsers,
          maxCompanies: data.maxCompanies,
          monthlyDocumentSoftLimit: data.monthlyDocumentSoftLimit,
          sortOrder: data.sortOrder,
          highlighted: data.highlighted,
          isPublic: data.isPublic,
          isActive: data.isActive,
          features: data.features,
        },
      });
      await audit(tx, {
        actorId: req.principal!.user.id,
        action: 'admin.plan.saved',
        targetType: 'Plan',
        targetId: plan.code,
        details: { priceMonthlyCents: data.priceMonthly, priceYearlyCents: data.priceYearly },
      });
    });
    invalidatePublicPlans();
    res.redirect(303, `/admin/planove/${plan.code}?ok=1`);
  });

  return router;
}
