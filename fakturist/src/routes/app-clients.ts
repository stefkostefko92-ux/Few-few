import { newOrganizationVerification } from '../verification/status.js';
import { Prisma } from '@prisma/client';
import { Router } from 'express';
import { z } from 'zod';
import { isIsoDate } from '../time.js';
import { LEGAL_DOCUMENTS } from '../legal/documents.js';
import { prisma } from '../db.js';
import { planLimits } from '../billing/entitlements.js';
import { audit } from '../audit.js';
import { HttpError, requireOrg } from '../auth/guards.js';
import { OrganizationDataSchema } from '../accounts/register.js';
import { decideMandate } from '../accounts/mandates.js';
import { inviteOwnerByFirm, TransferError } from '../accounts/transfer.js';
import { kickOutbox } from '../mail/outbox.js';
import { param } from './app-shared.js';
import { DEFAULT_SERIES_NAME } from '../system-text.js';

/**
 * Пълномощните (фирмата решава за кантори, които издават от нейно име) и фирмите-клиенти на кантората.
 * Собствеността на фирма-клиент е на собственика ѝ: кантората го кани (при добавяне или по-късно), а
 * сама работи по пълномощно, след като той го потвърди. Пазачът requireUser е в appRouter.
 */
export function appClientsRouter(): Router {
  const router = Router();

  // --- Фирма: пълномощни на кантори, които издават от нейно име --------------------------------------
  router.get('/app/o/:orgId/palnomoshtni', async (req, res) => {
    const access = await requireOrg(req, 'mandates.manage');
    const [org, mandates] = await Promise.all([
      prisma.organization.findUniqueOrThrow({ where: { id: access.organizationId } }),
      prisma.clientMandate.findMany({
        where: { clientId: access.organizationId },
        include: { firm: { select: { legalName: true, eik: true } } },
        orderBy: { createdAt: 'desc' },
      }),
    ]);
    res.render('app/mandates', { org, mandates });
  });

  router.post('/app/o/:orgId/palnomoshtni/:mandateId/:decision', async (req, res) => {
    const access = await requireOrg(req, 'mandates.manage');
    if (access.viaFirmId) throw new HttpError(404);
    const decision =
      req.params['decision'] === 'potvardi'
        ? 'approve'
        : req.params['decision'] === 'ottegli'
          ? 'revoke'
          : null;
    if (!decision) throw new HttpError(404);
    await decideMandate({
      mandateId: param(req, 'mandateId'),
      actorId: req.principal!.user.id,
      decision,
      clientOrgId: access.organizationId,
    });
    res.redirect(303, `/app/o/${access.organizationId}/palnomoshtni`);
  });

  // --- Кантора: фирми-клиенти по пълномощно ----------------------------------------------------------
  router.get('/app/o/:orgId/klienti/nov', async (req, res) => {
    const access = await requireOrg(req, 'mandates.manage');
    const firm = await prisma.organization.findUniqueOrThrow({
      where: { id: access.organizationId },
    });
    if (firm.kind !== 'ACCOUNTING_FIRM') throw new HttpError(404);
    res.render('app/client-new', { firm, errors: {}, values: {} });
  });

  router.post('/app/o/:orgId/klienti/nov', async (req, res) => {
    const access = await requireOrg(req, 'mandates.manage');
    const firm = await prisma.organization.findUniqueOrThrow({
      where: { id: access.organizationId },
    });
    if (firm.kind !== 'ACCOUNTING_FIRM') throw new HttpError(404);
    const parsed = OrganizationDataSchema.and(
      z.object({
        documentRef: z.string().trim().min(3).max(100),
        validFrom: z.string().refine(isIsoDate, { message: 'validDate' }),
        // Имейлът на собственика — по избор; поканата тръгва в същата транзакция.
        ownerEmail: z.string().trim().max(254).optional(),
        // Кантората е обработващ на клиента си, а ние — подобработващ (т. 1а от договора за обработване).
        processorDeclaration: z.literal('on', { message: 'processorDeclaration' }),
      }),
    ).safeParse(req.body);
    if (!parsed.success) {
      const errors: Record<string, string> = {};
      for (const issue of parsed.error.issues)
        errors[String(issue.path[0] ?? 'form')] ??= issue.message;
      return res.status(400).render('app/client-new', { firm, errors, values: req.body });
    }
    const data = parsed.data;
    const refuse = (errors: Record<string, string>) =>
      res.status(400).render('app/client-new', { firm, errors, values: req.body });
    // Пълномощно към себе си няма (одит 3, №19).
    if (data.eik === firm.eik) return refuse({ eik: 'ownEik' });
    // Кантора без платен абонамент: първите N фирми-клиенти от плана; следващите — с поръчка на плана
    // (таксата е на фирма-клиент, src/billing/orders.ts).
    const limits = await planLimits(prisma, firm.id);
    if (limits.includedClientCompanies !== null && !limits.paid) {
      const clients = await prisma.clientMandate.count({
        where: {
          firmId: firm.id,
          status: { in: ['PENDING', 'ACTIVE'] },
          client: { eik: { not: data.eik } },
        },
      });
      if (clients >= limits.includedClientCompanies) {
        return refuse({ form: 'clientLimit' });
      }
    }
    type Outcome = 'added' | 'invited' | 'hasOwner' | 'existing';
    let outcome: Outcome;
    try {
      outcome = await prisma.$transaction(async (tx): Promise<Outcome> => {
        const existing = await tx.organization.findUnique({ where: { eik: data.eik } });
        // Пълномощното винаги започва като PENDING: потвърждава го собственикът на фирмата (ако има профил)
        // или мастър акаунтът след проверка на писменото пълномощно — кантора не може сама да присвои ЕИК.
        const client =
          existing ??
          (await tx.organization.create({
            data: {
              kind: 'COMPANY',
              legalName: data.legalName,
              eik: data.eik,
              vatNumber: data.vatNumber ?? null,
              addressStreet: data.addressStreet,
              addressCity: data.addressCity,
              postalCode: data.postalCode,
              iban: data.iban || null,
              eAddressScheme: data.vatNumber ? '9926' : null,
              eAddressValue: data.vatNumber ?? null,
              createdByFirmId: firm.id,
              // Клиент, създаден от кантора — проверява се по пълномощното ѝ (SPEC 106).
              ...newOrganizationVerification(),
            },
          }));
        if (!existing) {
          await tx.documentSeries.create({
            data: {
              organizationId: client.id,
              name: DEFAULT_SERIES_NAME,
              rangeStart: 1n,
              rangeEnd: 9_999_999_999n,
              nextNumber: 1n,
              isDefault: true,
            },
          });
        }
        // Действащо пълномощно не се пипа: номерът и датата му са в PDF-ите на вече издадените документи,
        // а промяна иска ново потвърждение. Оттеглено — новата заявка го връща за потвърждение (PENDING).
        const current = await tx.clientMandate.findUnique({
          where: { firmId_clientId: { firmId: firm.id, clientId: client.id } },
          select: { status: true },
        });
        const terms = {
          documentRef: data.documentRef,
          validFrom: new Date(`${data.validFrom}T00:00:00Z`),
        };
        const mandate = await tx.clientMandate.upsert({
          where: { firmId_clientId: { firmId: firm.id, clientId: client.id } },
          create: {
            firmId: firm.id,
            clientId: client.id,
            status: 'PENDING',
            ...terms,
            createdById: req.principal!.user.id,
          },
          update:
            current?.status === 'ACTIVE' ? {} : { ...terms, status: 'PENDING', revokedAt: null },
        });
        // Декларацията на кантората (т. 1а от договора за обработване) — записана за фирмата-клиент.
        await tx.legalAcceptance.create({
          data: {
            userId: req.principal!.user.id,
            organizationId: client.id,
            document: 'dpa',
            version: LEGAL_DOCUMENTS.dpa.version,
          },
        });
        await audit(tx, {
          actorId: req.principal!.user.id,
          organizationId: client.id,
          action: 'mandate.requested',
          targetType: 'ClientMandate',
          targetId: mandate.id,
          details: { firmId: firm.id },
        });
        // Фирма със собственик: пълномощното чака неговото потвърждение, покана не се праща.
        const owned =
          (await tx.membership.count({ where: { organizationId: client.id, role: 'OWNER' } })) > 0;
        if (owned) return 'hasOwner';
        // Вече съществуваща фирма без собственик: пълномощното чака мастъра, покана не се праща.
        if (existing) return 'existing';
        if (!data.ownerEmail) return 'added';
        await inviteOwnerByFirm(tx, {
          firmId: firm.id,
          clientId: client.id,
          email: data.ownerEmail,
          actorId: req.principal!.user.id,
        });
        return 'invited';
      });
    } catch (error) {
      // Двоен клик: другата заявка вече е добавила фирмата (уникалният ЕИК или пълномощно; одит 3, №16).
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        return refuse({ form: 'duplicate' });
      }
      if (!(error instanceof TransferError)) throw error;
      return refuse({ ownerEmail: error.code });
    }
    if (outcome === 'invited') kickOutbox();
    res.redirect(303, `/app?klient=${outcome}`);
  });

  // --- Кантора: покана към собственика на фирма-клиент (по-късно или наново) -------------------------
  router.post('/app/o/:orgId/klienti/:mandateId/pokana', async (req, res) => {
    const access = await requireOrg(req, 'mandates.manage');
    if (access.viaFirmId) throw new HttpError(404);
    const mandate = await prisma.clientMandate.findFirst({
      where: { id: param(req, 'mandateId'), firmId: access.organizationId },
      select: { clientId: true },
    });
    if (!mandate) throw new HttpError(404);
    const body = req.body as Record<string, unknown>;
    let result = 'ok';
    try {
      await prisma.$transaction((tx) =>
        inviteOwnerByFirm(tx, {
          firmId: access.organizationId,
          clientId: mandate.clientId,
          email: typeof body['email'] === 'string' ? body['email'] : '',
          actorId: req.principal!.user.id,
        }),
      );
      kickOutbox();
    } catch (error) {
      if (!(error instanceof TransferError)) throw error;
      result = error.code;
    }
    res.redirect(303, `/app?pokana=${result}`);
  });

  return router;
}
