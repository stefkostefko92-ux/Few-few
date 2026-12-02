import type { assignIt } from './assign.it';

export const assignBg: Record<keyof typeof assignIt, string> = {
  'assign.action': 'Шофьори',
  'assign.title': 'Шофьори на {plate}',
  'assign.lead':
    'Кой кара този камион и от кога. Историята остава: започнатото разпределение се приключва, не се трие.',
  'assign.current': 'Даден на: {names}',
  'assign.none': 'Няма даден шофьор.',
  'assign.driver': 'Шофьор',
  'assign.from': 'От',
  'assign.to': 'До (по избор)',
  'assign.note': 'Бележка',
  'assign.add': 'Дай камиона',
  'assign.open': 'текущо',
  'assign.end': 'Приключи вчера',
  'assign.remove': 'Махни (още не е започнало)',
  'assign.history': 'История',
  'assign.err.ASSIGNMENT_OVERLAP': 'Този шофьор вече има този камион в тези дати.',
  'assign.err.ASSIGNMENT_STARTED': 'Започнатото разпределение се приключва с крайна дата.',
  'assign.vehicles': 'Камиони: {plates}',
  'editor.vehicleAuto': 'Камионът, даден на този шофьор',
};
