import type { assignIt } from './assign.it';

export const assignEn: Record<keyof typeof assignIt, string> = {
  'assign.action': 'Drivers',
  'assign.title': 'Drivers of {plate}',
  'assign.lead':
    'Who drives this vehicle and since when. History stays: an assignment started before today is closed with a last day; one starting today or later is deleted.',
  'assign.current': 'Assigned to: {names}',
  'assign.none': 'No driver assigned.',
  'assign.driver': 'Driver',
  'assign.from': 'From',
  'assign.to': 'To (optional)',
  'assign.note': 'Note',
  'assign.add': 'Assign',
  'assign.open': 'ongoing',
  'assign.end': 'End',
  'assign.lastDay': 'Last day',
  'assign.lastDayHint': 'From the next day the vehicle is no longer assigned to the driver.',
  'assign.endConfirm': 'Confirm',
  'assign.remove': 'Delete',
  'assign.history': 'History',
  'assign.err.ASSIGNMENT_OVERLAP': 'This driver already has this vehicle on those dates.',
  'assign.err.ASSIGNMENT_STARTED':
    'An assignment started before today is closed with a last day, not deleted.',
  'assign.loadFailed': 'The assigned vehicles could not be loaded. Try again shortly.',
  'assign.vehiclesLabel': 'Vehicles:',
  'editor.vehicleAuto': 'Vehicle assigned to this driver',
};
