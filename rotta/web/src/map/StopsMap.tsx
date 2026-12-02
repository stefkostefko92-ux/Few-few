import { useEffect, useRef, useState } from 'react';
import maplibregl, { type GeoJSONSource, type StyleSpecification } from 'maplibre-gl';
import { Protocol } from 'pmtiles';
import { layers, namedFlavor } from '@protomaps/basemaps';
import type { MapTrip } from '@/api/map';
import { featuresOf } from './features';
import { useI18n } from '@/i18n/I18n';

/**
 * Картата на деня (SPEC инв. 75): спирките с координати по курс, в реда им. Плочките, шрифтовете и спрайтовете
 * са на нашия сървър (/tiles, PMTiles) — никакви външни заявки. Без SVG: MapLibre рисува в WebGL canvas,
 * бутоните са наши (вградените контроли на MapLibre ползват SVG), CSS-ът на MapLibre не се зарежда.
 */
const TILES = '/tiles/italy.pmtiles';

let protocol: Protocol | null = null;
function ensureProtocol(): void {
  if (protocol) return;
  protocol = new Protocol();
  maplibregl.addProtocol('pmtiles', protocol.tile);
}

function styleFor(dark: boolean, lang: string): StyleSpecification {
  const origin = window.location.origin;
  const flavor = dark ? 'dark' : 'light';
  return {
    version: 8,
    glyphs: `${origin}/tiles/fonts/{fontstack}/{range}.pbf`,
    sprite: `${origin}/tiles/sprites/v4/${flavor}`,
    sources: {
      protomaps: { type: 'vector', url: `pmtiles://${origin}${TILES}` },
    },
    layers: layers('protomaps', namedFlavor(flavor), { lang }),
  };
}

export default function StopsMap({ trips, dark }: { trips: MapTrip[]; dark: boolean }) {
  const { t, locale } = useI18n();
  const box = useRef<HTMLDivElement>(null);
  const map = useRef<maplibregl.Map | null>(null);
  const [tiles, setTiles] = useState<'checking' | 'ok' | 'missing'>('checking');
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let alive = true;
    void fetch(TILES, { method: 'HEAD' })
      .then((r) => alive && setTiles(r.ok ? 'ok' : 'missing'))
      .catch(() => alive && setTiles('missing'));
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    if (tiles !== 'ok' || !box.current) return;
    ensureProtocol();
    const m = new maplibregl.Map({
      container: box.current,
      style: styleFor(dark, locale),
      center: [12.5, 42.5],
      zoom: 5,
      attributionControl: false,
    });
    m.on('load', () => {
      m.addSource('lines', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
      m.addSource('stops', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
      m.addLayer({
        id: 'lines',
        type: 'line',
        source: 'lines',
        paint: { 'line-color': ['get', 'color'], 'line-width': 3, 'line-opacity': 0.8 },
      });
      m.addLayer({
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
      m.addLayer({
        id: 'seq',
        type: 'symbol',
        source: 'stops',
        layout: {
          'text-field': ['get', 'seq'],
          'text-font': ['Noto Sans Medium'],
          'text-size': 11,
        },
        paint: { 'text-color': '#111111' },
      });
      map.current = m;
      setReady(true);
    });
    return () => {
      setReady(false);
      map.current = null;
      m.remove();
    };
  }, [tiles, dark, locale]);

  useEffect(() => {
    const m = map.current;
    if (!ready || !m) return;
    const { points, lines } = featuresOf(trips);
    (m.getSource('stops') as GeoJSONSource | undefined)?.setData({
      type: 'FeatureCollection',
      features: points,
    });
    (m.getSource('lines') as GeoJSONSource | undefined)?.setData({
      type: 'FeatureCollection',
      features: lines,
    });
    if (points.length) {
      const b = new maplibregl.LngLatBounds();
      for (const p of points) b.extend(p.geometry.coordinates as [number, number]);
      m.fitBounds(b, { padding: 48, maxZoom: 12, duration: 0 });
    }
  }, [trips, ready]);

  if (tiles === 'missing') {
    return (
      <p className="rounded-2xl bg-road px-4 py-3 text-[14px] text-ink-2">{t('map.noTiles')}</p>
    );
  }
  return (
    <div className="relative h-[70vh] min-h-[360px] overflow-hidden rounded-2xl border border-line">
      <div
        ref={box}
        className="rotta-map absolute inset-0"
        aria-label={t('map.title')}
        role="region"
      />
      <div className="absolute top-3 right-3 flex flex-col overflow-hidden rounded-xl border border-line bg-panel shadow">
        <button
          type="button"
          className="h-9 w-9 text-lg font-bold"
          aria-label={t('map.zoomIn')}
          onClick={() => map.current?.zoomIn()}
        >
          +
        </button>
        <button
          type="button"
          className="h-9 w-9 border-t border-line text-lg font-bold"
          aria-label={t('map.zoomOut')}
          onClick={() => map.current?.zoomOut()}
        >
          −
        </button>
      </div>
      <p className="absolute right-2 bottom-1 rounded bg-panel/80 px-1.5 text-[11px] text-ink-2">
        ©{' '}
        <a
          href="https://www.openstreetmap.org/copyright"
          target="_blank"
          rel="noopener"
          className="underline"
        >
          OpenStreetMap
        </a>{' '}
        · Protomaps
      </p>
    </div>
  );
}
