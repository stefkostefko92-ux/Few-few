import type { Settings } from '../settings/service.js';
import { smtpMailer, type MailerFactory, type MailMessage } from './smtp.js';

/** Писмо през SMTP от мастър панела (или от средата); без поща — `false`, нищо не се праща. */
export type SendMail = (m: MailMessage) => Promise<boolean>;

export const mailSender =
  (settings: Settings, factory?: MailerFactory): SendMail =>
  async (m) => {
    const smtp = (await settings.current()).smtp;
    if (!smtp) return false;
    await (factory ?? smtpMailer)(smtp).send(m);
    return true;
  };
