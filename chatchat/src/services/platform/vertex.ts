import { GoogleAuth } from 'google-auth-library';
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
 * (или ADC). Един GoogleAuth на сглобяване — един кеш на токена за модела и embeddings.
 * Breaker-ите се подават отвън — един за процеса (index.ts ги нулира при нова настройка).
 */

const CLOUD_SCOPE = 'https://www.googleapis.com/auth/cloud-platform';

export interface VertexBundle {
  model: DiagnosisModel;
  embedder: EmbeddingModel | null;
}

function tokenSource(auth: GoogleAuth | undefined): (() => Promise<string>) | undefined {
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
  auth: GoogleAuth | undefined = googleAuthFor(cfg),
): EmbeddingModel | null {
  if (cfg.embeddingModel === 'off') return null;
  const token = tokenSource(auth);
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
    auth?: GoogleAuth;
  },
): VertexBundle {
  const auth = opts.auth ?? googleAuthFor(cfg);
  const raw = new VertexDiagnosisModel(
    { VERTEX_PROJECT_ID: cfg.projectId, VERTEX_REGION: cfg.region, AI_TIMEOUT_MS: opts.timeoutMs },
    auth,
  );
  const model = opts.modelBreaker ? new BreakerDiagnosisModel(raw, opts.modelBreaker) : raw;
  const embedder = vertexEmbedder(cfg, opts.embeddingTimeoutMs, opts.embedBreaker, auth);
  return { model, embedder };
}

/** HTTP статусът на грешката — и от `cause` (vertex-sdk обвива грешките в APIConnectionError). */
function statusOf(err: unknown): number | null {
  for (let e: unknown = err, depth = 0; e && depth < 3; depth += 1) {
    const o = e as { status?: unknown; response?: { status?: unknown }; cause?: unknown };
    if (typeof o.status === 'number') return o.status;
    if (typeof o.response?.status === 'number') return o.response.status;
    e = o.cause;
  }
  return null;
}

/**
 * Кодът на грешката — само статусът, никога тялото (може да цитира заявката). Заявката на пробата е
 * фиксирана и валидна, затова 400 на стъпката с модела значи „моделът не е разрешен в проекта“
 * (Vertex връща 400 FAILED_PRECONDITION или 404 за неприети условия в Model Garden).
 */
export function probeCode(err: unknown, step: 'model' | 'embedding'): AiTestCode {
  const status = statusOf(err);
  if (status === 401 || status === 403) return 'auth_failed';
  if (status === 404 || (status === 400 && step === 'model')) return 'model_not_found';
  return 'unavailable';
}

/**
 * „Провери връзката“: първо токенът (грешен или отнет ключ → `auth_failed`, без повторни опити),
 * после едно минимално извикване на модела и на embeddings, ако са включени — с общ краен срок.
 */
export async function probeVertex(cfg: AiRuntimeConfig, timeoutMs: number): Promise<AiTestCode> {
  if (!EU_REGION.test(cfg.region)) return 'region_not_eu';
  const deadline = AbortSignal.timeout(timeoutMs);
  const auth = googleAuthFor(cfg) ?? new GoogleAuth({ scopes: CLOUD_SCOPE });
  try {
    if (!(await auth.getAccessToken())) return 'auth_failed';
  } catch {
    return 'auth_failed';
  }
  const { model, embedder } = vertexBundle(cfg, {
    timeoutMs,
    embeddingTimeoutMs: timeoutMs,
    auth,
  });
  try {
    await model.create(
      { model: cfg.model, max_tokens: 1, messages: [{ role: 'user', content: 'ping' }] },
      deadline,
    );
  } catch (err) {
    return probeCode(err, 'model');
  }
  if (!embedder) return 'ok';
  try {
    await embedder.embed([{ text: 'ping' }], 'RETRIEVAL_QUERY', deadline);
    return 'ok';
  } catch (err) {
    return probeCode(err, 'embedding');
  }
}
