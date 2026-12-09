import type { PushPriority } from '../domain/push.js';

/**
 * Push към телефона (SPEC инв. 34): съобщението НЯМА съдържание — само сигнал „синхронизирай“. Телефонът
 * сам взима данните по шифрования канал от нашия сървър; през Google минават само токенът и думата „sync“.
 * По подразбиране е изключен (PUSH_PROVIDER=none): приложението синхронизира и без него.
 */

export interface PushBody {
  message: {
    /** Firebase Installation ID на телефона (FCM HTTP v1 `message.fid`; `token` е остаряло). */
    fid: string;
    data: { t: 'sync' };
    android: { priority: PushPriority; ttl: string; collapse_key: 'sync' };
  };
}

/**
 * Какво не е минало (инв. 87): `DEAD_TOKEN` — идентификаторът е мъртъв; `RETRY` — нов опит; `CONFIG` — грешка в
 * настройката. `code` е кодът на FCM (кратък, без нищо от телефона). Без грешка — нищо.
 */
export interface PushFailure {
  kind: 'DEAD_TOKEN' | 'RETRY' | 'CONFIG';
  code: string;
}

export type PushResult = void | PushFailure;

export interface PushProvider {
  readonly enabled: boolean;
  send(token: string, body: PushBody): Promise<PushResult>;
}

/** TTL е час: шофьор в тунел или в планина получава последния сигнал при свързване (инв. 54). */
const TTL = '3600s';

export function syncMessage(fid: string, priority: PushPriority): PushBody {
  // collapse_key: много сигнали до телефон без връзка стават един (SPEC инв. 54).
  return {
    message: {
      fid,
      data: { t: 'sync' },
      android: { priority, ttl: TTL, collapse_key: 'sync' },
    },
  };
}

export class NoopPush implements PushProvider {
  readonly enabled = false;
  async send(_token: string, _body: PushBody): Promise<PushResult> {
    return undefined;
  }
}
