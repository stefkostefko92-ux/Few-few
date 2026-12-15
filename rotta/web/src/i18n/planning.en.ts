import type { planningIt } from './planning.it';

/** The hourly plan (SPEC inv. 85) — English. */
export const planningEn: Record<keyof typeof planningIt, string> = {
  'plan.days': 'Days of the week',
  'plan.dayTrips': 'Trips: {n}',
  'plan.driver': 'Driver',
  'plan.noTime': 'No time',
  'plan.tripLabel': '{name}, {from}–{to}, {stops}',
  'plan.tripNoTime': '{name}, no time, {stops}',
  'plan.nextDay': 'continues after midnight',
  'plan.newFor': 'New trip for {name}',
  'plan.now': 'Now',
  'plan.cm.title': 'Orders to plan',
  'plan.cm.hint': 'Drag them onto a driver and an hour, or use “Plan”.',
  'plan.cm.none': 'No orders to plan.',
  'plan.cm.load': 'Loading {date}',
  'plan.schedule': 'Plan',
  'plan.scheduleCode': 'Plan {code}',
  'plan.dialog.day': 'Day: {day}',
  'plan.dialog.hour': 'Start time',
  'plan.dialog.rule':
    'If the driver already has a trip on this day, the order goes into it. Otherwise a new trip is created with the driver’s truck.',
  'plan.created': '{code}: new trip for {name}.',
  'plan.added': '{code}: added to the trip of {name}.',
  'editor.start': 'Start time',
  'trip.start': 'Start',
};
