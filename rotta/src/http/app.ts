import express, { type NextFunction, type Request, type Response } from 'express';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import { errorHandler } from './errors.js';
import { officeSession, payrollScope, sameOrigin } from './guards.js';
import { authRoutes } from './routes/auth.js';
import { meRoute } from './routes/me.js';
import { driverReportRoutes } from './routes/driver-reports.js';
import { memberRoutes } from './routes/members.js';
import { registryRoutes } from './routes/registry.js';
import { driverOfficeRoutes } from './routes/drivers.js';
import { tripRoutes } from './routes/trips.js';
import { tripStopRoutes } from './routes/trip-stops.js';
import { positionRoutes } from './routes/positions.js';
import { fileRoutes } from './routes/files.js';
import { complianceRoutes } from './routes/compliance.js';
import { readReceiptRoutes } from './routes/read-receipts.js';
import { exportRoutes } from './routes/exports.js';
import { closureRoutes } from './routes/closure.js';
import { driverHoursRoutes } from './routes/driver-hours.js';
import { payrollRoutes } from './routes/payroll.js';
import { payrollMonthRoutes } from './routes/payroll-months.js';
import { driverRoutes } from './routes/driver.js';
import { driverPrivacyRoutes } from './routes/driver-privacy.js';
import { driverAuthRoutes } from './routes/driver-auth.js';
import { publicRoutes } from './routes/public.js';
import { boardRoutes } from './routes/board.js';
import { chatRoutes } from './routes/chat.js';
import { tripOptimizeRoutes } from './routes/trip-optimize.js';
import { palletRoutes } from './routes/pallets.js';
import { palletVoucherRoutes } from './routes/pallet-vouchers.js';
import { palletVoucherPrivacyRoutes } from './routes/pallet-voucher-privacy.js';
import { moduleRoutes } from './routes/modules.js';
import { tripAdrRoutes } from './routes/trip-adr.js';
import { tripSaveRoutes } from './routes/trip-save.js';
import { podEmailRoutes } from './routes/pod-email.js';
import { checklistRoutes, driverChecklistRoutes } from './routes/checklist.js';
import { driverRouteRoutes } from './routes/driver-route.js';
import { driverHistoryRoutes, reportRoutes } from './routes/history.js';
import { brandRoutes, driverBrandRoutes } from './routes/brand.js';
import { masterSettingsRoutes } from './routes/master-settings.js';
import { masterReleaseRoutes } from './routes/master-releases.js';
import { masterCompanyRoutes } from './routes/master-companies.js';
import { inviteRoutes } from './routes/invite.js';
import { billingRoutes } from './routes/billing.js';
import { masterBillingRoutes } from './routes/master-billing.js';
import { masterPaymentRoutes } from './routes/master-payments.js';
import { masterContractRoutes } from './routes/master-contracts.js';
import { masterTermsRoutes } from './routes/master-terms.js';
import { deadlineRoutes } from './routes/deadlines.js';
import { tachoRoutes } from './routes/tacho.js';
import { depotRoutes } from './routes/depot.js';
import { documentRoutes } from './routes/documents.js';
import { invoiceRoutes } from './routes/invoices.js';
import { contractRoutes } from './routes/contracts.js';
import { masterFuelRoutes } from './routes/master-fuel.js';
import { masterExciseRoutes } from './routes/master-excise.js';
import { vehicleTxRoutes } from './routes/vehicle-tx.js';
import { exciseRoutes } from './routes/excise.js';
import { costRoutes } from './routes/costs.js';
import { maintenanceRoutes } from './routes/maintenance.js';
import { receivableRoutes } from './routes/receivables.js';
import { carrierRoutes } from './routes/carriers.js';
import { assignmentRoutes } from './routes/assignments.js';
import { tripImportRoutes } from './routes/trip-import.js';
import { commesseRoutes } from './routes/commesse.js';
import { commessePriceRoutes } from './routes/commesse-price.js';
import { commesseDraftRoutes } from './routes/commesse-draft.js';
import { tariffRoutes } from './routes/tariffs.js';
import { tripCommesseRoutes } from './routes/trip-commesse.js';
import { planningRoutes } from './routes/planning.js';
import { commesseImportRoutes } from './routes/commesse-import.js';
import { registryImportRoutes } from './routes/registry-import.js';
import { portalOfficeRoutes, portalPublicRoutes } from './routes/portal.js';
import { landingRoutes } from './routes/landing.js';
import { legalRoutes } from './routes/legal.js';
import { revolutWebhookRoutes } from './routes/revolut-webhook.js';
import { publicApiRoutes } from './routes/public-api.js';
import { apiKeyRoutes } from './routes/api-keys.js';
import { webhookRoutes } from './routes/webhooks.js';
import { sdiRoutes } from './routes/sdi.js';
import { telematicsRoutes } from './routes/telematics.js';
import { sdiInboxRoutes } from './routes/sdi-inbox.js';
import { webhookDeliveryRoutes } from './routes/webhook-deliveries.js';
import { subscriptionGuard } from './subscription.js';
import { appUpdateRoutes } from './routes/app-update.js';
import { driverChatRoutes } from './routes/driver-chat.js';
import { eventRoutes } from './routes/events.js';
import { driverEventRoutes } from './routes/driver-events.js';
import { driverDeliveryRoutes, deliveryRoutes } from './routes/deliveries.js';
import { webRoutes } from './routes/web.js';
import { DriverEvents } from '../services/driver-events.js';
import { OfficeEvents } from '../services/events.js';
import { nowOf, settingsOf, type AppDeps } from './deps.js';
import { deliverNow } from '../push/deliver.js';
import type { SignalHook } from '../services/driver-events.js';

export type { AppDeps } from './deps.js';

/**
 * Push веднага след сигнала (SPEC инв. 87): извън заявката, с try/catch — грешка тук оставя задачата на worker-а
 * и не стига до клиента.
 */
function pushNow(deps: AppDeps): SignalHook {
  return (_companyId, driverIds, live) => {
    void (async () => {
      try {
        const push = deps.push ?? (await settingsOf(deps).pushProvider());
        await deliverNow(deps.db, push, driverIds, live, nowOf(deps));
      } catch (e) {
        deps.logger.error({ kind: e instanceof Error ? e.name : typeof e }, 'push веднага падна');
      }
    })();
  };
}

/**
 * Редът на middleware-ите е част от сигурността: заглавки → health/публично → шофьорското API (Bearer, без
 * бисквитки) → офисът (бисквитка + Origin + сесия, ролята от базата при всяка заявка) → грешки.
 */
export function createApp(input: AppDeps): express.Express {
  // Една шина за сигналите към офиса за цялото приложение (SPEC инв. 47).
  const deps: AppDeps = {
    ...input,
    events: input.events ?? new OfficeEvents(),
    driverEvents: input.driverEvents ?? new DriverEvents(),
    settings: settingsOf(input),
  };
  const { config } = deps;
  if (!input.driverEvents) deps.driverEvents?.onSignal(pushNow(deps));
  const app = express();
  app.disable('x-powered-by');
  if (config.trustProxy) app.set('trust proxy', 1);

  app.use(
    helmet({
      contentSecurityPolicy: {
        useDefaults: true,
        directives: {
          'default-src': ["'self'"],
          'script-src': ["'self'"],
          'style-src': ["'self'"],
          'img-src': ["'self'", 'data:', 'blob:'],
          'connect-src': ["'self'"],
          // MapLibre пуска worker-а си от blob: (картата, SPEC инв. 75).
          'worker-src': ["'self'", 'blob:'],
          'child-src': ["'self'", 'blob:'],
          'form-action': ["'self'"],
          'frame-ancestors': ["'none'"],
        },
      },
      strictTransportSecurity: { maxAge: 63_072_000, includeSubDomains: true },
      referrerPolicy: { policy: 'no-referrer' },
      crossOriginResourcePolicy: { policy: 'same-origin' },
    }),
  );
  // Приложението и линковете за клиенти не са за търсачките (SPEC инв. 30).
  app.use((_req, res, next) => {
    res.setHeader('X-Robots-Tag', 'noindex, nofollow, noarchive');
    next();
  });

  app.get('/health', async (_req, res) => {
    const ok = await deps.db.$queryRaw`SELECT 1`.then(
      () => true,
      () => false,
    );
    res.status(ok ? 200 : 503).json({ ok, app: 'rotta' });
  });

  app.use(publicRoutes(deps));
  app.use(portalPublicRoutes(deps));
  // Публичната страница, robots, sitemap, llms.txt (SPEC инв. 76) — `/` само без сесия.
  app.use(landingRoutes(deps));
  // Условията и договорът по чл. 28 за онлайн приемането — публични (SPEC инв. 67).
  app.use(legalRoutes());
  // API отговорите са лични и динамични: временни пароли, токени, данни — нищо в кеш (инв. 46).
  app.use('/api', (_req: Request, res: Response, next: NextFunction) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
  });
  // Revolut: без сесия и без бисквитки, суровото тяло за подписа (SPEC инв. 66).
  app.use('/api', revolutWebhookRoutes(deps));
  // Публичното API: Bearer ключ на фирмата, без бисквитки и без CORS (SPEC инв. 104).
  app.use('/api/public/v1', publicApiRoutes(deps));
  app.use('/api/driver/v1', driverAuthRoutes(deps));
  app.use('/api/driver/v1', driverRoutes(deps));
  app.use('/api/driver/v1', driverPrivacyRoutes(deps));
  app.use('/api/driver/v1', driverChatRoutes(deps));
  app.use('/api/driver/v1', driverChecklistRoutes(deps));
  app.use('/api/driver/v1', driverRouteRoutes(deps));
  app.use('/api/driver/v1', driverHistoryRoutes(deps));
  app.use('/api/driver/v1', driverDeliveryRoutes(deps));
  app.use('/api/driver/v1', driverEventRoutes(deps));
  app.use('/api/driver/v1', appUpdateRoutes(deps));
  app.use('/api/driver/v1', driverBrandRoutes(deps));
  app.use('/api/driver/v1', driverHoursRoutes(deps));

  const office = express.Router();
  office.use(express.json({ limit: '1mb' }));
  office.use(cookieParser());
  office.use(sameOrigin(config.appOrigin));
  office.use('/auth', authRoutes(deps));
  office.use(inviteRoutes(deps));
  office.use(officeSession(deps));
  // Консултантът по заплатите — само Presenze (SPEC инв. 91), преди всичко останало.
  office.use(payrollScope);
  office.use(subscriptionGuard(deps));
  office.use(meRoute(deps));
  office.use(eventRoutes(deps));
  office.use(boardRoutes(deps));
  office.use(chatRoutes(deps));
  office.use(memberRoutes(deps));
  office.use(driverOfficeRoutes(deps));
  office.use(registryRoutes(deps));
  office.use(deadlineRoutes(deps));
  office.use(tachoRoutes(deps));
  office.use(documentRoutes(deps));
  office.use(depotRoutes(deps));
  office.use(invoiceRoutes(deps));
  office.use(contractRoutes(deps));
  office.use(costRoutes(deps));
  office.use(maintenanceRoutes(deps));
  office.use(receivableRoutes(deps));
  office.use(carrierRoutes(deps));
  office.use(assignmentRoutes(deps));
  office.use(deliveryRoutes(deps));
  office.use(portalOfficeRoutes(deps));
  office.use(tripImportRoutes(deps));
  office.use(commesseImportRoutes(deps));
  office.use(commessePriceRoutes(deps));
  office.use(commesseDraftRoutes(deps));
  office.use(commesseRoutes(deps));
  office.use(tripCommesseRoutes(deps));
  office.use(planningRoutes(deps));
  office.use(tariffRoutes(deps));
  office.use(registryImportRoutes(deps));
  office.use(tripRoutes(deps));
  office.use(tripStopRoutes(deps));
  office.use(tripSaveRoutes(deps));
  office.use(tripOptimizeRoutes(deps));
  office.use(tripAdrRoutes(deps));
  office.use(moduleRoutes(deps));
  office.use(apiKeyRoutes(deps));
  office.use(webhookRoutes(deps));
  office.use(sdiRoutes(deps));
  office.use(sdiInboxRoutes(deps));
  office.use(telematicsRoutes(deps));
  office.use(webhookDeliveryRoutes(deps));
  office.use(palletRoutes(deps));
  office.use(palletVoucherRoutes(deps));
  office.use(palletVoucherPrivacyRoutes(deps));
  office.use(vehicleTxRoutes(deps));
  office.use(exciseRoutes(deps));
  office.use(podEmailRoutes(deps));
  office.use(checklistRoutes(deps));
  office.use(driverReportRoutes(deps));
  office.use(reportRoutes(deps));
  office.use(positionRoutes(deps));
  office.use(fileRoutes(deps));
  office.use(masterSettingsRoutes(deps));
  office.use(masterReleaseRoutes(deps));
  office.use(masterCompanyRoutes(deps));
  office.use(masterBillingRoutes(deps));
  office.use(masterPaymentRoutes(deps));
  office.use(masterContractRoutes(deps));
  office.use(masterTermsRoutes(deps));
  office.use(masterFuelRoutes(deps));
  office.use(masterExciseRoutes(deps));
  office.use(billingRoutes(deps));
  office.use(complianceRoutes(deps));
  office.use(readReceiptRoutes(deps));
  office.use(brandRoutes(deps));
  office.use(exportRoutes(deps));
  office.use(closureRoutes(deps));
  office.use(payrollRoutes(deps));
  office.use(payrollMonthRoutes(deps));
  app.use('/api/v1', office);
  if (config.webDir) app.use(webRoutes(config.webDir));

  app.use((_req: Request, res: Response, _next: NextFunction) => {
    res.status(404).json({ error: 'NOT_FOUND' });
  });
  app.use(errorHandler(deps.logger));
  return app;
}
