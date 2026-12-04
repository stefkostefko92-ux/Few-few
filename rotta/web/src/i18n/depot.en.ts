import type { depotIt } from './depot.it';

/** "Return to base" (SPEC inv. 89) — English. */
export const depotEn: Record<keyof typeof depotIt, string> = {
  'settings.depot': 'Return to base',
  'depot.lead':
    "Where the vehicles go back at the end of a trip: the company's base or depot, the same for every driver. It is not a driver's home address.",
  'depot.copy': 'Copy from the registered office',
  'depot.auto': 'Add the return to every new trip',
  'depot.autoHint':
    'Every new trip, whether created by hand, from the Plan, from orders or from CSV, ends with the stop "Return to base". You can remove it from a single trip. On arrival the driver only taps "I\'m back at base".',
  'depot.appNote':
    'Before you turn it on, drivers need app 0.2.6 or later: older versions show the return as a delivery.',
  'depot.save': 'Save the base',
  'depot.saved': 'Base saved.',
  'depot.err.missing': 'The automatic return needs the base address.',
  'stop.kind.RETURN': 'Return to base',
  'editor.return.toggle': 'End the trip with the return to base',
  'editor.return.last': 'Always the last stop: the driver only taps "I\'m back at base".',
  'editor.return.noDepot': 'The base address is missing: set it to add the return.',
  'editor.return.done': 'The driver is already back at base.',
  'editor.return.settings': 'Set the base',
  'editor.return.tripClosed': 'The trip is closed: the return can no longer be added.',
};
