import nodemailer from 'nodemailer';

/**
 * Пощата през SMTP на Brevo (SPEC инв. 56, 63). Настройката идва от мастър панела, иначе от средата. Винаги
 * шифровано: на 2525 и 587 — само със STARTTLS (`requireTLS`), на 465 — TLS от началото. Порт 2525 минава и
 * там, където хостингът блокира 25/465/587.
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
  /**
   * Един и същ ключ при повтор дава един и същ Message-ID: пощата на получателя слива двойника, ако повторът
   * все пак тръгне.
   */
  idempotencyKey?: string;
}

export interface Mailer {
  send(m: MailMessage): Promise<void>;
}

export const SMTP_PORTS = [2525, 587, 465] as const;
export type SmtpPort = (typeof SMTP_PORTS)[number];

export interface SmtpConfig {
  host: string;
  port: SmtpPort;
  user: string;
  pass: string;
  from: { email: string; name: string };
}

export type MailerFactory = (cfg: SmtpConfig) => Mailer;

/** Кодът на грешката за мастъра и за логовете — без адреси и без тайни. */
export function smtpErrorCode(e: unknown): string {
  const code = typeof e === 'object' && e !== null && 'code' in e ? String(e.code) : '';
  if (code === 'EAUTH') return 'SMTP_AUTH';
  if (code === 'EENVELOPE') return 'SMTP_SENDER';
  if (code === 'ETLS' || code === 'ESTARTTLS') return 'SMTP_TLS';
  if (['ECONNECTION', 'ETIMEDOUT', 'ESOCKET', 'EDNS', 'ECONNREFUSED'].includes(code)) {
    return 'SMTP_CONNECT';
  }
  return 'SMTP_FAILED';
}

export function smtpMailer(
  cfg: SmtpConfig,
  /** Само за тестовете: самоподписан сертификат и порт на фалшивия сървър. */
  testing: { tlsRejectUnauthorized?: boolean; connectPort?: number } = {},
): Mailer {
  const secure = cfg.port === 465;
  const domain = cfg.from.email.split('@')[1] ?? 'rotta.invalid';
  return {
    async send(m) {
      const transport = nodemailer.createTransport({
        host: cfg.host,
        port: testing.connectPort ?? cfg.port,
        secure,
        requireTLS: !secure,
        auth: { user: cfg.user, pass: cfg.pass },
        connectionTimeout: 15_000,
        greetingTimeout: 15_000,
        socketTimeout: 30_000,
        ...(testing.tlsRejectUnauthorized === false ? { tls: { rejectUnauthorized: false } } : {}),
      });
      try {
        await transport.sendMail({
          from: { name: m.fromName ?? cfg.from.name, address: cfg.from.email },
          to: m.to,
          subject: m.subject,
          text: m.text,
          ...(m.attachments?.length
            ? { attachments: m.attachments.map((a) => ({ filename: a.name, content: a.content })) }
            : {}),
          ...(m.idempotencyKey ? { messageId: `<${m.idempotencyKey}@${domain}>` } : {}),
        });
      } catch (e) {
        // Само кодът: адресът на получателя и отговорът на сървъра не влизат в грешката, нито в логовете.
        throw new Error(smtpErrorCode(e));
      } finally {
        transport.close();
      }
    },
  };
}
