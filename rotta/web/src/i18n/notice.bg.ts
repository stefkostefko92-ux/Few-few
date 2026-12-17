import type { noticeIt } from './notice.it';

/** Известието за промяна на договора от мастър панела (SPEC инв. 110, т. 8.2 от условията) — български. */
export const noticeBg: Record<keyof typeof noticeIt, string> = {
  'notice.title': 'Известие за промяна на договора',
  'notice.lead':
    'Новата версия на условията и на споразумението по чл. 28 стига по имейл до титуляря на всяка фирма поне 30 дни преди да влезе в сила (т. 8.2). След известието плащанията и поканите искат новата версия.',
  'notice.version': 'Версия в кода: {version}',
  'notice.changes': 'Какво се променя (текстът на писмото):',
  'notice.noChanges':
    'Липсва резюмето на промените за тази версия: известието не може да се прати.',
  'notice.effectiveOn': 'В сила от',
  'notice.effectiveHint': 'Поне 30 дни от днес (италианско време), най-много 180.',
  'notice.send': 'Прати известието',
  'notice.sent': 'Известието е пратено: писмата тръгват до няколко минути.',
  'notice.list': 'Пратени известия',
  'notice.item': 'Версия {version}, в сила от {date}',
  'notice.counts': 'Пратени: {sent} · чакат: {pending} · непратени: {failed}',
  'notice.failed': 'Непратени',
  'notice.err.NO_OWNER': 'няма активен титуляр',
  'notice.err.SEND_FAILED': 'неуспешно пращане',
  'notice.resend': 'Прати пак',
  'notice.later': 'Пратени със закъснение: за тях новата версия важи от по-късна дата',
  'notice.laterItem': '{company} — {email}: от {date}',
  'notice.resent': 'Нов опит: вече пратените писма не тръгват пак.',
  'notice.done': 'За версия {version} известието вече е пратено.',
  'notice.e.NOTICE_TOO_SOON': 'Датата трябва да е поне 30 дни от днес.',
  'notice.e.NOTICE_TOO_LATE': 'Датата не може да е повече от 180 дни от днес.',
  'notice.e.NOTICE_EXISTS': 'За тази версия известието вече е пратено.',
  'notice.e.SMTP_MISSING': 'Първо настройте пощата (Интеграции → SMTP).',
  'notice.e.CHANGES_MISSING': 'Липсва резюмето на промените за тази версия.',
  'notice.e.NOTICE_REQUIRED': 'За друга версия първо пратете известието за промяна (т. 8.2).',
};
