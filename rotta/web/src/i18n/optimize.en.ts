import type { optimizeIt } from './optimize.it';

/** The stop order Rotta suggests (SPEC inv. 99) — English. */
export const optimizeEn: Record<keyof typeof optimizeIt, string> = {
  'opt.title': 'Stop order',
  'opt.hint':
    'Rotta suggests a quicker order from the saved addresses, always with the pickup before its delivery and taking time windows into account. The order only changes when you save the trip.',
  'opt.run': 'Optimise the order',
  'opt.apply': 'Apply the order',
  'opt.applied': 'Order applied: save the trip to confirm it.',
  'opt.same': 'The current order is already the best.',
  'opt.unsaved': 'Save the trip first: there is a new stop.',
  'opt.few': 'At least two stops still to do are needed.',
  'opt.now': 'Current order',
  'opt.proposed': 'Proposal',
  'opt.km': 'Kilometres',
  'opt.time': 'Total time (driving, waiting and stops)',
  'opt.late': 'Late stops',
  'opt.duration': '{h} h {m} min',
  'opt.minutes': '{m} min',
  'opt.lateValue': '{n} ({min} min)',
  'opt.route': '{from}, {to}.',
  'opt.from.LAST_DONE': 'Starting from the last stop done',
  'opt.from.DEPOT': 'Starting from the base',
  'opt.from.FREE': 'Starting from the first stop',
  'opt.to.DEPOT': 'back to base',
  'opt.to.FREE': 'ending at the last stop',
  'opt.noWindows': 'Without a trip start time, time windows are not counted.',
  'opt.fixed': 'In the current order a delivery comes before its pickup: the proposal fixes it.',
  'opt.err.NO_COORDS':
    'Some stops are not on the map yet: check the addresses, save and try again in a few minutes.',
  'opt.err.ROUTING_OFF': 'Route calculation is not enabled on the platform.',
  'opt.err.NO_ROUTE': 'There is no road route between two stops: check the addresses.',
  'opt.err.ROUTING_FAILED': 'Route calculation is not answering. Try again shortly.',
  'opt.err.TOO_MANY_STOPS': 'Too many stops to order: 98 at most.',
  'opt.err.STOPS_CHANGED': 'The stops have changed: save the trip and try again.',
  'opt.err.TRIP_CLOSED': 'The trip is closed: its order can no longer change.',
};
