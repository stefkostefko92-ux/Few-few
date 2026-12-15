import type { LandingLang } from '../content.js';
import type { ContractMeta } from './types.js';

/** SEO на страниците с договора (SPEC инв. 88); текстът е от `src/contract/` или от превода му. */
export const CONTRACT_META: Record<'terms' | 'dpa', Record<LandingLang, ContractMeta>> = {
  terms: {
    it: {
      title: 'Condizioni di abbonamento — Rotta',
      description:
        'Le condizioni generali di Rotta: prova gratuita, piani prepagati senza rinnovo automatico, IVA, sola lettura alla scadenza, cambio di fornitore.',
      keywords: [
        'condizioni di abbonamento',
        'contratto software trasporti',
        'abbonamento prepagato',
        'Data Act cambio fornitore',
        'condizioni generali Rotta',
        'Carbon Stealth',
      ],
    },
    en: {
      title: 'Subscription terms — Rotta',
      description:
        'Rotta’s general terms: free trial, prepaid plans with no automatic renewal, VAT, read-only mode at expiry, switching provider, Bulgarian law.',
      keywords: [
        'subscription terms',
        'transport software contract',
        'prepaid subscription',
        'Data Act switching',
        'Rotta general terms',
        'Carbon Stealth',
      ],
    },
    bg: {
      title: 'Условия на абонамента — Rotta',
      description:
        'Общите условия на Rotta: безплатен пробен период, предплатени планове без автоматично подновяване, ДДС, само четене при изтичане, смяна на доставчика.',
      keywords: [
        'условия на абонамента',
        'договор за софтуер за превози',
        'предплатен абонамент',
        'Data Act смяна на доставчика',
        'общи условия Rotta',
        'Carbon Stealth',
      ],
    },
  },
  dpa: {
    it: {
      title: 'Accordo art. 28 GDPR — Rotta',
      description:
        'L’accordo sul trattamento dei dati tra l’azienda che usa Rotta e Carbon Stealth VCC: dati trattati, sub-responsabili, violazioni, cancellazione e misure.',
      keywords: [
        'accordo art. 28 GDPR',
        'responsabile del trattamento',
        'DPA software trasporti',
        'sub-responsabili',
        'misure di sicurezza art. 32',
        'Carbon Stealth',
      ],
    },
    en: {
      title: 'Data processing agreement — Rotta',
      description:
        'The Art. 28 GDPR agreement between the company using Rotta and Carbon Stealth VCC: data processed, sub-processors, breaches, deletion and security measures.',
      keywords: [
        'data processing agreement',
        'Art. 28 GDPR',
        'processor obligations',
        'sub-processors',
        'security measures',
        'Carbon Stealth',
      ],
    },
    bg: {
      title: 'Договор за обработване на данни — Rotta',
      description:
        'Договорът по чл. 28 GDPR между фирмата, която ползва Rotta, и Carbon Stealth VCC: данни, подизпълнители, нарушения, изтриване и мерки за сигурност.',
      keywords: [
        'договор по чл. 28 GDPR',
        'обработващ лични данни',
        'DPA софтуер за превози',
        'подизпълнители',
        'мерки за сигурност',
        'Carbon Stealth',
      ],
    },
  },
};
