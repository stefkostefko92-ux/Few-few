import { CLOUD_PLATFORM_SCOPE, googleAccessToken } from '../auth/google-token.js';
import type { AppConfig } from '../config.js';
import { smtpMailer, type MailerFactory, type SmtpConfig } from '../mail/smtp.js';
import { FcmPush } from '../push/fcm.js';
import { geocode } from '../routing/geocode.js';
import { osrmLegs } from '../routing/osrm.js';
import type { Integrations } from './service.js';
import type { SettingKey } from './schema.js';

/**
 * „Prova“ от мастър панела (SPEC инв. 63): истинска заявка със сегашната настройка. Връща само кода на
 * грешката — без тайни, без отговора на чуждия сървър.
 */

export interface ProbeResult {
  ok: boolean;
  error: string | null;
}

const ok: ProbeResult = { ok: true, error: null };
const fail = (error: string): ProbeResult => ({ ok: false, error });
const codeOf = (e: unknown, fallback: string): string =>
  e instanceof Error && /^[A-Z][A-Z_]{2,40}$/.test(e.message) ? e.message : fallback;

const BOLOGNA = { lat: 44.4938, lng: 11.3426 };
const IMOLA = { lat: 44.3533, lng: 11.7141 };

export async function probe(
  key: SettingKey,
  now: Integrations,
  config: AppConfig,
  to: { email: string },
  mailerFactory: MailerFactory = (cfg: SmtpConfig) => smtpMailer(cfg),
): Promise<ProbeResult> {
  try {
    if (key === 'smtp') {
      if (!now.smtp) return fail('NOT_CONFIGURED');
      await mailerFactory(now.smtp).send({
        to: to.email,
        subject: 'Rotta — prova SMTP',
        text: 'Questa è una prova della posta di Rotta dal pannello master. Se la leggi, la posta funziona.',
      });
      return ok;
    }
    if (key === 'opencage') {
      const cfg = now.routing.geocoder;
      if (!cfg) return fail('NOT_CONFIGURED');
      const r = await geocode(cfg, {
        address: 'Piazza Maggiore 1',
        city: 'Bologna',
        postalCode: '40124',
        province: 'BO',
        country: 'IT',
      });
      if (r === 'STOP') return fail('OPENCAGE_KEY');
      if (r === 'NOT_FOUND') return fail('OPENCAGE_EMPTY');
      return ok;
    }
    if (key === 'osrm') {
      const url = now.routing.osrmUrl;
      if (!url) return fail('NOT_CONFIGURED');
      const legs = await osrmLegs(url, [BOLOGNA, IMOLA]);
      return legs.length === 1 ? ok : fail('OSRM_EMPTY');
    }
    if (key === 'vertex') {
      // Само токен от Google за cloud-platform: проверява ключа без заявка към модела (тя струва).
      if (!now.vertex) return fail('NOT_CONFIGURED');
      await googleAccessToken(now.vertex.account, CLOUD_PLATFORM_SCOPE, config.fcmTokenUrl);
      return ok;
    }
    const fb = now.firebase;
    if (!fb) return fail('NOT_CONFIGURED');
    await new FcmPush(fb.account, {
      tokenUrl: config.fcmTokenUrl,
      apiUrl: config.fcmApiUrl,
    }).accessToken();
    return ok;
  } catch (e) {
    const fallback = {
      smtp: 'SMTP_FAILED',
      opencage: 'OPENCAGE_UNREACHABLE',
      osrm: 'OSRM_UNREACHABLE',
      firebase: 'FIREBASE_AUTH',
      vertex: 'VERTEX_AUTH',
    }[key];
    return fail(key === 'smtp' ? codeOf(e, fallback) : fallback);
  }
}
