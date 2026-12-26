import type { Server } from 'node:http';
import { diagnose } from './ai/orchestrator.js';
import { createApp, type Diagnoser } from './app.js';
import { CircuitBreaker, CircuitOpenError } from './ai/breaker.js';
import { attachmentsEnabled, loadConfig, mfaKey, redisEnabled } from './config.js';
import { loadRetentionConfig } from './config-retention.js';
import {
  AiDisabledError,
  AiRuntime,
  PlatformEmbeddingModel,
} from './services/platform/ai-runtime.js';
import type { PlatformDeps } from './services/platform/deps.js';
import { retentionEnvDefaults, uploadMaxBytes } from './services/platform/limits.js';
import { MailRuntime } from './services/platform/mail-runtime.js';
import type { EmailRuntimeConfig } from './services/platform/runtime-types.js';
import { platformEnvDefaults, platformProviderFrom } from './services/platform/setup.js';
import { probeVertex, vertexBundle } from './services/platform/vertex.js';
import { loadIntegrationsConfig } from './config-integrations.js';
import { loadSsoConfig } from './config-sso.js';
import { createDbClients, ensureDbRoles } from './db/clients.js';
import { createLogger } from './logger.js';
import { instrumentDiagnoser, meteredScanner } from './observability/ai.js';
import { helpdeskHooks } from './observability/helpdesk.js';
import { BREAKER_STATE_VALUE, createMetrics, type BreakerName } from './observability/catalog.js';
import { startMetricsServer } from './observability/server.js';
import type { AttachmentDeps } from './services/attachments.js';
import { BrevoMailer } from './services/email/mailer.js';
import { EmailWorker } from './services/email/worker.js';
import { integrationsFrom } from './services/integrations/setup.js';
import { systemTxtResolver } from './services/sso/domains.js';
import { SecretBox } from './services/sso/secret.js';
import type { SsoDeps } from './services/sso/types.js';
import { EmbeddingIndexer } from './store/embeddings.js';
import { ClamdScanner } from './storage/antivirus.js';
import { attachmentStoreFrom } from './storage/factory.js';
import { RealtimeHub } from './realtime/hub.js';
import { PrismaKnowledgeStore } from './store/knowledge.js';
import { knowledgeSnapshotId } from './store/snapshot.js';
import { wireScaling } from './scale.js';

const config = loadConfig();
const ssoEnv = loadSsoConfig();
const logger = createLogger(config.LOG_LEVEL);
// Две връзки (NFR-03, RLS): `db` — chatchat_app под политиките с клиента на работата; `system` —
// chatchat_system само за задачите през клиенти (outbox-ите, прегледът на векторите).
const clients = createDbClients(config);
const { db, system } = clients;
await ensureDbRoles(clients, config, logger);
// Метриките се събират винаги (евтино, в паметта); изнасят се само с METRICS_PORT.
const metrics = createMetrics();

/** Breaker към Vertex (NFR-07) — преходите в лога и метриките, бързите откази само в метриките. */
function breakerFor(name: BreakerName): CircuitBreaker {
  metrics.breakerState.set({ breaker: name }, BREAKER_STATE_VALUE.closed);
  return new CircuitBreaker({
    name,
    failureThreshold: config.AI_BREAKER_FAILURES,
    cooldownMs: config.AI_BREAKER_COOLDOWN_SECONDS * 1000,
    onTransition: (to, from) => {
      metrics.breakerState.set({ breaker: name }, BREAKER_STATE_VALUE[to]);
      metrics.breakerTransitions.inc({ breaker: name, to });
      const level = to === 'open' ? 'warn' : 'info';
      logger[level]({ breaker: name, from, to }, 'circuit breaker');
    },
    onReject: () => metrics.breakerRejections.inc({ breaker: name }),
  });
}

// Мастър панелът (docs/specs/platform-settings.md): панел > .env > подразбиране; другите процеси
// виждат промяната по версията. Имейлът, AI, ретенцията, таваните и марката четат оттук.
const { provider: platform, keyring: settingsKeyring } = await platformProviderFrom(
  system,
  platformEnvDefaults(config, retentionEnvDefaults(loadRetentionConfig())),
  logger,
);

// AI по настройките на панела: нов клиент към Vertex при смяна; breaker-ите са за процеса.
// Изключен/непълен → /chat/messages 503 (fail-closed); embeddings — fail-open (лексикално).
const modelBreaker = breakerFor('vertex_messages');
const embedBreaker = breakerFor('vertex_embeddings');
const ai = new AiRuntime(platform, (cfg) => {
  // Нова настройка (напр. поправен ключ) — отказите на старата не държат чата затворен.
  modelBreaker.reset();
  embedBreaker.reset();
  return vertexBundle(cfg, {
    timeoutMs: config.AI_TIMEOUT_MS,
    embeddingTimeoutMs: config.EMBEDDING_TIMEOUT_MS,
    modelBreaker,
    embedBreaker,
  });
});
const embedder = new PlatformEmbeddingModel(ai);
const store = new PrismaKnowledgeStore(db, {
  embedder,
  queryTimeoutMs: config.EMBEDDING_TIMEOUT_MS,
  onError: (err) => {
    // Отвореният breaker е вече в лога (прехода) и в метриките — не пълним лога при всеки въпрос.
    if (err instanceof CircuitOpenError) return;
    logger.warn(
      { err: (err as Error).name, status: (err as { status?: number }).status ?? null },
      'семантичното търсене е пропуснато — точно + пълнотекстово',
    );
  },
});
let indexer: EmbeddingIndexer | null = null;
// С Redis векторите са в worker-а (опашка `embed` + периодичен преглед) — не в процеса на API-то.
if (!redisEnabled(config)) {
  // Прегледът обикаля публикуваното знание на всички клиенти — системната роля.
  indexer = new EmbeddingIndexer(system, embedder, logger, config.EMBEDDING_SWEEP_SECONDS);
  indexer.start();
}
const diagnoser: Diagnoser = instrumentDiagnoser((input, signal) => {
  const current = ai.current();
  if (!current) throw new AiDisabledError();
  return diagnose(
    {
      store,
      model: current.bundle.model,
      snapshotId: () => knowledgeSnapshotId(db, input.scope.tenantId),
      config: { ...config, AI_MODEL: current.cfg.model },
    },
    input,
    signal,
  );
}, metrics);
if (!ai.available())
  logger.warn('AI е изключен (мастър панел / VERTEX_PROJECT_ID) — /chat/messages връща 503');

// Прикачени файлове: без хранилище — изключени; без антивирус — качването е изключено (503),
// а вече проверените файлове остават достъпни.
const scanner = config.CLAMAV_HOST
  ? meteredScanner(
      new ClamdScanner({
        host: config.CLAMAV_HOST,
        port: config.CLAMAV_PORT,
        timeoutMs: config.CLAMAV_TIMEOUT_MS,
      }),
      metrics,
    )
  : null;
let attachments: AttachmentDeps | null = null;
if (attachmentsEnabled(config)) {
  attachments = {
    // Шифровано в покой (NFR-03): FILES_KEK е проверен от config.ts — без него процесът не стига дотук.
    store: attachmentStoreFrom(config),
    scanner,
    urlKey: config.ATTACHMENT_URL_KEY,
    // Таваните от мастър панела — само по-ниски от твърдите.
    maxBytes: (kind) => uploadMaxBytes(platform.get(), kind),
  };
  if (!attachments.scanner) logger.warn('CLAMAV_HOST липсва — качването на файлове е изключено');
} else {
  logger.warn('ATTACHMENTS_DIR липсва — прикачените файлове са изключени');
}
// Имейл известия (Brevo, HTTPS) по мастър панела: ключът/подателят се четат при всяко изпращане;
// изключени → нищо не влиза в outbox-а и не се праща (известията в приложението работят).
const brevoFor = (cfg: EmailRuntimeConfig) =>
  new BrevoMailer({ ...cfg, apiUrl: config.BREVO_API_URL, timeoutMs: config.EMAIL_TIMEOUT_MS });
const mailRuntime = new MailRuntime(platform, brevoFor);
const mail = mailRuntime.policy;
const emailWorker = new EmailWorker(
  {
    db,
    system,
    mailer: mailRuntime,
    logger,
    baseUrl: config.PUBLIC_BASE_URL,
    maxAttempts: config.EMAIL_MAX_ATTEMPTS,
    get digestHour() {
      return platform.get().limits.digestHour.value;
    },
    enabled: () => mail.enabled(),
    productName: () => platform.get().brand.productName.value,
  },
  config.EMAIL_SWEEP_SECONDS,
);
emailWorker.start();
if (!mail.enabled()) logger.warn('имейл известията са изключени (мастър панел / BREVO_API_KEY)');
const platformDeps: PlatformDeps = {
  system,
  keyring: settingsKeyring,
  provider: platform,
  mailerFor: brevoFor,
  probeAi: (cfg) => probeVertex(cfg, 15_000),
  scanner,
};

// Интеграцията с helpdesk (FR-09, §14.4): само с INTEGRATION_KEK — тайните на конекторите са шифровани.
const integrations = integrationsFrom(
  loadIntegrationsConfig(),
  config.PUBLIC_BASE_URL,
  db,
  system,
  logger,
  () => helpdeskHooks(metrics),
);
if (integrations) integrations.worker.start();
else logger.warn('INTEGRATION_KEK липсва — интеграцията с helpdesk е изключена');
// Единният вход (OIDC / Entra ID): без SSO_KEK — изключен (503 sso_unavailable), паролата работи.
const sso: SsoDeps | null = ssoEnv.keys
  ? {
      box: new SecretBox(ssoEnv.keys.current, ssoEnv.keys.previous),
      timeoutSeconds: ssoEnv.timeoutSeconds,
      entraAuthority: 'https://login.microsoftonline.com',
      allowInsecureHttp: false,
      resolveTxt: systemTxtResolver(ssoEnv.timeoutSeconds),
    }
  : null;
if (!sso) logger.warn('SSO_KEK липсва — единният вход (OIDC) е изключен');

// Един хъб за SSE на процес; с REDIS_URL хъбовете на инстанциите си говорят през pub/sub (scale.ts).
const hub = new RealtimeHub({
  onError: (err) =>
    logger.warn({ errName: err instanceof Error ? err.name : 'unknown' }, 'поток в реално време'),
  onPublished: (type, result, seconds) => {
    metrics.realtimeEvents.inc({ type, result });
    if (result === 'delivered') metrics.realtimeDelivery.observe(undefined, seconds);
  },
  onRemoteDelivered: (_type, seconds) => metrics.realtimeDelivery.observe(undefined, seconds),
});
metrics.sseStreams.collect = () => metrics.sseStreams.set(undefined, hub.localSize());

// Опашките, хъбът между инстанциите, общите лимити и TOTP (NFR-06) — Redis или в процеса.
const scale = wireScaling(config, {
  db,
  system,
  logger,
  metrics,
  hub,
  store: attachments?.store ?? null,
  indexer,
});

const app = createApp({
  db,
  logger,
  publicOrigin: new URL(config.PUBLIC_BASE_URL).origin,
  trustProxy: config.TRUST_PROXY,
  privacyPolicyUrl: config.PRIVACY_POLICY_URL,
  sessions: {
    db,
    pepper: config.SESSION_PEPPER,
    ttlHours: config.SESSION_TTL_HOURS,
    secureCookies: config.NODE_ENV === 'production',
  },
  mfaKey: mfaKey(config),
  diagnose: diagnoser,
  onDocumentPublished: scale.onDocumentPublished,
  attachments,
  hub,
  evalReportsDir: config.EVAL_REPORTS_DIR,
  metrics,
  aiCircuit: () => (ai.available() ? modelBreaker.current : null),
  aiAvailable: () => ai.available(),
  platform: platformDeps,
  mail,
  integrations: integrations?.deps ?? null,
  sso,
  ingest: scale.ingest,
  ...(scale.totpReplay ? { totpReplay: scale.totpReplay } : {}),
  rateLimitStore: scale.rateLimitStore,
});

const server = app.listen(config.PORT, config.HOST, () => {
  logger.info(
    {
      host: config.HOST,
      port: config.PORT,
      ai: ai.available(),
      uploads: attachments?.scanner != null,
      email: mail.enabled(),
      settingsPanel: platform.available,
      helpdesk: integrations !== null,
      sso: sso !== null,
      filesEncrypted: attachments ? config.FILES_ENCRYPTION === 'on' : null,
      queue: scale.mode,
    },
    'chatchat слуша',
  );
});
// Хъбът се свързва с другите инстанции (Redis pub/sub); без Redis — нищо.
scale
  .start()
  .catch((err: unknown) =>
    logger.error({ errName: (err as Error).name }, 'реалното време между инстанциите не тръгна'),
  );

// Метриките — отделен слушател (по подразбиране изключен), никога публичният порт.
let metricsServer: Server | null = null;
if (config.METRICS_PORT > 0) {
  startMetricsServer(metrics.registry, {
    host: config.METRICS_HOST,
    port: config.METRICS_PORT,
    onError: (err) => logger.warn({ errName: err.name }, 'слушателят на метриките'),
  })
    .then((s) => {
      metricsServer = s;
      logger.info({ host: config.METRICS_HOST, port: config.METRICS_PORT }, 'метрики');
    })
    // Без метрики приложението работи — наблюдаемостта не сваля услугата.
    .catch((err: unknown) =>
      logger.error(
        { errName: (err as Error).name, code: (err as NodeJS.ErrnoException).code ?? null },
        'метриките не тръгнаха',
      ),
    );
}

function shutdown(signal: string): void {
  logger.info({ signal }, 'спиране');
  indexer?.stop();
  emailWorker.stop();
  platform.stop();
  integrations?.worker.stop();
  metricsServer?.close();
  // Отворените SSE потоци държат сървъра жив — затваряме ги, клиентите се връщат по REST.
  hub.closeAll();
  server.close(() => {
    scale
      .close()
      .catch(() => undefined)
      .then(() => clients.disconnect())
      .catch((err: unknown) => logger.error({ err }, 'грешка при затваряне на базата'))
      .finally(() => process.exit(0));
  });
  setTimeout(() => process.exit(1), 10_000).unref();
}
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
process.on('unhandledRejection', (err) => {
  logger.error({ err }, 'незаловено отхвърляне');
});
