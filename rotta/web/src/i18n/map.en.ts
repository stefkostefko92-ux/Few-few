import type { mapIt } from './map.it';

export const mapEn: Record<keyof typeof mapIt, string> = {
  'nav.map': 'Map',
  'map.title': 'Map of the day',
  'map.date': 'Day',
  'map.zoomIn': 'Zoom in',
  'map.zoomOut': 'Zoom out',
  'map.missing': 'Stops off the map, without coordinates: {n}',
  'map.noTiles': 'The map is not installed on the server yet (deploy/tiles/setup.sh).',
  'map.missing.lead':
    'Usually the address is incomplete or was not found. Fix it in the trip, or search the addresses again.',
  'map.missing.trip': 'Trip {ref}',
  'map.missing.open': 'Open the trip',
  'map.missing.retry': 'Search the addresses again',
  'map.missing.queued':
    '{n} addresses being searched: the map updates shortly. If a stop stays without a point, fix the address in the trip.',
  'map.missing.queued.one':
    '{n} address being searched: the map updates shortly. If the stop stays without a point, fix the address in the trip.',
  'map.missing.range': 'Only trips within 31 days of today can be searched again.',
  'map.missing.already':
    'These addresses were searched in the last 24 hours. If they are not found, correct them in the trip.',
  'map.missing.off':
    'Address search is not active on the server: it needs the OpenCage key in the master panel.',
  'map.live.title': 'Drivers on a trip',
  'map.live.none': 'No driver has GPS on right now.',
  'map.live.at': 'Position at {time}',
  'map.live.stale': 'No signal since {time}',
  'map.live.waiting': 'GPS on, no position yet',
  'map.live.break': 'On a break: the position is not recorded',
  'map.live.show': 'Show {name} on the map',
  'map.live.audit': 'Every look at the positions is kept in the activity log.',
  'map.live.otherDay':
    'The live position shows only on today’s map. A trip’s track is in its details.',
  'map.live.off': 'GPS is off: the owner turns it on in Settings, Driver position.',
  'map.live.noRole': 'Only the roles chosen by the owner in the GPS rules see the live position.',
  'track.title': 'GPS track',
  'track.lead':
    'The positions the phone recorded during the trip. Every look is kept in the activity log.',
  'track.show': 'Show the GPS track',
  'track.empty':
    'No positions: GPS was not on during the trip, or the positions were already deleted after the days set in the rules.',
  'track.refresh': 'Refresh',
  'track.denied': 'Only the roles chosen by the owner in the GPS rules see the track.',
};
