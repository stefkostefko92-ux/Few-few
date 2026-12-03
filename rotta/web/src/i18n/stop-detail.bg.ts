import type { stopDetailIt } from './stop-detail.it';

/** Изискванията на мястото, метрите от пода и „Прочетена“ (SPEC инв. 86) — български. */
export const stopDetailBg: Record<keyof typeof stopDetailIt, string> = {
  'needs.TAIL_LIFT': 'Падащ борд',
  'needs.PALLET_JACK': 'Транспалетна количка',
  'needs.CRANE': 'Кран',
  'needs.FORKLIFT': 'Мотокар',
  'needs.REFRIGERATED': 'Контролирана температура',
  'editor.needs': 'Изисквания на мястото',
  'editor.loadingM': 'Метри от пода',
  'stop.loading': '{m} м от пода',
  'stop.read': 'Прочетена {time}',
  'stop.readOld': 'Прочетена {time}, преди промяната',
  'stop.unread': 'Още непрочетена',
};
