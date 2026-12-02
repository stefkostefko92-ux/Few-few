import type { assignIt } from './assign.it';

export const assignEn: Record<keyof typeof assignIt, string> = {
  'assign.action': 'Drivers',
  'assign.title': 'Drivers of {plate}',
  'assign.lead':
    'Who drives this vehicle and since when. History stays: a started assignment is closed, not deleted.',
  'assign.current': 'Assigned to: {names}',
  'assign.none': 'No driver assigned.',
  'assign.driver': 'Driver',
  'assign.from': 'From',
  'assign.to': 'To (optional)',
  'assign.note': 'Note',
  'assign.add': 'Assign',
  'assign.open': 'ongoing',
  'assign.end': 'End yesterday',
  'assign.remove': 'Remove (not started yet)',
  'assign.history': 'History',
  'assign.err.ASSIGNMENT_OVERLAP': 'This driver already has this vehicle on those dates.',
  'assign.err.ASSIGNMENT_STARTED': 'A started assignment is closed with an end date.',
  'assign.vehicles': 'Vehicles: {plates}',
  'editor.vehicleAuto': 'Vehicle assigned to this driver',
};
