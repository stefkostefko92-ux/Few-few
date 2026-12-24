/**
 * Текстовете на landing страницата (SPEC инв. 76): италиански (основният пазар), английски, български.
 * Всяко твърдение е за нещо, което Rotta прави днес — без числа за клиенти и без обещания за класиране.
 */
export type LandingLang = 'it' | 'en' | 'bg';
/** Страниците на функциите (SPEC инв. 88) — същите id като в `site.ts`. */
export type LandingFeature = 'driver-app' | 'gps' | 'invoicing' | 'tacho' | 'cmr' | 'planning';
export const LANDING_LANGS: LandingLang[] = ['it', 'en', 'bg'];

export type LandingIcon =
  | 'ShieldPerson'
  | 'History'
  | 'Schedule'
  | 'Description'
  | 'Payments'
  | 'Storefront'
  | 'Route'
  | 'Lock';

export interface LandingText {
  locale: string;
  ogLocale: string;
  title: string;
  description: string;
  keywords: string[];
  nav: { flow: string; pricing: string; faq: string };
  hero: {
    h1: string;
    lead: string;
    demo: string;
    login: string;
    trust: string[];
    phoneAlt: string;
  };
  flow: {
    h2: string;
    lead: string;
    steps: {
      title: string;
      text: string;
      feature?: LandingFeature;
      img?: { src: string; alt: string };
    }[];
  };
  rules: {
    h2: string;
    lead: string;
    items: { icon: LandingIcon; title: string; text: string; feature?: LandingFeature }[];
  };
  pricing: {
    h2: string;
    lead: string;
    drivers: string;
    unlimited: string;
    months: string;
    perMonth: string;
    vat: string;
    onRequest: string;
    trial: string;
  };
  faq: { h2: string; items: { q: string; a: string }[] };
  contact: { h2: string; text: string; mail: string; call: string; subject: string };
}
