import { SUPPLIER } from './supplier.js';
import type { NoticeLang } from './changes.js';

/**
 * Писмото за нова версия на договора (условия т. 8.2; SPEC инв. 110): версия, дата на влизане в сила, какво се
 * променя, линкове към новите и предишните текстове, правото на отказ с възстановяване (т. 7.1, б. b) и износа на
 * данните (т. 6.5). На езика на получателя; в en и bg — че обвързващ е италианският текст.
 */
export interface NoticeMailInput {
  lang: NoticeLang;
  name: string;
  companyName: string;
  version: string;
  previousVersion: string | null;
  /** YYYY-MM-DD, денят на влизане в сила (Рим). */
  effectiveOn: string;
  publicUrl: string;
  changes: readonly string[];
}

const LOCALE: Record<NoticeLang, string> = { it: 'it-IT', en: 'en-GB', bg: 'bg-BG' };

export function formatNoticeDate(ymd: string, lang: NoticeLang): string {
  const [y, m, d] = ymd.split('-').map(Number);
  return new Intl.DateTimeFormat(LOCALE[lang], {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(Date.UTC(y!, m! - 1, d!)));
}

const docs = (base: string, v: string) => ({
  conditions: `${base}/legale/condizioni-abbonamento-${v}.pdf`,
  dpa: `${base}/legale/accordo-art28-${v}.pdf`,
});

interface Words {
  subject: (v: string, company: string) => string;
  hello: (name: string) => string;
  intro: (company: string, v: string, date: string) => string;
  what: string;
  newDocs: string;
  oldDocs: (v: string) => string;
  conditions: string;
  dpa: string;
  accept: string;
  refuse: (date: string) => string;
  binding: string | null;
}

const WORDS: Record<NoticeLang, Words> = {
  it: {
    subject: (v, c) => `Rotta: nuova versione ${v} delle condizioni e dell’accordo art. 28 — ${c}`,
    hello: (n) => `Buongiorno ${n},`,
    intro: (c, v, d) =>
      `ti scriviamo come titolare dell’account di ${c}. Le condizioni di abbonamento a Rotta e l’accordo sul trattamento dei dati (Allegato A, art. 28 GDPR) cambiano: la versione ${v} è efficace dal ${d} (art. 8.2 delle condizioni).`,
    what: 'Cosa cambia:',
    newDocs: 'I nuovi testi:',
    oldDocs: (v) => `I testi della versione precedente (${v}):`,
    conditions: 'Condizioni',
    dpa: 'Accordo art. 28 GDPR (Allegato A)',
    accept:
      'La nuova versione si accetta nel servizio al primo pagamento successivo a questo avviso. Le modifiche non cambiano il prezzo, la durata né il numero massimo di autisti del Periodo in corso né dei Periodi già pagati, salvo obblighi di legge.',
    refuse: (d) =>
      `Se non accetti le modifiche, puoi recedere entro il ${d} scrivendo a ${SUPPLIER.email}. Il recesso ha effetto da quella data o, se lo chiedi, da una data anteriore; ti rimborsiamo la parte non goduta del Periodo pagato: la quota dell’importo pagato in proporzione ai giorni che restano dalla data in cui il recesso ha effetto, e l’intero importo dei Periodi pagati e non ancora iniziati (artt. 7.1, lett. b, e 8.2). Prima puoi scaricare tutti i tuoi dati dal servizio (art. 6.5); dopo il recesso restano disponibili per i termini dell’art. 6.4.`,
    binding: null,
  },
  en: {
    subject: (v, c) => `Rotta: new version ${v} of the terms and of the art. 28 agreement — ${c}`,
    hello: (n) => `Hello ${n},`,
    intro: (c, v, d) =>
      `we are writing to you as the account holder of ${c}. The Rotta subscription terms and the data processing agreement (Annex A, art. 28 GDPR) are changing: version ${v} takes effect on ${d} (art. 8.2 of the terms).`,
    what: 'What changes:',
    newDocs: 'The new texts:',
    oldDocs: (v) => `The texts of the previous version (${v}):`,
    conditions: 'Terms',
    dpa: 'Art. 28 GDPR agreement (Annex A)',
    accept:
      'You accept the new version in the service at the first payment after this notice. The changes do not alter the price, the duration or the maximum number of drivers of the current Period or of Periods already paid, unless the law requires otherwise.',
    refuse: (d) =>
      `If you do not accept the changes, you may withdraw on or before ${d} by writing to ${SUPPLIER.email}. The withdrawal takes effect on that date or, if you ask, on an earlier date; we refund the unused part of the paid Period: the share of the amount paid in proportion to the days left from the date the withdrawal takes effect, and the full amount of Periods paid but not yet started (arts. 7.1(b) and 8.2). Before that you can download all your data from the service (art. 6.5); after the withdrawal they remain available for the periods of art. 6.4.`,
    binding:
      'The Italian text of the terms and of Annex A is the binding one; this email and the translations are for convenience.',
  },
  bg: {
    subject: (v, c) => `Rotta: нова версия ${v} на условията и на споразумението по чл. 28 — ${c}`,
    hello: (n) => `Здравейте, ${n},`,
    intro: (c, v, d) =>
      `пишем Ви като титуляр на акаунта на ${c}. Условията за абонамент за Rotta и споразумението за обработване на данни (Приложение A, чл. 28 GDPR) се променят: версия ${v} влиза в сила на ${d} (чл. 8.2 от условията).`,
    what: 'Какво се променя:',
    newDocs: 'Новите текстове:',
    oldDocs: (v) => `Текстовете на предишната версия (${v}):`,
    conditions: 'Условия',
    dpa: 'Споразумение по чл. 28 GDPR (Приложение A)',
    accept:
      'Новата версия се приема в услугата при първото плащане след това известие. Промените не променят цената, срока и максималния брой шофьори на текущия Период и на вече платените Периоди, освен ако законът изисква друго.',
    refuse: (d) =>
      `Ако не приемате промените, можете да се откажете от договора до ${d}, като пишете на ${SUPPLIER.email}. Отказът има действие от тази дата или, ако поискате, от по-ранна дата; връщаме неизползваната част от платения Период: частта от платената сума, пропорционална на дните, оставащи от датата, от която отказът има действие, и цялата сума за платените Периоди, които още не са започнали (чл. 7.1, буква „б“, и чл. 8.2). Преди това можете да изтеглите всички свои данни от услугата (чл. 6.5); след отказа те остават достъпни в сроковете по чл. 6.4.`,
    binding:
      'Обвързващ е италианският текст на условията и на Приложение A; това писмо и преводите са за удобство.',
  },
};

export function contractNoticeMail(input: NoticeMailInput): { subject: string; text: string } {
  const w = WORDS[input.lang];
  const date = formatNoticeDate(input.effectiveOn, input.lang);
  const now = docs(input.publicUrl, input.version);
  const before = input.previousVersion ? docs(input.publicUrl, input.previousVersion) : null;
  const lines = [
    w.hello(input.name),
    '',
    w.intro(input.companyName, input.version, date),
    '',
    w.what,
    ...input.changes.map((c) => `- ${c}`),
    '',
    w.newDocs,
    `${w.conditions}: ${now.conditions}`,
    `${w.dpa}: ${now.dpa}`,
    ...(before && input.previousVersion
      ? [
          '',
          w.oldDocs(input.previousVersion),
          `${w.conditions}: ${before.conditions}`,
          `${w.dpa}: ${before.dpa}`,
        ]
      : []),
    '',
    w.accept,
    '',
    w.refuse(date),
    ...(w.binding ? ['', w.binding] : []),
    '',
    `Rotta — ${SUPPLIER.name} — ${SUPPLIER.url}`,
  ];
  return { subject: w.subject(input.version, input.companyName), text: lines.join('\n') };
}
