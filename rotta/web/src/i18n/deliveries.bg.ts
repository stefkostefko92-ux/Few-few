import type { deliveriesIt } from './deliveries.it';

export const deliveriesBg: Record<keyof typeof deliveriesIt, string> = {
  'deliveries.action': 'Доставки',
  'deliveries.title': 'Доставки на {name}',
  'deliveries.lead':
    'Доставките за календарния месец. Виждат ги само шофьорът и ръководителите (Manager и нагоре).',
  'deliveries.prev': 'Предишен месец',
  'deliveries.next': 'Следващ месец',
  'deliveries.total': 'доставки за месеца',
  'deliveries.pending': 'За проверка: {n}',
  'deliveries.lastCheck': 'Последна проверка: {date}',
  'deliveries.neverChecked': 'Още не са проверявани',
  'deliveries.check': 'Нулирай след проверка',
  'deliveries.checkConfirm':
    'Проверихте ли {n} доставки на {name}? Броячът „за проверка“ става нула; историята за месеца остава.',
  'deliveries.checkDone': 'Проверката е записана.',
  'deliveries.changed': 'Междувременно има нови доставки: вижте новия брой и опитайте пак.',
  'deliveries.csv': 'Свали CSV',
  'deliveries.empty': 'Няма доставки през този месец.',
  'deliveries.checked': 'проверена',
  'deliveries.unchecked': 'за проверка',
  'deliveries.failed': 'Недоставени: {n} (не се броят)',
  'deliveries.checks': 'Проверки през месеца',
  'deliveries.checkCount': '{n} доставки',
  'deliveries.checkCount.one': '{n} доставка',
  'deliveries.truncated': 'Месецът има над 5000 реда: показани са най-новите.',
  'deliveries.trip': 'Курс {ref}',
};
