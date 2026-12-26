import type { ServiceAccount } from './schema.js';
import type { EmbeddingChoice } from './effective.js';

/**
 * Какво сглобяват изпращачът на писма и клиентът към Vertex от ефективните настройки — само в
 * паметта на процеса; тайните тук никога не стигат до лог, одит или отговор.
 */

export interface EmailRuntimeConfig {
  apiKey: string;
  fromEmail: string;
  fromName: string;
}

export interface AiRuntimeConfig {
  projectId: string;
  region: string;
  model: string;
  embeddingModel: EmbeddingChoice;
  /** Ключът от панела; null → ADC (GOOGLE_APPLICATION_CREDENTIALS / метаданните на машината). */
  credentials: ServiceAccount | null;
}

/** Кодовете на „Провери връзката“ — без тялото на отговора на Google. */
export type AiTestCode = 'ok' | 'auth_failed' | 'model_not_found' | 'region_not_eu' | 'unavailable';

/** Кодовете на тестовото писмо — без тялото на отговора на Brevo. */
export type EmailTestCode = 'ok' | 'auth_failed' | 'rejected' | 'unavailable';
