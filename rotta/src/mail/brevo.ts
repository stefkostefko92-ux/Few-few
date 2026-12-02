/**
 * Brevo Transactional API (HTTPS, ЕС) — SMTP портовете на сървъра са блокирани. По документацията на Brevo
 * (developers.brevo.com): POST /v3/smtp/email, заглавие `api-key`, прикачени файлове като base64 `content` +
 * `name`, `headers.IdempotencyKey` срещу двойно пращане при повтор. Ключът е само на сървъра (SPEC инв. 56).
 */

export interface MailAttachment {
  name: string;
  content: Buffer;
}

export interface MailMessage {
  to: string;
  subject: string;
  text: string;
  /** Името на подателя за това писмо (адресът е винаги настроеният подател). */
  fromName?: string;
  attachments?: MailAttachment[];
  idempotencyKey?: string;
}

export interface Mailer {
  send(m: MailMessage): Promise<void>;
}

export type FetchFn = (
  url: string,
  init: { method: string; headers: Record<string, string>; body?: string; signal?: AbortSignal },
) => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>;

export interface MailConfig {
  apiKey: string;
  from: { email: string; name: string };
}

export const BREVO_API = 'https://api.brevo.com/v3';

export function brevoMailer(
  opts: MailConfig & { fetch?: FetchFn; endpoint?: string; timeoutMs?: number },
): Mailer {
  const f = opts.fetch ?? (fetch as unknown as FetchFn);
  return {
    async send(m) {
      const res = await f(opts.endpoint ?? `${BREVO_API}/smtp/email`, {
        method: 'POST',
        headers: {
          'api-key': opts.apiKey,
          'content-type': 'application/json',
          accept: 'application/json',
        },
        body: JSON.stringify({
          sender: { email: opts.from.email, name: m.fromName ?? opts.from.name },
          to: [{ email: m.to }],
          subject: m.subject,
          textContent: m.text,
          ...(m.attachments?.length
            ? {
                attachment: m.attachments.map((a) => ({
                  name: a.name,
                  content: a.content.toString('base64'),
                })),
              }
            : {}),
          ...(m.idempotencyKey ? { headers: { IdempotencyKey: m.idempotencyKey } } : {}),
        }),
        signal: AbortSignal.timeout(opts.timeoutMs ?? 20_000),
      });
      // Само статусът: адресът на получателя не влиза в грешката, нито в логовете.
      if (!res.ok) throw new Error(`Brevo ${res.status}`);
    },
  };
}
