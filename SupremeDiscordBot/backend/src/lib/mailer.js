// backend/src/lib/mailer.js
// 3.18.0 — К17.1: служебни известия по имейл през Brevo (Sendinblue SAS, Франция, ЕС).
//
// Целта е една и е тясна (К17.4): промени в подизпълнителите (DPA 4.3), инциденти със
// сигурността, които засягат данните (DPA 7.3, GDPR чл. 34), и съществени промени в
// Terms/EULA/DPA и плановете. Без маркетинг.
//
// Пощата е ИЗКЛЮЧЕНА, докато няма `BREVO_API_KEY` и валиден `MAIL_FROM` — тогава
// `sendMail` връща `mail_disabled`, без нито една заявка. Собственикът слага ключа едва
// след 30-дневното известие по DPA 4.3 (К17.5).
//
// Логът НИКОГА не носи адрес, тема или текст: при провал пишем само кратка причина
// (`http_400`, `timeout`, …). Съобщението на грешката не се пише — мрежовите грешки и
// отговорите на Brevo ехтят получателя.
import axios from "axios";

const BREVO_URL = "https://api.brevo.com/v3/smtp/email";
const TIMEOUT_MS = 10_000;
const SENDER_NAME = "Supreme Bot";

// Обикновен адрес: без име, ъглови скоби, интервали и втора маймунка; с домейн с точка.
const PLAIN_ADDRESS = /^[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+$/;

function isPlainAddress(v) {
  return typeof v === "string" && v.length <= 254 && PLAIN_ADDRESS.test(v);
}

// Стойностите се четат при всяко извикване — смяна на средата не иска рестарт на модула.
function apiKey() {
  return String(process.env.BREVO_API_KEY ?? "").trim();
}
function mailFrom() {
  return String(process.env.MAIL_FROM ?? "").trim();
}

/** Включена ли е пощата: има ключ и валиден подател. */
export function mailEnabled() {
  return apiKey().length > 0 && isPlainAddress(mailFrom());
}

/** Кратка причина за провала — без съобщението на грешката (то може да носи адреса). */
function failureReason(err) {
  const status = err?.response?.status;
  if (Number.isInteger(status)) return `http_${status}`;
  if (err?.code === "ECONNABORTED" || err?.code === "ETIMEDOUT" || err?.name === "AbortError") return "timeout";
  return "network_error";
}

/**
 * Праща едно писмо до един получател.
 * @returns {Promise<{ ok: boolean, reason?: string }>} никога не хвърля.
 */
export async function sendMail({ to, subject, text } = {}) {
  if (!mailEnabled()) return { ok: false, reason: "mail_disabled" };

  const recipient = typeof to === "string" ? to.trim() : "";
  if (!isPlainAddress(recipient)) return { ok: false, reason: "invalid_recipient" };
  if (typeof subject !== "string" || !subject.trim() || typeof text !== "string" || !text.trim()) {
    return { ok: false, reason: "invalid_message" };
  }

  try {
    await axios.post(
      BREVO_URL,
      {
        sender: { email: mailFrom(), name: SENDER_NAME },
        // KE — без проследяване (справката на Brevo, developers.brevo.com/reference/sendtransacemail,
        // сверена 17.12.2026): `removeTrackingPixel: true` маха пиксела за отваряне (само Enterprise —
        // иначе се приема и пренебрегва); `contactPixelTrackingConsent: false` анонимизира отварянията и
        // кликовете. Поле за изключване на кликовете няма — затова писмото е само `textContent`, без
        // `htmlContent` (там стоят пикселът и пренаписаните връзки).
        to: [{ email: recipient, removeTrackingPixel: true, contactPixelTrackingConsent: false }],
        // Темата е един ред — нови редове не стигат до заглавката на писмото.
        subject: subject.replace(/[\r\n]+/g, " ").trim(),
        textContent: text,
      },
      {
        headers: { "api-key": apiKey(), "content-type": "application/json", accept: "application/json" },
        timeout: TIMEOUT_MS,
        // Без пренасочвания: ключът отива само до api.brevo.com.
        maxRedirects: 0,
      },
    );
    return { ok: true };
  } catch (err) {
    const reason = failureReason(err);
    console.warn(`[mailer] Brevo отказа писмо: ${reason}`);
    return { ok: false, reason };
  }
}
