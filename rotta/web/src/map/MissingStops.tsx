import { useEffect, useRef } from 'react';
import { Link } from 'react-router';
import { useQueryClient } from '@tanstack/react-query';
import { ApiError } from '@/api/client';
import { useGeocodeDay, type MapTrip } from '@/api/map';
import { can, useSession } from '@/app/session';
import { useI18n } from '@/i18n/I18n';
import { Button } from '@/ui/Button';
import { Notice } from '@/ui/Page';

/**
 * Спирките без координати на деня (SPEC инв. 80): кои са, към кой курс, и „търси пак адресите“ за диспечера.
 * Геокодирането върви като задача във фоновия процес, затова картата се чете наново след малко.
 */
const REREAD_MS = [15_000, 45_000];

export function MissingStops({ trips, date }: { trips: MapTrip[]; date: string }) {
  const { t } = useI18n();
  const me = useSession();
  const qc = useQueryClient();
  const geocode = useGeocodeDay();
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  useEffect(() => () => timers.current.forEach(clearTimeout), []);
  const missing = trips.flatMap((trip) =>
    trip.stops.filter((s) => s.lat === null || s.lng === null).map((stop) => ({ trip, stop })),
  );
  if (!missing.length) return null;

  const retry = () =>
    geocode.mutate(date, {
      onSuccess: ({ queued }) => {
        if (!queued) return;
        timers.current.forEach(clearTimeout);
        timers.current = REREAD_MS.map((ms) =>
          setTimeout(() => void qc.invalidateQueries({ queryKey: ['map', date] }), ms),
        );
      },
    });
  const code = geocode.error instanceof ApiError ? geocode.error.code : null;
  const failure =
    code === 'GEOCODER_OFF'
      ? 'map.missing.off'
      : code === 'DATE_RANGE'
        ? 'map.missing.range'
        : 'error.generic';

  return (
    <details className="mb-3 rounded-2xl border border-line bg-panel px-4 py-3">
      <summary className="cursor-pointer text-[14px] text-ink-2">
        {t('map.missing', { n: missing.length })}
      </summary>
      <ul className="mt-3 divide-y divide-line">
        {missing.map(({ trip, stop }) => (
          <li
            key={stop.id}
            className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2 text-[14px]"
          >
            <span className="font-semibold">{stop.name}</span>
            {stop.city && <span className="text-ink-3">{stop.city}</span>}
            <Link to={`/viaggi/${trip.id}`} className="ml-auto text-sky-ink hover:underline">
              {trip.reference
                ? t('map.missing.trip', { ref: trip.reference })
                : t('map.missing.open')}
            </Link>
          </li>
        ))}
      </ul>
      <p className="mt-2 text-[13px] text-ink-3">{t('map.missing.lead')}</p>
      {can(me, 'DISPATCHER') && (
        <div className="mt-3 flex flex-col items-start gap-2">
          <Button small icon="Sync" disabled={geocode.isPending} onClick={retry}>
            {t('map.missing.retry')}
          </Button>
          {geocode.isSuccess && (
            <Notice tone="ok">
              {geocode.data.queued
                ? t('map.missing.queued', { n: geocode.data.queued })
                : t('map.missing.already')}
            </Notice>
          )}
          {geocode.isError && <Notice tone="error">{t(failure)}</Notice>}
        </div>
      )}
    </details>
  );
}
