import type { tachoIt } from './tacho.it';

export const tachoBg: Record<keyof typeof tachoIt, string> = {
  'nav.tacho': 'Тахограф',
  'tacho.title': 'Тахограф и време за шофиране',
  'tacho.driver': 'Шофьор',
  'tacho.from': 'От',
  'tacho.to': 'До',
  'tacho.upload': 'Качи файла от картата',
  'tacho.uploadHint':
    'Файл, свален от картата на шофьора (.ddd, .c1b, .tgd, .esm). Срокът за сваляне се мести сам с 28 дни.',
  'tacho.uploading': 'Качване…',
  'tacho.imported': 'Качено: {n} дейности от {from} до {to}.',
  'tacho.nameMismatch':
    'Внимание: картата е на {holder}, а не на този шофьор. Проверете дали сте избрали правилния.',
  'tacho.err.NOT_DRIVER_CARD':
    'Това не е файл от карта на шофьор (може да е от превоза или от друг вид).',
  'tacho.err.CARD_FILE': 'Файлът от картата е непълен или повреден. Свалете го отново.',
  'tacho.err.TOO_LARGE': 'Файлът е над 2 MB: не е файл от картата на водача.',
  'tacho.err.span': 'Най-дълъг период: {n} дни.',
  'tacho.pickDriver': 'Първо избери шофьора: файлът се свързва с неговата карта.',
  'tacho.err.ALREADY_IMPORTED': 'Този файл вече е качен.',
  'tacho.none': 'Няма данни за този период. Качете файла от картата на шофьора.',
  'tacho.lastImport': 'Последно качване: {at}',
  'tacho.total': 'Шофиране за периода: {h}',
  'tacho.disclaimer':
    'Ориентировъчно изчисление по Рег. (ЕО) 561/2006, за планиране: важи официалният анализ на тахографа.',
  'tacho.days': '{n} дни',
  'tacho.days.one': '{n} ден',
  'tacho.ok': 'Няма възможни нарушения за периода.',
  'tacho.infringements': 'Възможни нарушения',
  'tacho.kind.DRIVING': 'Шофиране',
  'tacho.kind.WORK': 'Друга работа',
  'tacho.kind.AVAILABLE': 'Разположение',
  'tacho.kind.REST': 'Почивка',
  'tacho.kind.UNKNOWN': 'Картата не е в тахографа',
  'tacho.inf.CONTINUOUS_DRIVING':
    'Непрекъснато шофиране {value} без 45 минути почивка (най-много 4 ч 30)',
  'tacho.inf.DAILY_DRIVING': 'Дневно шофиране {value} (най-много 10 ч)',
  'tacho.inf.DAILY_DRIVING_EXTENSIONS': '{n} дни над 9 ч в една седмица (най-много 2)',
  'tacho.inf.WEEKLY_DRIVING': 'Седмично шофиране {value} (най-много 56 ч)',
  'tacho.inf.FORTNIGHT_DRIVING': 'Шофиране за две седмици {value} (най-много 90 ч)',
  'tacho.inf.DAILY_REST': 'Дневна почивка само {value} за 24 часа (поне 9 ч)',
  'tacho.inf.WEEKLY_REST': 'Седмична почивка {value} след предишната (най-много 6 дни)',
};
