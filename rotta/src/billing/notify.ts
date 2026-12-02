import type { PrismaClient } from '@prisma/client';
import { smtpMailer, type MailerFactory, type MailMessage } from '../mail/smtp.js';
import type { Settings } from '../settings/service.js';
import type { BillingNotify } from './reconcile.js';

/**
 * Писмата на плащанията (SPEC инв. 66): потвърждение до собственика, който е платил (Дир. 2000/31, чл. 11), и
 * известие до мастъра за спор със срока за отговор. Без поща — нищо (плащането и спорът са в панела).
 */

const TZ = 'Europe/Rome';
const day = (d: Date) => d.toLocaleDateString('it-IT', { timeZone: TZ });
const eur = (c: number) =>
  new Intl.NumberFormat('it-IT', { style: 'currency', currency: 'EUR' }).format(c / 100);

export function billingMail(deps: {
  db: PrismaClient;
  settings: Settings;
  mailerFactory?: MailerFactory;
}): BillingNotify {
  const send = async (m: MailMessage): Promise<void> => {
    const smtp = (await deps.settings.current()).smtp;
    if (!smtp) return;
    await (deps.mailerFactory ?? smtpMailer)(smtp).send(m);
  };

  return {
    paid: async (paymentId) => {
      const p = await deps.db.payment.findUniqueOrThrow({ where: { id: paymentId } });
      if (!p.createdById || !p.periodFrom || !p.periodTo) return;
      const owner = await deps.db.user.findUnique({
        where: { id: p.createdById },
        select: { email: true, name: true },
      });
      if (!owner) return;
      const plan = p.maxDrivers === null ? 'autisti illimitati' : `fino a ${p.maxDrivers} autisti`;
      const vat =
        p.vatRegime === 'REVERSE_CHARGE'
          ? 'IVA: non addebitata — inversione contabile (art. 21, c. 2 ZDDS; artt. 44 e 196 Dir. 2006/112/CE)'
          : `IVA bulgara 20 %: ${eur(p.vatCents)}`;
      await send({
        to: owner.email,
        subject: `Pagamento ricevuto — Rotta, ${p.companyName}`,
        idempotencyKey: `payment-completed-${p.id}`,
        text: [
          `Buongiorno ${owner.name},`,
          '',
          `abbiamo ricevuto il pagamento dell'abbonamento a Rotta per ${p.companyName}.`,
          '',
          `Piano: ${plan}, ${p.months} ${p.months === 1 ? 'mese' : 'mesi'}`,
          `Periodo: dal ${day(p.periodFrom)} al ${day(p.periodTo)}`,
          `Imponibile: ${eur(p.netCents)}`,
          vat,
          `Totale pagato: ${eur(p.totalCents)}`,
          '',
          `Dati per la fattura: ${p.billingName}, P.IVA ${p.vatNumber}, ${p.billingAddress}`,
          p.termsVersion ? `Condizioni di abbonamento accettate: versione ${p.termsVersion}` : '',
          '',
          'La fattura la emette Carbon Stealth VCC entro 5 giorni dal pagamento. Se i dati non sono corretti,',
          'rispondi a questa email.',
          '',
          'Rotta — Carbon Stealth VCC — https://carbonstealth.eu',
        ]
          .filter((l, i, all) => l !== '' || all[i - 1] !== '')
          .join('\n'),
      });
    },

    dispute: async (disputeId) => {
      const d = await deps.db.dispute.findUniqueOrThrow({
        where: { revolutDisputeId: disputeId },
        include: { payment: { select: { companyName: true, totalCents: true } } },
      });
      const admins = await deps.db.user.findMany({
        where: { platformAdmin: true },
        select: { email: true },
      });
      const by = d.dueAt
        ? `rispondi entro il ${day(d.dueAt)}`
        : 'scadenza non letta: controlla in Revolut';
      for (const a of admins) {
        await send({
          to: a.email,
          subject: `Contestazione Revolut — ${by}`,
          idempotencyKey: `dispute-${d.revolutDisputeId}-${d.state}`,
          text: [
            `Contestazione ${d.revolutDisputeId}: stato ${d.state}${d.reason ? `, motivo ${d.reason}` : ''}.`,
            d.payment
              ? `Pagamento di ${d.payment.companyName}, ${eur(d.payment.totalCents)}.`
              : 'Pagamento non riconosciuto: controlla in Revolut Business.',
            `${by[0]!.toUpperCase()}${by.slice(1)}.`,
            '',
            'Si risponde in Revolut Business. Rotta non toglie nulla da sola: il periodo lo decidi tu dal',
            'pannello master (Aziende → Proroga).',
          ].join('\n'),
        });
      }
    },
  };
}
