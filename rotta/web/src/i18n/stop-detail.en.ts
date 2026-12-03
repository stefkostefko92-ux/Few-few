import type { stopDetailIt } from './stop-detail.it';

/** Stop requirements, loading metres and “Read” (SPEC inv. 86) — English. */
export const stopDetailEn: Record<keyof typeof stopDetailIt, string> = {
  'needs.TAIL_LIFT': 'Tail lift',
  'needs.PALLET_JACK': 'Pallet jack',
  'needs.CRANE': 'Crane',
  'needs.FORKLIFT': 'Forklift',
  'needs.REFRIGERATED': 'Temperature-controlled',
  'editor.needs': 'Requirements',
  'editor.loadingM': 'Loading metres',
  'stop.loading': '{m} loading metres',
  'stop.read': 'Read {time}',
  'stop.readOld': 'Read {time}, before the change',
  'stop.unread': 'Not read yet',
};
