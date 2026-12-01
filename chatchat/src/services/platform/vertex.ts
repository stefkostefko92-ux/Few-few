import {
  BreakerDiagnosisModel,
  BreakerEmbeddingModel,
  type CircuitBreaker,
} from '../../ai/breaker.js';
import { EmbeddingError, VertexEmbeddingModel, type EmbeddingModel } from '../../ai/embeddings.js';
import { VertexDiagnosisModel, type DiagnosisModel } from '../../ai/model.js';
import { EU_REGION } from '../../config.js';
import { googleAuthFor } from './ai-runtime.js';
import type { AiRuntimeConfig, AiTestCode } from './runtime-types.js';

/**
 * Истинският Vertex AI (само ЕС) по настройките на панела: моделът и embeddings с ключа от панела
 * (или ADC). Breaker-ите се подават отвън — един за процеса, оцеляват при смяна на настройките.
 */

export interface VertexBundle {
  model: DiagnosisModel;
  embedder: EmbeddingModel | null;
}

function tokenSource(cfg: AiRuntimeConfig): (() => Promise<string>) | undefined {
  const auth = googleAuthFor(cfg);
  if (!auth) return undefined;
  return async () => {
    const token = await auth.getAccessToken();
    if (!token) throw new EmbeddingError('няма токен за Google Cloud (service account)', 401);
    return token;
  };
}

/** Само embeddings (worker-ът не вика модела); `off` → null. */
export function vertexEmbedder(
  cfg: AiRuntimeConfig,
  timeoutMs: number,
  breaker?: CircuitBreaker,
): EmbeddingModel | null {
  if (cfg.embeddingModel === 'off') return null;
  const token = tokenSource(cfg);
  const inner = new VertexEmbeddingModel({
    projectId: cfg.projectId,
    region: cfg.region,
    model: cfg.embeddingModel,
    timeoutMs,
    ...(token ? { accessToken: token } : {}),
  });
  return breaker ? new BreakerEmbeddingModel(inner, breaker) : inner;
}

export function vertexBundle(
  cfg: AiRuntimeConfig,
  opts: {
    timeoutMs: number;
    embeddingTimeoutMs: number;
    modelBreaker?: CircuitBreaker;
    embedBreaker?: CircuitBreaker;
  },
): VertexBundle {
  const raw = new VertexDiagnosisModel(
    { VERTEX_PROJECT_ID: cfg.projectId, VERTEX_REGION: cfg.region, AI_TIMEOUT_MS: opts.timeoutMs },
    googleAuthFor(cfg),
  );
  const model = opts.modelBreaker ? new BreakerDiagnosisModel(raw, opts.modelBreaker) : raw;
  const embedder = vertexEmbedder(cfg, opts.embeddingTimeoutMs, opts.embedBreaker);
  return { model, embedder };
}

/** Кодът на грешката — само статусът/видът, никога тялото (може да цитира заявката). */
function probeCode(err: unknown): AiTestCode {
  const e = err as {
    status?: unknown;
    name?: unknown;
    code?: unknown;
    response?: { status?: unknown };
  };
  const status = typeof e.status === 'number' ? e.status : e.response?.status;
  if (status === 401 || status === 403) return 'auth_failed';
  if (status === 404) return 'model_not_found';
  // Токенът от ключа не се издава (невалиден ключ, отнет service account) / ключът не се чете.
  if (e.name === 'GaxiosError' || (typeof e.code === 'string' && e.code.startsWith('ERR_OSSL'))) {
    return 'auth_failed';
  }
  return 'unavailable';
}

/** „Провери връзката“: едно минимално извикване на модела (+ embeddings, ако са включени). */
export async function probeVertex(cfg: AiRuntimeConfig, timeoutMs: number): Promise<AiTestCode> {
  if (!EU_REGION.test(cfg.region)) return 'region_not_eu';
  try {
    const { model, embedder } = vertexBundle(cfg, { timeoutMs, embeddingTimeoutMs: timeoutMs });
    await model.create(
      { model: cfg.model, max_tokens: 1, messages: [{ role: 'user', content: 'ping' }] },
      AbortSignal.timeout(timeoutMs),
    );
    if (embedder) {
      await embedder.embed([{ text: 'ping' }], 'RETRIEVAL_QUERY', AbortSignal.timeout(timeoutMs));
    }
    return 'ok';
  } catch (err) {
    return probeCode(err);
  }
}
