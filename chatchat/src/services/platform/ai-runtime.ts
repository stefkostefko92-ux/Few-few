import { createHash } from 'node:crypto';
import { GoogleAuth } from 'google-auth-library';
import { EU_REGION } from '../../config.js';
import type { EmbeddingInput, EmbeddingModel, EmbeddingTask } from '../../ai/embeddings.js';
import type { EffectiveSettings } from './effective.js';
import type { PlatformConfigProvider } from './provider.js';
import type { AiRuntimeConfig } from './runtime-types.js';

/**
 * AI по настройките на мастър панела (AC-PS-08/09): при всяко извикване се чете ефективната
 * настройка; при смяна (проект, регион, ключ, модел) се сглобява нов клиент — старите заявки
 * довършват със стария. Изключен/непълен AI → `available()` е false (чатът 503 `ai_unavailable`,
 * fail-closed, без резервен доставчик). Регионът е проверен при записа; тук — второ заключване.
 */

export class AiDisabledError extends Error {
  constructor() {
    super('AI е изключен в мастър панела или не е настроен');
    this.name = 'AiDisabledError';
  }
}

/** Настройката, с която AI работи в момента (включен и пълен); иначе null. */
export function aiRuntimeConfig(eff: EffectiveSettings): AiRuntimeConfig | null {
  return eff.ai.enabled ? aiConfigOf(eff) : null;
}

/** Пълна ли е настройката, независимо от флага — „Провери връзката“ преди включване. */
export function aiConfigOf(eff: EffectiveSettings): AiRuntimeConfig | null {
  if (eff.ai.projectId.value === '' || !EU_REGION.test(eff.ai.region.value)) return null;
  return {
    projectId: eff.ai.projectId.value,
    region: eff.ai.region.value,
    model: eff.ai.model.value,
    embeddingModel: eff.ai.embeddingModel.value,
    credentials: eff.ai.serviceAccount.value,
  };
}

/** Ключът от панела като GoogleAuth (само в паметта); null → ADC. */
export function googleAuthFor(cfg: AiRuntimeConfig): GoogleAuth | undefined {
  if (!cfg.credentials) return undefined;
  return new GoogleAuth({
    credentials: {
      client_email: cfg.credentials.clientEmail,
      private_key: cfg.credentials.privateKey,
    },
    projectId: cfg.projectId,
    scopes: 'https://www.googleapis.com/auth/cloud-platform',
  });
}

/** Отпечатък на конфигурацията — нов клиент само при смяна (в паметта, никога в лог). */
function fingerprint(cfg: AiRuntimeConfig): string {
  return JSON.stringify([
    cfg.projectId,
    cfg.region,
    cfg.model,
    cfg.embeddingModel,
    cfg.credentials?.clientEmail ?? null,
    // Само отпечатък на частния ключ — самият ключ не стои в още едно поле в паметта.
    cfg.credentials ? createHash('sha256').update(cfg.credentials.privateKey).digest('hex') : null,
  ]);
}

export class AiRuntime<B> {
  private cache: { key: string; cfg: AiRuntimeConfig; bundle: B } | null = null;

  constructor(
    private readonly provider: PlatformConfigProvider,
    private readonly build: (cfg: AiRuntimeConfig) => B,
  ) {}

  available(): boolean {
    return aiRuntimeConfig(this.provider.get()) !== null;
  }

  /** Сглобеното за текущата настройка или null (изключено). */
  current(): { cfg: AiRuntimeConfig; bundle: B } | null {
    const cfg = aiRuntimeConfig(this.provider.get());
    if (!cfg) return null;
    const key = fingerprint(cfg);
    if (this.cache?.key !== key) this.cache = { key, cfg, bundle: this.build(cfg) };
    return { cfg: this.cache.cfg, bundle: this.cache.bundle };
  }
}

/**
 * Embeddings по текущата настройка — един обект за хранилището на знанието и индексатора, който
 * следва панела (`enabled()` → false при изключени AI/embeddings: търсенето е лексикално, fail-open).
 */
export class PlatformEmbeddingModel implements EmbeddingModel {
  constructor(private readonly runtime: AiRuntime<{ embedder: EmbeddingModel | null }>) {}

  private inner(): EmbeddingModel | null {
    return this.runtime.current()?.bundle.embedder ?? null;
  }

  get id(): string {
    return this.inner()?.id ?? 'off';
  }

  enabled(): boolean {
    return this.inner() !== null;
  }

  async embed(
    inputs: EmbeddingInput[],
    task: EmbeddingTask,
    signal?: AbortSignal,
  ): Promise<number[][]> {
    const inner = this.inner();
    if (!inner) throw new AiDisabledError();
    return inner.embed(inputs, task, signal);
  }
}
