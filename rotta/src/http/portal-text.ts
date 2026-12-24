import { z } from 'zod';

/**
 * Текстовете на портала за възложителя (SPEC инв. 73) в трите езика — един речник, еднакви ключове (тест).
 * Езикът: италиански по подразбиране, другият само по `?lang=` (езикът на браузъра не се гледа).
 */
export const PORTAL_LANGS = ['it', 'en', 'bg'] as const;
export type PortalLang = (typeof PORTAL_LANGS)[number];

export const PORTAL_TEXT = {
  it: {
    title: 'Le tue spedizioni',
    lead: 'Stato dei viaggi degli ultimi 30 giorni e dei prossimi 14.',
    none: 'Nessun viaggio in questo periodo.',
    ref: 'Rif.',
    pickup: 'Ritiro',
    delivery: 'Consegna',
    planned: 'Previsto',
    eta: 'Arrivo stimato',
    done: 'Completato',
    pod: 'Prova di consegna (PDF)',
    trip: {
      PLANNED: 'Pianificato',
      IN_PROGRESS: 'In viaggio',
      COMPLETED: 'Completato',
      CANCELLED: 'Annullato',
    },
    stop: { PENDING: 'In attesa', DONE: 'Fatto', FAILED: 'Non riuscito' },
    updated: 'Aggiornato',
    languages: 'Lingua',
    notFound: {
      title: 'Link non valido',
      text: 'Questo link non è valido, è scaduto o è stato revocato. Chiedi un nuovo link all’azienda di trasporto.',
    },
    tooMany: {
      title: 'Troppe richieste',
      text: 'Troppe richieste in poco tempo. Riprova tra un minuto.',
    },
  },
  en: {
    title: 'Your shipments',
    lead: 'Status of trips from the last 30 days and the next 14.',
    none: 'No trips in this period.',
    ref: 'Ref.',
    pickup: 'Pickup',
    delivery: 'Delivery',
    planned: 'Planned',
    eta: 'Estimated arrival',
    done: 'Completed',
    pod: 'Proof of delivery (PDF)',
    trip: {
      PLANNED: 'Planned',
      IN_PROGRESS: 'On the road',
      COMPLETED: 'Completed',
      CANCELLED: 'Cancelled',
    },
    stop: { PENDING: 'Waiting', DONE: 'Done', FAILED: 'Not completed' },
    updated: 'Updated',
    languages: 'Language',
    notFound: {
      title: 'Link not valid',
      text: 'This link is not valid, has expired or has been revoked. Ask the transport company for a new link.',
    },
    tooMany: {
      title: 'Too many requests',
      text: 'Too many requests in a short time. Try again in a minute.',
    },
  },
  bg: {
    title: 'Вашите пратки',
    lead: 'Състоянието на курсовете от последните 30 дни и следващите 14.',
    none: 'Няма курсове за този период.',
    ref: 'Реф.',
    pickup: 'Натоварване',
    delivery: 'Доставка',
    planned: 'Планирано',
    eta: 'Очаквано пристигане',
    done: 'Приключено',
    pod: 'Доказателство за доставка (PDF)',
    trip: {
      PLANNED: 'Планиран',
      IN_PROGRESS: 'На път',
      COMPLETED: 'Приключен',
      CANCELLED: 'Отменен',
    },
    stop: { PENDING: 'Чака', DONE: 'Готово', FAILED: 'Неуспешно' },
    updated: 'Обновено',
    languages: 'Език',
    notFound: {
      title: 'Невалиден линк',
      text: 'Линкът е невалиден, изтекъл или отменен. Поискайте нов линк от транспортната фирма.',
    },
    tooMany: {
      title: 'Твърде много заявки',
      text: 'Твърде много заявки за кратко време. Опитайте пак след минута.',
    },
  },
} as const;

const LangQuery = z.object({ lang: z.enum(PORTAL_LANGS) });

/** Клиентите са италиански фирми: без `?lang=` (или с непознат, повторен) — италиански (SPEC инв. 73). */
export function portalLang(query: unknown): PortalLang {
  const q = LangQuery.safeParse(query);
  return q.success ? q.data.lang : 'it';
}
