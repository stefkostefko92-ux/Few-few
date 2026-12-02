import type { mapIt } from './map.it';

export const mapEn: Record<keyof typeof mapIt, string> = {
  'nav.map': 'Map',
  'map.title': 'Map of the day',
  'map.date': 'Day',
  'map.zoomIn': 'Zoom in',
  'map.zoomOut': 'Zoom out',
  'map.missing': '{n} stops without coordinates are not on the map.',
  'map.noTiles': 'The map is not installed on the server yet (deploy/tiles/setup.sh).',
};
