/**
 * „Върнете пари“ при платила фирма, прекратена от проверката (отказ, изтекъл срок, „Освободи ЕИК“ — SPEC 105,
 * 107; одит 3, №3): общите условия, т. 11 — при прекратяване от нас се връща неизползваното.
 */
export function unverifiedRefundMail(
  data: { legalName: string; amount: string; paid: string; paidOn: string | null; link: string },
  bg: boolean,
): { subject: string; paragraphs: string[] } {
  const { legalName, amount, paid, paidOn, link } = data;
  return bg
    ? {
        subject: `Фактурист — платила фирма е прекратена, върнете неизползваното: ${legalName}`,
        paragraphs: [
          `${legalName} е прекратена, защото проверката ѝ не мина (отказ, изтекъл срок за документи или освободен ЕИК), а има платен план.`,
          `По т. 11 от общите условия връщаме платеното за неизползвания период — ориентировъчно ${amount} (от ${paid}${paidOn ? `, платени на ${paidOn}` : ''}, пропорционално на оставащото време).`,
          `Сверете сумата и я върнете в Revolut Business или с превод (${link}). Фактурист не пипа плащането сам.`,
        ],
      }
    : {
        subject: `Fakturist — a paying company is terminated, refund the unused part: ${legalName}`,
        paragraphs: [
          `${legalName} is terminated because its verification did not pass (refused, expired deadline for documents or released EIK), and it has a paid plan.`,
          `Under point 11 of the terms we refund what was paid for the unused period — about ${amount} (of ${paid}${paidOn ? ` paid on ${paidOn}` : ''}, in proportion to the time left).`,
          `Check the amount and refund it in Revolut Business or by bank transfer (${link}). Fakturist does not touch the payment on its own.`,
        ],
      };
}
