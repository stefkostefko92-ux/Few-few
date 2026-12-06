import type { etaIt } from './eta.it';

/** Estimated arrival from positions and arrival in the zone (SPEC inv. 107, GPS_ETA module) — English. */
export const etaEn: Record<keyof typeof etaIt, string> = {
  'eta.legend': 'Estimated arrival and arrival in the zone',
  'eta.hint':
    'They only use positions already accepted: no extra positions and no assessment of the driver. The estimate and the arrival in the zone are indicative.',
  'eta.moduleOff':
    'First turn on the “Estimated arrivals” module in Settings → Driver position: it is turned on by accepting the version of the agreement that describes these uses.',
  'eta.fromPositions': 'Estimate the arrival from the latest accepted positions',
  'eta.arrival': 'Mark when the truck gets close to a stop',
  'eta.radius': 'Zone radius (m, 100–1000)',
  'eta.clause': 'Clause of the agreement or authorisation that provides for these uses',
  'eta.summaryOn': 'Estimated arrival from positions on ({clause}).',
  'eta.summaryOff': 'Estimated arrival from positions off.',
  'eta.arrivalOn': 'Arrival within {radius} m: only the roles that see positions see it.',
  'eta.arrivalOff': 'Arrival in the zone off.',
  'eta.board': 'Estimated arrival {time}',
  'eta.near': 'In the zone (indicative)',
  'eta.err.POSITION_USE_CLAUSE_REQUIRED':
    'The estimated arrival and the arrival in the zone need the clause of the agreement or authorisation.',
  'eta.err.ARRIVAL_NEEDS_VIEWERS':
    'Only the roles that see positions see the arrival in the zone: choose at least one.',
  'eta.err.MODULE_OFF': 'The “Estimated arrivals” module is off: turn it on and try again.',
  'eta.mod.title': 'Estimated arrivals',
  'eta.mod.intro':
    'With the module on, the owner can also use the positions already collected to estimate the arrival time at stops and to mark when the truck is close to a stop. These are further uses of the positions: they need a clause of the union agreement or authorisation that provides for them and the information notice to drivers (Art. 13 GDPR, Art. 4(3) Law 300/1970 and Art. 1-bis Legislative Decree 152/1997). The customer only gets the time rounded up to the next quarter hour, never the position. The estimates are deleted with the positions and when the stop is closed. It is turned on by accepting the version of the data processing agreement that describes it.',
  'eta.mod.enabled': 'Estimated arrivals on (agreement version {v}).',
  'eta.mod.disableHint':
    'If you turn it off, the estimated arrival and the arrival in the zone are switched off in the GPS rules and the estimates already calculated are deleted at once.',
  'eta.mod.enable': 'Turn on estimated arrivals',
  'eta.mod.disable': 'Turn off estimated arrivals',
};
