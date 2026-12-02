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
    android: { priority: 'HIGH'; ttl: string; collapse_key: 'sync' };
  };
}

export type PushResult = void | 'INVALID_TOKEN';

export interface PushProvider {
  readonly enabled: boolean;
  send(token: string, body: PushBody): Promise<PushResult>;
}

export function syncMessage(fid: string): PushBody {
  // collapse_key: много сигнали до телефон без връзка стават един (SPEC инв. 54).
  return {
    message: {
      fid,
      data: { t: 'sync' },
      android: { priority: 'HIGH', ttl: '300s', collapse_key: 'sync' },
    },
  };
}

export class NoopPush implements PushProvider {
  readonly enabled = false;
  async send(_token: string, _body: PushBody): Promise<PushResult> {
    return undefined;
  }
}
