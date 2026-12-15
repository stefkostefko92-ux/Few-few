import type { LandingLang } from './content.js';

/** Общите текстове на сайта (SPEC инв. 88): менюто, хлебните трохи, колонтитулът, бележката за превода, 404. */
export interface SiteUi {
  skip: string;
  menu: string;
  features: string;
  pricing: string;
  faq: string;
  login: string;
  languages: string;
  allFeatures: string;
  crumbs: string;
  footer: {
    product: string;
    legal: string;
    privacy: string;
    terms: string;
    dpa: string;
    legalNotice: string;
    accessibility: string;
    termsPdf: string;
    dpaPdf: string;
    security: string;
    updated: string;
  };
  translation: { note: string; link: string };
  pdf: string;
  /** Описанието на общата снимка за споделяне (og.png: италианският надпис и екранът на приложението). */
  ogImageAlt: string;
  notFound: {
    title: string;
    h1: string;
    text: string;
    home: string;
    features: string;
    keywords: string[];
  };
}

export const SITE_UI: Record<LandingLang, SiteUi> = {
  it: {
    skip: 'Vai al contenuto',
    menu: 'Sezioni',
    features: 'Funzionalità',
    pricing: 'Prezzi',
    faq: 'Domande',
    login: 'Accedi',
    languages: 'Lingua',
    allFeatures: 'Tutte le funzionalità',
    crumbs: 'Percorso',
    footer: {
      product: 'Rotta è un prodotto di',
      legal: 'Informazioni legali',
      privacy: 'Privacy e cookie',
      terms: 'Condizioni di abbonamento',
      dpa: 'Accordo art. 28 GDPR',
      legalNotice: 'Note legali',
      accessibility: 'Accessibilità',
      termsPdf: 'Condizioni (PDF)',
      dpaPdf: 'Accordo art. 28 (PDF)',
      security: 'Sicurezza',
      updated: 'Aggiornato il',
    },
    translation: { note: '', link: '' },
    pdf: 'Scarica il PDF',
    ogImageAlt:
      'Il viaggio è una linea. Ogni tappa, una prova di consegna: l’app Rotta per l’autista con la fermata da scaricare.',
    notFound: {
      title: 'Pagina non trovata — Rotta',
      h1: 'Questa pagina non esiste',
      text: 'L’indirizzo è sbagliato o la pagina è stata spostata.',
      home: 'Vai alla pagina iniziale',
      features: 'Vedi le funzionalità',
      keywords: [
        'Rotta',
        'pagina non trovata',
        'software autotrasporto',
        'TMS autotrasporto',
        'app autisti',
        'Carbon Stealth',
      ],
    },
  },
  en: {
    skip: 'Skip to content',
    menu: 'Sections',
    features: 'Features',
    pricing: 'Pricing',
    faq: 'Questions',
    login: 'Sign in',
    languages: 'Language',
    allFeatures: 'All features',
    crumbs: 'Breadcrumb',
    footer: {
      product: 'Rotta is a product of',
      legal: 'Legal information',
      privacy: 'Privacy and cookies',
      terms: 'Subscription terms',
      dpa: 'Art. 28 GDPR agreement',
      legalNotice: 'Legal notice',
      accessibility: 'Accessibility',
      termsPdf: 'Terms in Italian (PDF)',
      dpaPdf: 'Art. 28 agreement in Italian (PDF)',
      security: 'Security',
      updated: 'Updated on',
    },
    translation: {
      note: 'This is a translation for your convenience. Only the Italian text is binding.',
      link: 'Read the Italian text',
    },
    pdf: 'Download the PDF (Italian)',
    ogImageAlt:
      'The Rotta driver app showing the next stop, beside the Italian line “Il viaggio è una linea. Ogni tappa, una prova di consegna.”',
    notFound: {
      title: 'Page not found — Rotta',
      h1: 'This page does not exist',
      text: 'The address is wrong or the page has moved.',
      home: 'Go to the home page',
      features: 'See the features',
      keywords: [
        'Rotta',
        'page not found',
        'haulage software',
        'transport management system',
        'driver app',
        'Carbon Stealth',
      ],
    },
  },
  bg: {
    skip: 'Към съдържанието',
    menu: 'Раздели',
    features: 'Функции',
    pricing: 'Цени',
    faq: 'Въпроси',
    login: 'Вход',
    languages: 'Език',
    allFeatures: 'Всички функции',
    crumbs: 'Път',
    footer: {
      product: 'Rotta е продукт на',
      legal: 'Правна информация',
      privacy: 'Поверителност и бисквитки',
      terms: 'Условия на абонамента',
      dpa: 'Договор по чл. 28 GDPR',
      legalNotice: 'Данни за фирмата',
      accessibility: 'Достъпност',
      termsPdf: 'Условията на италиански (PDF)',
      dpaPdf: 'Договорът по чл. 28 на италиански (PDF)',
      security: 'Сигурност',
      updated: 'Обновено на',
    },
    translation: {
      note: 'Това е превод за удобство. Важи само италианският текст.',
      link: 'Прочети италианския текст',
    },
    pdf: 'Свали PDF (на италиански)',
    ogImageAlt:
      'Приложението Rotta за шофьора със следващата спирка до италианския надпис „Il viaggio è una linea. Ogni tappa, una prova di consegna.“',
    notFound: {
      title: 'Няма такава страница — Rotta',
      h1: 'Тази страница не съществува',
      text: 'Адресът е грешен или страницата е преместена.',
      home: 'Към началната страница',
      features: 'Виж функциите',
      keywords: [
        'Rotta',
        'страницата не е намерена',
        'софтуер за превозвачи',
        'TMS система',
        'приложение за шофьори',
        'Carbon Stealth',
      ],
    },
  },
};
