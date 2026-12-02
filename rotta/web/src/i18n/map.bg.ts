import type { mapIt } from './map.it';

export const mapBg: Record<keyof typeof mapIt, string> = {
  'nav.map': 'Карта',
  'map.title': 'Карта на деня',
  'map.date': 'Ден',
  'map.zoomIn': 'Увеличи',
  'map.zoomOut': 'Намали',
  'map.missing': '{n} спирки без координати не са на картата.',
  'map.noTiles': 'Картата още не е инсталирана на сървъра (deploy/tiles/setup.sh).',
};
