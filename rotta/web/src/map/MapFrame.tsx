import { useEffect, useRef, useState } from 'react';
import maplibregl, { type StyleSpecification } from 'maplibre-gl';
import { Protocol } from 'pmtiles';
import { layers, namedFlavor } from '@protomaps/basemaps';
import { useI18n } from '@/i18n/I18n';

/**
 * Рамката на картата (SPEC инв. 75): плочките, шрифтовете и спрайтовете са на нашия сървър (/tiles, PMTiles) —
 * никакви външни заявки. Без SVG: MapLibre рисува в WebGL canvas, бутоните са наши (вградените контроли на
 * MapLibre ползват SVG), CSS-ът на MapLibre не се зарежда. Слоевете добавя този, който ползва рамката.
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

/** Шрифтът на надписите — от /tiles/fonts. */
export const LABEL_FONT = ['Noto Sans Medium'];

export function MapFrame({
  dark,
  label,
  className = 'h-[70vh] min-h-[360px]',
  onReady,
}: {
  dark: boolean;
  label: string;
  className?: string;
  /** Картата след „load“, null при сваляне; функцията трябва да е стабилна (напр. setState). */
  onReady: (map: maplibregl.Map | null) => void;
}) {
  const { t, locale } = useI18n();
  const box = useRef<HTMLDivElement>(null);
  const map = useRef<maplibregl.Map | null>(null);
  const [tiles, setTiles] = useState<'checking' | 'ok' | 'missing'>('checking');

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
      map.current = m;
      onReady(m);
    });
    return () => {
      onReady(null);
      map.current = null;
      m.remove();
    };
  }, [tiles, dark, locale, onReady]);

  if (tiles === 'missing') {
    return (
      <p className="rounded-2xl bg-road px-4 py-3 text-[14px] text-ink-2">{t('map.noTiles')}</p>
    );
  }
  return (
    <div className={`relative overflow-hidden rounded-2xl border border-line ${className}`}>
      <div ref={box} className="rotta-map absolute inset-0" aria-label={label} role="region" />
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
