import type { LandingLang } from '../content.js';
import type { HubText } from './types.js';

/** Разделът „Функции“ (SPEC инв. 88): картите водят до деветте страници. */
export const HUB: Record<LandingLang, HubText> = {
  it: {
    title: 'Funzionalità del software per autotrasporto — Rotta',
    description:
      'App autisti, GPS solo in viaggio, fattura elettronica, tachigrafo, CMR e pianificazione per autista e ora: cosa fa Rotta, punto per punto.',
    keywords: [
      'software autotrasporto',
      'TMS conto terzi',
      'gestionale trasporti',
      'funzionalità TMS',
      'fattura elettronica trasporti',
      'Carbon Stealth',
    ],
    h1: 'Cosa fa Rotta, funzione per funzione',
    lead: 'Dall’ordine del cliente alla fattura, passando per il telefono dell’autista: ogni pagina spiega una funzione, con i passi e le risposte alle domande più comuni.',
    more: 'Leggi come funziona',
    faqH2: 'Domande frequenti',
    others: 'Le altre funzionalità',
  },
  en: {
    title: 'Haulage software features — Rotta',
    description:
      'Driver app, GPS only during trips, FatturaPA e-invoicing, tachograph, CMR consignment notes, planning by driver and hour: what Rotta does, point by point.',
    keywords: [
      'haulage software',
      'transport management system',
      'trucking company software',
      'TMS features',
      'Italian e-invoicing for hauliers',
      'Carbon Stealth',
    ],
    h1: 'What Rotta does, feature by feature',
    lead: 'From the customer’s order to the invoice, by way of the driver’s phone: each page explains one feature, with the steps and answers to the most common questions.',
    more: 'See how it works',
    faqH2: 'Frequently asked questions',
    others: 'Other features',
  },
  bg: {
    title: 'Функции на софтуера за превозвачи — Rotta',
    description:
      'Приложение за шофьори, GPS само в курса, електронни фактури, тахограф, CMR и планиране по шофьор и час: какво прави Rotta, точка по точка.',
    keywords: [
      'софтуер за превозвачи',
      'TMS система',
      'софтуер за транспортна фирма',
      'функции на TMS',
      'електронни фактури за превоз',
      'Carbon Stealth',
    ],
    h1: 'Какво прави Rotta, функция по функция',
    lead: 'От поръчката на клиента до фактурата, през телефона на шофьора: всяка страница обяснява една функция, със стъпките и отговорите на най-честите въпроси.',
    more: 'Виж как работи',
    faqH2: 'Често задавани въпроси',
    others: 'Другите функции',
  },
};
