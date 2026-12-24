import { useEffect, useRef, useState } from 'react';
import maplibregl, { type GeoJSONSource } from 'maplibre-gl';
import type { Feature, LineString, Point } from 'geojson';
import type { TrackSegment } from '@/api/map';
import { useI18n } from '@/i18n/I18n';
import { STATUS, TRACK_COLOR } from './features';
import type { TrackPoint } from './live';
import { LABEL_FONT, MapFrame } from './MapFrame';

/**
 * Пътят на курса (SPEC инв. 80, 83): отсечките от сървъра — по улиците плътно (оценка), правите между пробите на
 * пунктир, прекъснати при пауза, сесия и празнина; пробите са точки, първата и последната — по-големи; спирките
 * с координати на адреса. Зарежда се само след изрично искане (TripTrack).
 */
export interface TrackStop {
  seq: number;
  status: keyof typeof STATUS;
  lat: number;
  lng: number;
}

const LINE = TRACK_COLOR;
const EMPTY = { type: 'FeatureCollection' as const, features: [] };

export default function TrackMap({
  points,
  segments,
  stops,
  dark,
}: {
  points: TrackPoint[];
  segments: TrackSegment[];
  stops: TrackStop[];
  dark: boolean;
}) {
  const { t } = useI18n();
  const [map, setMap] = useState<maplibregl.Map | null>(null);

  useEffect(() => {
    if (!map) return;
    map.addSource('track', { type: 'geojson', data: EMPTY });
    map.addSource('samples', { type: 'geojson', data: EMPTY });
    map.addSource('ends', { type: 'geojson', data: EMPTY });
    map.addSource('stops', { type: 'geojson', data: EMPTY });
    map.addLayer({
      id: 'road',
      type: 'line',
      source: 'track',
      filter: ['==', ['get', 'kind'], 'road'],
      layout: { 'line-join': 'round', 'line-cap': 'round' },
      paint: { 'line-color': LINE, 'line-width': 4, 'line-opacity': 0.85 },
    });
    map.addLayer({
      id: 'straight',
      type: 'line',
      source: 'track',
      filter: ['==', ['get', 'kind'], 'straight'],
      paint: {
        'line-color': LINE,
        'line-width': 3,
        'line-opacity': 0.85,
        'line-dasharray': [2, 2],
      },
    });
    map.addLayer({
      id: 'samples',
      type: 'circle',
      source: 'samples',
      paint: {
        'circle-radius': 3.5,
        'circle-color': LINE,
        'circle-stroke-color': '#FFFFFF',
        'circle-stroke-width': 1,
      },
    });
    map.addLayer({
      id: 'stops',
      type: 'circle',
      source: 'stops',
      paint: {
        'circle-radius': 9,
        'circle-color': ['get', 'fill'],
        'circle-stroke-color': '#5E5C64',
        'circle-stroke-width': 2,
      },
    });
    map.addLayer({
      id: 'seq',
      type: 'symbol',
      source: 'stops',
      layout: { 'text-field': ['get', 'seq'], 'text-font': LABEL_FONT, 'text-size': 11 },
      paint: { 'text-color': '#111111' },
    });
    map.addLayer({
      id: 'ends',
      type: 'circle',
      source: 'ends',
      paint: {
        'circle-radius': 7,
        'circle-color': ['get', 'fill'],
        'circle-stroke-color': LINE,
        'circle-stroke-width': 3,
      },
    });
  }, [map]);

  // Детайлът на курса се прерисува при всеки сигнал на живо: спирките следват съдържанието си, не масива, а
  // изгледът се мести само при нови проби — мащабът и местенето на потребителя остават.
  const stopsKey = stops.map((s) => `${s.seq}:${s.status}:${s.lat}:${s.lng}`).join('|');
  const latestStops = useRef(stops);
  latestStops.current = stops;

  useEffect(() => {
    if (!map) return;
    const marks: Feature<Point>[] = latestStops.current.map((s) => ({
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [s.lng, s.lat] },
      properties: { seq: String(s.seq), fill: STATUS[s.status] },
    }));
    (map.getSource('stops') as GeoJSONSource | undefined)?.setData({
      type: 'FeatureCollection',
      features: marks,
    });
  }, [map, stopsKey]);

  useEffect(() => {
    if (!map) return;
    const lines: Feature<LineString>[] = segments
      .filter((g) => g.coords.length > 1)
      .map((g) => ({
        type: 'Feature',
        geometry: { type: 'LineString', coordinates: g.coords },
        properties: { kind: g.kind },
      }));
    const samples: Feature<Point>[] = points.map((p) => ({
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [p.lng, p.lat] },
      properties: {},
    }));
    const ends: Feature<Point>[] = [points[0], points.at(-1)]
      .filter((p): p is TrackPoint => !!p)
      .map((p, i) => ({
        type: 'Feature',
        geometry: { type: 'Point', coordinates: [p.lng, p.lat] },
        // Началото е празно, краят — плътен.
        properties: { fill: i === 0 ? '#FFFFFF' : LINE },
      }));
    const set = (id: string, features: Feature[]) =>
      (map.getSource(id) as GeoJSONSource | undefined)?.setData({
        type: 'FeatureCollection',
        features,
      });
    set('track', lines);
    set('samples', samples);
    set('ends', ends);
    const all = [
      ...segments.flatMap((g) => g.coords),
      ...points.map((p): [number, number] => [p.lng, p.lat]),
      ...latestStops.current.map((s): [number, number] => [s.lng, s.lat]),
    ];
    if (!all.length) return;
    const b = new maplibregl.LngLatBounds();
    for (const c of all) b.extend(c);
    map.fitBounds(b, { padding: 40, maxZoom: 14, duration: 0 });
  }, [map, points, segments]);

  return (
    <MapFrame
      dark={dark}
      label={t('track.title')}
      className="h-[420px] min-h-[300px]"
      onReady={setMap}
    />
  );
}
