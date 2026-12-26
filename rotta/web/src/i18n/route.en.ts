import type { routeIt } from './route.it';

export const routeEn: Record<keyof typeof routeIt, string> = {
  'purpose.label': 'Reason for viewing',
  'purpose.choose': 'Choose the reason',
  'purpose.OPERATIONS': 'Organising the service',
  'purpose.SAFETY': 'Driver safety or emergency',
  'purpose.ASSET': 'Protecting the vehicle and the load',
  'purpose.CUSTOMER_CLAIM': 'Customer complaint about a delivery',
  'purpose.lead': 'The reason is kept in the activity log together with the viewing.',
  'purpose.none':
    'The owner has not chosen the reasons for viewing in the GPS rules yet: without a reason, positions cannot be read.',
  'purpose.denied':
    'The owner no longer allows this reason. Reload the page and choose another one.',
  'track.off': 'The owner has not turned on the trip route in the GPS rules.',
  'track.points': '{n} positions from {from} to {to}.',
  'track.kmRoad': 'About {km} km by road (estimate): do not use for pay or invoices.',
  'track.kmStraight':
    'About {km} km in a straight line between positions (estimate): do not use for pay or invoices.',
  'track.reconstructed': 'Route rebuilt on roads — an estimate, not measured.',
  'track.unavailable':
    'Rebuilding on roads is not available right now: positions are joined by straight lines.',
  'track.gaps': 'The line stops during breaks, between sessions and where positions are missing.',
  'track.noDisciplinary': 'Not usable for disciplinary purposes (art. 4(3) Law 300/1970).',
  'track.evidence':
    'Disciplinary use stated in the drivers’ notice for this trip’s positions: only the recorded points count, not the rebuilt route.',
  'track.legend.road': 'Rebuilt road (estimate)',
  'track.legend.straight': 'Straight line between two positions',
  'track.legend.point': 'Recorded position',
  'gps.purposes': 'Allowed reasons for viewing (from the agreement or the authorisation)',
  'gps.purposesHint': 'Whoever views positions picks one of these reasons every time.',
  'gps.route': 'Trip route',
  'gps.routeView': 'Show the trip route to the office',
  'gps.routeClause': 'Clause of the agreement or authorisation that allows it',
  'gps.routeReconstruction': 'Rebuild the route on roads (estimate, not measured)',
  'gps.disciplinaryUse':
    'The drivers’ notice provides for disciplinary use (art. 4(3) Law 300/1970)',
  'gps.disciplinaryHint':
    'Without this, the route is marked “Not usable for disciplinary purposes”. With it, it applies only to positions collected from when you turn it on, and only the recorded points count, not the rebuilt route.',
  'gps.err.ROUTE_CLAUSE_REQUIRED':
    'To show the route, enter the clause of the agreement or the authorisation.',
  'gps.err.RECONSTRUCTION_NEEDS_ROUTE':
    'Rebuilding on roads can only be on together with the route.',
  'gps.err.PURPOSES_REQUIRED':
    'Choose at least one reason for viewing: without a reason nobody sees positions.',
  'settings.gpsPurposes': 'Allowed reasons: {list}.',
  'settings.gpsNoPurposes': 'No reason for viewing chosen: nobody sees positions.',
  'settings.routeOn': 'Trip route visible ({clause}).',
  'settings.routeRebuilt': 'The route is rebuilt on roads as an estimate.',
  'settings.routeOff': 'Trip route not visible to the office.',
  'settings.disciplinaryOn':
    'Disciplinary use stated in the drivers’ notice, for positions collected since it was turned on: only the recorded points count.',
  'settings.disciplinaryOff': 'Not usable for disciplinary purposes.',
};
