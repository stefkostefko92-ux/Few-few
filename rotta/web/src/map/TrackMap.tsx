import { useEffect, useState } from 'react';
import maplibregl, { type GeoJSONSource } from 'maplibre-gl';
import type { Feature, LineString, Point } from 'geojson';
import { useI18n } from '@/i18n/I18n';
import { COLORS, STATUS } from './features';
import type { TrackPoint } from './live';
import { LABEL_FONT, MapFrame } from './MapFrame';

/**
 * Пътят на курса (SPEC инв. 80): линия по пробите на телефона, първата и последната проба и спирките с
 * координати на адреса. Зарежда се само след изрично искане (TripTrack).
 */
export interface TrackStop {
  seq: number;
  status: keyof typeof STATUS;
  lat: number;
  lng: number;
}

const LINE = COLORS[0]!;
const EMPTY = { type: 'FeatureCollection' as const, features: [] };

export default function TrackMap({
  points,
  stops,
  dark,
}: {
  points: TrackPoint[];
  stops: TrackStop[];
  dark: boolean;
}) {
  const { t } = useI18n();
  const [map, setMap] = useState<maplibregl.Map | null>(null);

  useEffect(() => {
    if (!map) return;
    map.addSource('track', { type: 'geojson', data: EMPTY });
    map.addSource('ends', { type: 'geojson', data: EMPTY });
    map.addSource('stops', { type: 'geojson', data: EMPTY });
    map.addLayer({
      id: 'track',
      type: 'line',
      source: 'track',
      layout: { 'line-join': 'round', 'line-cap': 'round' },
      paint: { 'line-color': LINE, 'line-width': 4, 'line-opacity': 0.85 },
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

  useEffect(() => {
    if (!map) return;
    const coords = points.map((p) => [p.lng, p.lat]);
    const line: Feature<LineString>[] =
      coords.length > 1
        ? [
            {
              type: 'Feature',
              geometry: { type: 'LineString', coordinates: coords },
              properties: {},
            },
          ]
        : [];
    const ends: Feature<Point>[] = [points[0], points.at(-1)]
      .filter((p): p is TrackPoint => !!p)
      .map((p, i) => ({
        type: 'Feature',
        geometry: { type: 'Point', coordinates: [p.lng, p.lat] },
        // Началото е празно, краят — плътен.
        properties: { fill: i === 0 ? '#FFFFFF' : LINE },
      }));
    const marks: Feature<Point>[] = stops.map((s) => ({
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [s.lng, s.lat] },
      properties: { seq: String(s.seq), fill: STATUS[s.status] },
    }));
    (map.getSource('track') as GeoJSONSource | undefined)?.setData({
      type: 'FeatureCollection',
      features: line,
    });
    (map.getSource('ends') as GeoJSONSource | undefined)?.setData({
      type: 'FeatureCollection',
      features: ends,
    });
    (map.getSource('stops') as GeoJSONSource | undefined)?.setData({
      type: 'FeatureCollection',
      features: marks,
    });
    const all = [...coords, ...marks.map((m) => m.geometry.coordinates)];
    if (!all.length) return;
    const b = new maplibregl.LngLatBounds();
    for (const c of all) b.extend(c as [number, number]);
    map.fitBounds(b, { padding: 40, maxZoom: 14, duration: 0 });
  }, [map, points, stops]);

  return (
    <MapFrame
      dark={dark}
      label={t('track.title')}
      className="h-[420px] min-h-[300px]"
      onReady={setMap}
    />
  );
}
