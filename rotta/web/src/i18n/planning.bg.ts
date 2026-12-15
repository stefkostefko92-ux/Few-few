import type { planningIt } from './planning.it';

/** Планът по часове (SPEC инв. 85) — български. */
export const planningBg: Record<keyof typeof planningIt, string> = {
  'plan.days': 'Дните от седмицата',
  'plan.dayTrips': 'Курсове: {n}',
  'plan.driver': 'Шофьор',
  'plan.noTime': 'Без час',
  'plan.tripLabel': '{name}, {from}–{to}, {stops}',
  'plan.tripNoTime': '{name}, без час, {stops}',
  'plan.nextDay': 'продължава след полунощ',
  'plan.newFor': 'Нов курс за {name}',
  'plan.now': 'Сега',
  'plan.cm.title': 'Поръчки за планиране',
  'plan.cm.hint': 'Пуснете ги върху шофьор и час или натиснете „Планирай“.',
  'plan.cm.none': 'Няма поръчки за планиране.',
  'plan.cm.load': 'Товарене {date}',
  'plan.schedule': 'Планирай',
  'plan.scheduleCode': 'Планирай {code}',
  'plan.dialog.day': 'Ден: {day}',
  'plan.dialog.hour': 'Час на тръгване',
  'plan.dialog.rule':
    'Ако шофьорът вече има курс в този ден, поръчката влиза в него. Иначе се създава нов курс с неговия камион.',
  'plan.created': '{code}: нов курс за {name}.',
  'plan.added': '{code}: добавена към курса на {name}.',
  'editor.start': 'Час на тръгване',
  'trip.start': 'Тръгване',
};
