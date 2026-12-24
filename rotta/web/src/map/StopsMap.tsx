import { useEffect, useRef, useState } from 'react';
import maplibregl, { type GeoJSONSource } from 'maplibre-gl';
import type { Feature, Point } from 'geojson';
import type { MapTrip } from '@/api/map';
import { useI18n } from '@/i18n/I18n';
import { featuresOf } from './features';
import { LABEL_FONT, MapFrame } from './MapFrame';

/**
 * Картата на деня (SPEC инв. 75, 80): спирките с координати по курс, в реда им, и — само за ролите с право —
 * последната позиция на всеки шофьор в курс. Данните на шофьорите идват готови (map/live.ts).
 */
export interface Focus {
  at: [number, number];
  key: number;
}

const EMPTY = { type: 'FeatureCollection' as const, features: [] };

export default function StopsMap({
  trips,
  drivers = [],
  focus = null,
  dark,
}: {
  trips: MapTrip[];
  drivers?: Feature<Point>[];
  focus?: Focus | null;
  dark: boolean;
}) {
  const { t } = useI18n();
  const [map, setMap] = useState<maplibregl.Map | null>(null);
  const fitted = useRef('');

  useEffect(() => {
    if (!map) return;
    fitted.current = '';
    map.addSource('lines', { type: 'geojson', data: EMPTY });
    map.addSource('stops', { type: 'geojson', data: EMPTY });
    map.addSource('drivers', { type: 'geojson', data: EMPTY });
    map.addLayer({
      id: 'lines',
      type: 'line',
      source: 'lines',
      paint: { 'line-color': ['get', 'color'], 'line-width': 3, 'line-opacity': 0.8 },
    });
    map.addLayer({
      id: 'stops',
      type: 'circle',
      source: 'stops',
      paint: {
        'circle-radius': 9,
        'circle-color': ['get', 'fill'],
        'circle-stroke-color': ['get', 'color'],
        'circle-stroke-width': 3,
      },
    });
    map.addLayer({
      id: 'seq',
      type: 'symbol',
      source: 'stops',
      layout: { 'text-field': ['get', 'seq'], 'text-font': LABEL_FONT, 'text-size': 11 },
      paint: { 'text-color': '#111111' },
    });
    // Шофьорът е по-голям от спирката: дебел пръстен в цвета на курса, сива сърцевина, ако позицията е стара.
    map.addLayer({
      id: 'drivers',
      type: 'circle',
      source: 'drivers',
      paint: {
        'circle-radius': 12,
        'circle-color': ['get', 'fill'],
        'circle-stroke-color': ['get', 'color'],
        'circle-stroke-width': 5,
      },
    });
    map.addLayer({
      id: 'driver-names',
      type: 'symbol',
      source: 'drivers',
      layout: {
        'text-field': ['get', 'name'],
        'text-font': LABEL_FONT,
        'text-size': 13,
        'text-offset': [0, 1.6],
        'text-anchor': 'top',
      },
      paint: {
        'text-color': dark ? '#FFFFFF' : '#111111',
        'text-halo-color': dark ? '#111111' : '#FFFFFF',
        'text-halo-width': 2,
      },
    });
    // Смяна на темата създава нова карта (MapFrame), затова `dark` тук е винаги на текущата.
  }, [map]);

  useEffect(() => {
    if (!map) return;
    const { points, lines } = featuresOf(trips);
    (map.getSource('stops') as GeoJSONSource | undefined)?.setData({
      type: 'FeatureCollection',
      features: points,
    });
    (map.getSource('lines') as GeoJSONSource | undefined)?.setData({
      type: 'FeatureCollection',
      features: lines,
    });
    (map.getSource('drivers') as GeoJSONSource | undefined)?.setData({
      type: 'FeatureCollection',
      features: drivers,
    });
    // Рамкира се при нов ден и когато шофьорите се появят — не на всяка нова позиция, за да не бяга картата.
    const key = `${trips.map((x) => x.id).join()}|${drivers.length > 0}`;
    const all = [...points, ...drivers];
    if (key === fitted.current || !all.length) return;
    fitted.current = key;
    const b = new maplibregl.LngLatBounds();
    for (const p of all) b.extend(p.geometry.coordinates as [number, number]);
    map.fitBounds(b, { padding: 48, maxZoom: 12, duration: 0 });
  }, [map, trips, drivers]);

  useEffect(() => {
    if (!map || !focus) return;
    map.flyTo({ center: focus.at, zoom: Math.max(map.getZoom(), 11) });
  }, [map, focus]);

  return <MapFrame dark={dark} label={t('map.title')} onReady={setMap} />;
}
