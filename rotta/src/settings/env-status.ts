import type { AppConfig } from '../config.js';
import type { SettingKey } from './schema.js';
import type { FirebaseSettings, SettingStatus } from './service.js';

/**
 * Състоянието на настройките от средата за мастъра (SPEC инв. 63) — без тайни. Vertex AI няма резерва в
 * средата (инв. 108): само от панела.
 */
export function envStatus(
  config: AppConfig,
  fb: FirebaseSettings | null,
): Record<SettingKey, SettingStatus> {
  const none: SettingStatus = {
    source: 'none',
    value: null,
    secretSet: false,
    updatedAt: null,
    updatedBy: null,
  };
  const env = (value: Record<string, unknown>, secretSet: boolean): SettingStatus => ({
    ...none,
    source: 'env',
    value,
    secretSet,
  });
  const m = config.mail;
  return {
    smtp: m
      ? env(
          {
            host: m.host,
            port: m.port,
            user: m.user,
            fromEmail: m.from.email,
            fromName: m.from.name,
          },
          true,
        )
      : none,
    opencage: config.routing.geocoder ? env({}, true) : none,
    osrm: config.routing.osrmUrl ? env({ url: config.routing.osrmUrl }, false) : none,
    firebase: fb ? env({ projectId: fb.account.project_id }, true) : none,
    vertex: none,
  };
}
