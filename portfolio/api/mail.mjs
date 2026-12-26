// api/mail.mjs — имейл към нас самите (аларма, седмичен отчет) през същия подател и получател като формата
// (/etc/portfolio-api.env — виж api/README.md). Нищо от посетителите не минава оттук.
import { sendViaBrevo } from "./server.mjs";

/** Праща обикновен текст до CONTACT_TO. `send` е инжектируем за тестовете. */
export async function mailOwner(subject, textContent, { env = process.env, send = sendViaBrevo } = {}) {
  await send({
    sender: { name: "Carbon Stealth Portfolio", email: env.CONTACT_FROM || "portfolio@carbonstealth.eu" },
    to: [{ email: env.CONTACT_TO || "info@carbonstealth.eu" }],
    subject: `[portfolio] ${subject}`,
    textContent,
  });
}
