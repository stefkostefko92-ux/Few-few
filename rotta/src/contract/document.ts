import { z } from 'zod';
import { normalizeVat, vatRoute } from '../billing/quote.js';
import { conditions } from './conditions.js';
import { dpa } from './dpa.js';
import { supplierLine } from './supplier.js';

/**
 * Договорът на Rotta (SPEC инв. 67): един източник за подписания договор (от мастър панела, с данните на клиента)
 * и за общите текстове, които се приемат онлайн. Нова редакция = нова версия.
 */
export const CONTRACT_VERSION = '2026-12.2';

export type Block =
  | { k: 'title' | 'subtitle' | 'h2' | 'p' | 'li'; text: string; lead?: string; left?: boolean }
  | { k: 'sign'; lines: string[] };

/** Данните на клиента — попълва ги мастърът; нашите са в `supplier.ts`. */
export const ContractParty = z.strictObject({
  ragioneSociale: z.string().trim().min(2).max(200),
  sedeLegale: z.string().trim().min(5).max(300),
  partitaIva: z
    .string()
    .trim()
    .min(4)
    .max(24)
    .transform(normalizeVat)
    .refine((v) => vatRoute(v) !== 'UNSUPPORTED', 'VAT'),
  codiceFiscale: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[0-9A-Z]{11,16}$/)
    .optional(),
  rappresentante: z.string().trim().min(2).max(120),
  qualifica: z.string().trim().min(2).max(80),
  email: z
    .email()
    .max(254)
    .transform((e) => e.trim().toLowerCase()),
  pec: z
    .email()
    .max(254)
    .transform((e) => e.trim().toLowerCase())
    .optional(),
});
export type ContractParty = z.infer<typeof ContractParty>;

export type ContractKind = 'signed' | 'conditions' | 'dpa';

export interface Ctx {
  kind: ContractKind;
  party: ContractParty | null;
  date: Date;
}

/** Номер, както се пише в договора: ЕИК на българска фирма без ДДС регистрация, иначе ДДС номерът. */
export const vatLabel = (v: string): string => (/^\d+$/.test(v) ? `EIK ${v}` : `partita IVA ${v}`);

const day = (d: Date) =>
  d.toLocaleDateString('it-IT', {
    timeZone: 'Europe/Rome',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });

function clientLine(c: ContractParty): string {
  return [
    `${c.ragioneSociale}, sede legale in ${c.sedeLegale}, ${vatLabel(c.partitaIva)}`,
    c.codiceFiscale ? `, codice fiscale ${c.codiceFiscale}` : '',
    `, email ${c.email}`,
    c.pec ? `, PEC ${c.pec}` : '',
    `, rappresentata da ${c.rappresentante} in qualità di ${c.qualifica}`,
  ].join('');
}

export function contractDocument(
  ctx: Omit<Ctx, 'party'> & { party: ContractParty | null },
): Block[] {
  const c: Ctx = { ...ctx, party: ctx.kind === 'signed' ? ctx.party : null };
  const out: Block[] = [];
  const parties = (): void => {
    out.push({
      k: 'p',
      lead: 'Fornitore:',
      text: `${supplierLine()} (il «Fornitore»).`,
      left: true,
    });
    if (c.party)
      out.push({
        k: 'p',
        lead: 'Cliente:',
        text: `${clientLine(c.party)} (il «Cliente»).`,
        left: true,
      });
    else {
      out.push({
        k: 'p',
        lead: 'Cliente:',
        text: 'l’impresa che accetta online queste condizioni dalla pagina «Abbonamento» o all’attivazione dell’account, identificata dalla partita IVA o dall’EIK indicati (il «Cliente»).',
      });
    }
  };

  if (ctx.kind !== 'dpa') {
    out.push({ k: 'title', text: 'Contratto di abbonamento a Rotta' });
    out.push({
      k: 'subtitle',
      text: `Condizioni generali, versione ${CONTRACT_VERSION}${c.party ? ` — ${day(c.date)}` : ''}`,
    });
    parties();
    out.push(...conditions(c));
  }
  if (ctx.kind !== 'conditions') {
    out.push({
      k: 'title',
      text: c.party
        ? 'Allegato A — Accordo sul trattamento dei dati personali'
        : 'Accordo sul trattamento dei dati personali',
    });
    out.push({
      k: 'subtitle',
      text: `Art. 28 del Regolamento (UE) 2016/679 (GDPR), versione ${CONTRACT_VERSION}`,
    });
    if (ctx.kind === 'dpa') parties();
    out.push(...dpa(c));
  }
  if (c.party) {
    out.push({ k: 'h2', text: 'Firme' });
    out.push({ k: 'sign', lines: ['Luogo e data'] });
    out.push({
      k: 'sign',
      lines: ['Per il Fornitore — Carbon Stealth VCC', 'il legale rappresentante'],
    });
    out.push({
      k: 'sign',
      lines: [
        `Per il Cliente — ${c.party.ragioneSociale}`,
        `${c.party.rappresentante}, ${c.party.qualifica}`,
      ],
    });
    out.push({
      k: 'p',
      lead: 'Approvazione specifica.',
      text: 'Ai sensi degli artt. 1341 e 1342 del codice civile italiano, il Cliente approva specificamente gli artt. 4.4 (Periodo non attivato), 6.6 (Periodo non goduto), 7.1 (rimborsi), 7.2 (contestazioni), 7.3 (limitazione di responsabilità), 8.2 (modifiche) e 10 (legge applicabile e foro esclusivo).',
    });
    out.push({ k: 'sign', lines: [`Per il Cliente — ${c.party.rappresentante}`] });
  }
  return out;
}
