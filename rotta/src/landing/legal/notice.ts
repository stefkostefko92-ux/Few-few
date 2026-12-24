import { SUPPLIER } from '../../contract/supplier.js';
import type { LandingLang } from '../content.js';
import { SUPPLIER_ADDRESS } from './common.js';
import type { LegalText } from './types.js';

/**
 * Данните за доставчика на услугата (SPEC инв. 88; чл. 5 от Директива 2000/31/ЕО за електронната търговия,
 * чл. 4 ЗЕТ, art. 7 D.Lgs. 70/2003). Само данните от `supplier.ts` — нищо измислено. Не е правен съвет.
 */
export const NOTICE: Record<LandingLang, LegalText> = {
  it: {
    title: 'Note legali — Rotta',
    description:
      'Chi fornisce Rotta: Carbon Stealth VCC, società bulgara iscritta al Registro di commercio con EIK 208725180. Sede, partita IVA, contatti e hosting.',
    keywords: [
      'note legali Rotta',
      'Carbon Stealth VCC',
      'fornitore software trasporti',
      'dati societari',
      'contatti Rotta',
      'Carbon Stealth',
    ],
    h1: 'Note legali',
    intro:
      'Le informazioni sul fornitore del servizio richieste per i servizi della società dell’informazione.',
    sections: [
      {
        h2: 'Chi fornisce Rotta?',
        paras: [`${SUPPLIER.name} (${SUPPLIER.nameBg}), ${SUPPLIER.form}.`],
        items: [
          `Sede legale: ${SUPPLIER_ADDRESS.it}`,
          `Registro di commercio bulgaro (Agenzia delle iscrizioni), UIC/EIK ${SUPPLIER.eik}`,
          `Partita IVA: ${SUPPLIER.vat}`,
          `Email: ${SUPPLIER.email} · Privacy: ${SUPPLIER.privacyEmail}`,
          `Telefono: ${SUPPLIER.phone}`,
          `Sito: ${SUPPLIER.url}`,
        ],
      },
      {
        h2: 'Dove si trova il servizio?',
        paras: [
          'Server, database e backup sono presso netcup GmbH, in Germania. Rotta è un servizio per imprese (B2B).',
        ],
      },
      {
        h2: 'Come segnalare un problema di sicurezza?',
        paras: [
          'Le istruzioni e il contatto sono nel file security.txt del sito (/.well-known/security.txt).',
        ],
      },
      {
        h2: 'Punto di contatto (Reg. (UE) 2022/2065)',
        paras: [
          `Per le autorità degli Stati membri, la Commissione europea e gli utenti del servizio il punto di contatto unico è ${SUPPLIER.email}; lingue: italiano, inglese, bulgaro. Allo stesso indirizzo si possono segnalare contenuti illegali presenti nel servizio, indicando dove si trovano e perché sono illegali.`,
        ],
      },
      {
        h2: 'Contenuti di questo sito',
        paras: [
          'Testi, immagini e marchio Rotta sono di Carbon Stealth VCC. Le pagine descrivono come funziona il software e non sono una consulenza legale, fiscale o del lavoro: le scelte su GPS, IVA, tachigrafo e documenti di trasporto restano all’azienda e ai suoi consulenti.',
        ],
        links: [
          { id: 'terms', label: 'Condizioni di abbonamento' },
          { id: 'privacy', label: 'Privacy e cookie' },
        ],
      },
    ],
  },
  en: {
    title: 'Legal notice — Rotta',
    description:
      'Who provides Rotta: Carbon Stealth VCC, a Bulgarian company registered under EIK 208725180. Registered office, VAT number, contacts and hosting.',
    keywords: [
      'Rotta legal notice',
      'Carbon Stealth VCC',
      'transport software provider',
      'company details',
      'Rotta contacts',
      'Carbon Stealth',
    ],
    h1: 'Legal notice',
    intro: 'The information about the service provider required for information society services.',
    sections: [
      {
        h2: 'Who provides Rotta?',
        paras: [
          `${SUPPLIER.name} (${SUPPLIER.nameBg}), a single-member company with variable capital under Bulgarian law.`,
        ],
        items: [
          `Registered office: ${SUPPLIER_ADDRESS.en}`,
          `Bulgarian Commercial Register (Registry Agency), UIC/EIK ${SUPPLIER.eik}`,
          `VAT number: ${SUPPLIER.vat}`,
          `Email: ${SUPPLIER.email} · Privacy: ${SUPPLIER.privacyEmail}`,
          `Telephone: ${SUPPLIER.phone}`,
          `Website: ${SUPPLIER.url}`,
        ],
      },
      {
        h2: 'Where is the service hosted?',
        paras: [
          'Servers, database and backups are with netcup GmbH, in Germany. Rotta is a business-to-business (B2B) service.',
        ],
      },
      {
        h2: 'How do I report a security issue?',
        paras: [
          'Instructions and the contact are in the website’s security.txt file (/.well-known/security.txt).',
        ],
      },
      {
        h2: 'Point of contact (Regulation (EU) 2022/2065)',
        paras: [
          `The single point of contact for Member State authorities, the European Commission and users of the service is ${SUPPLIER.email}; languages: Italian, English, Bulgarian. Illegal content in the service can be reported to the same address, stating where it is and why it is illegal.`,
        ],
      },
      {
        h2: 'Content of this website',
        paras: [
          'Texts, images and the Rotta brand belong to Carbon Stealth VCC. The pages describe how the software works and are not legal, tax or employment advice: decisions on GPS, VAT, tachographs and transport documents remain with the company and its advisers.',
        ],
        links: [
          { id: 'terms', label: 'Subscription terms' },
          { id: 'privacy', label: 'Privacy and cookies' },
        ],
      },
    ],
  },
  bg: {
    title: 'Данни за фирмата — Rotta',
    description:
      'Кой предоставя Rotta: Carbon Stealth VCC, българско дружество, вписано в Търговския регистър с ЕИК 208725180. Седалище, ДДС номер, контакти и хостинг.',
    keywords: [
      'данни за фирмата Rotta',
      'Carbon Stealth VCC',
      'доставчик на софтуер за превози',
      'фирмени данни',
      'контакти Rotta',
      'Carbon Stealth',
    ],
    h1: 'Данни за фирмата',
    intro:
      'Информацията за доставчика на услугата, която се изисква за услугите на информационното общество.',
    sections: [
      {
        h2: 'Кой предоставя Rotta?',
        paras: [
          `${SUPPLIER.name} (${SUPPLIER.nameBg}), еднолично дружество с променлив капитал по българското право.`,
        ],
        items: [
          `Седалище и адрес на управление: ${SUPPLIER_ADDRESS.bg}`,
          `Търговски регистър (Агенция по вписванията), ЕИК ${SUPPLIER.eik}`,
          `ДДС номер: ${SUPPLIER.vat}`,
          `Имейл: ${SUPPLIER.email} · Поверителност: ${SUPPLIER.privacyEmail}`,
          `Телефон: ${SUPPLIER.phone}`,
          `Сайт: ${SUPPLIER.url}`,
        ],
      },
      {
        h2: 'Къде е услугата?',
        paras: [
          'Сървърите, базата данни и резервните копия са при netcup GmbH, в Германия. Rotta е услуга за фирми (B2B).',
        ],
      },
      {
        h2: 'Как да съобщя за проблем със сигурността?',
        paras: [
          'Указанията и контактът са във файла security.txt на сайта (/.well-known/security.txt).',
        ],
      },
      {
        h2: 'Точка за контакт (Регламент (ЕС) 2022/2065)',
        paras: [
          `Единната точка за контакт за органите на държавите членки, Европейската комисия и ползвателите на услугата е ${SUPPLIER.email}; езици: италиански, английски, български. На същия адрес може да се съобщи за незаконно съдържание в услугата, като се посочи къде е и защо е незаконно.`,
        ],
      },
      {
        h2: 'Съдържанието на сайта',
        paras: [
          'Текстовете, снимките и марката Rotta са на Carbon Stealth VCC. Страниците описват как работи софтуерът и не са правен, данъчен или трудовоправен съвет: решенията за GPS, ДДС, тахограф и документи за превоза остават за фирмата и консултантите ѝ.',
        ],
        links: [
          { id: 'terms', label: 'Условия на абонамента' },
          { id: 'privacy', label: 'Поверителност и бисквитки' },
        ],
      },
    ],
  },
};
