import type { assignIt } from './assign.it';

export const assignBg: Record<keyof typeof assignIt, string> = {
  'assign.action': 'Шофьори',
  'assign.title': 'Шофьори на {plate}',
  'assign.lead':
    'Кой кара този камион и от кога. Историята остава: започнатото преди днес се приключва с последен ден; това от днес или по-нататък се изтрива.',
  'assign.current': 'Даден на: {names}',
  'assign.none': 'Няма даден шофьор.',
  'assign.driver': 'Шофьор',
  'assign.from': 'От',
  'assign.to': 'До (по избор)',
  'assign.note': 'Бележка',
  'assign.add': 'Дай камиона',
  'assign.open': 'текущо',
  'assign.end': 'Приключи',
  'assign.lastDay': 'Последен ден',
  'assign.lastDayHint': 'От следващия ден камионът вече не е на шофьора.',
  'assign.endConfirm': 'Потвърди',
  'assign.remove': 'Изтрий',
  'assign.history': 'История',
  'assign.err.ASSIGNMENT_OVERLAP': 'Този шофьор вече има този камион в тези дати.',
  'assign.err.ASSIGNMENT_STARTED':
    'Разпределение, започнало преди днес, се приключва с последен ден, не се трие.',
  'assign.loadFailed': 'Камионите по шофьори не се заредиха. Опитай пак след малко.',
  'assign.vehiclesLabel': 'Камиони:',
  'editor.vehicleAuto': 'Камионът, даден на този шофьор',
};
