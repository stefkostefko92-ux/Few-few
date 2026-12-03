import { lazy, Suspense, useState } from 'react';
import { ApiError } from '@/api/client';
import { useTrack } from '@/api/map';
import { useI18n } from '@/i18n/I18n';
import { timeOf } from '@/lib/format';
import { Button } from '@/ui/Button';
import { Notice, Panel } from '@/ui/Page';
import { trackSummary } from './live';
import type { TrackStop } from './TrackMap';

/**
 * Пътят на курса в детайла му (SPEC инв. 80): чете се само след натискане — всяко четене е ред в одита по шофьор.
 * „Aggiorna“ чете наново по желание, никога само.
 */
const TrackMap = lazy(() => import('./TrackMap'));

export function TripTrack({ tripId, stops }: { tripId: string; stops: TrackStop[] }) {
  const { t, tag } = useI18n();
  const [asked, setAsked] = useState(false);
  const track = useTrack(tripId, asked);
  const dark = document.documentElement.getAttribute('data-theme') === 'dark';
  const denied = track.error instanceof ApiError && track.error.status === 403;
  const points = track.data ?? [];
  const sum = trackSummary(points);

  return (
    <Panel className="p-5">
      <h2 className="font-bold">{t('track.title')}</h2>
      <p className="mt-1 mb-3 text-[13px] text-ink-2">{t('track.lead')}</p>
      {!asked ? (
        <Button icon="Route" onClick={() => setAsked(true)}>
          {t('track.show')}
        </Button>
      ) : track.isPending ? (
        <p className="text-ink-3">{t('common.loading')}</p>
      ) : track.isError ? (
        <Notice tone="error">{t(denied ? 'track.denied' : 'error.generic')}</Notice>
      ) : sum.count === 0 ? (
        <p className="text-[14px] text-ink-2">{t('track.empty')}</p>
      ) : (
        <div className="flex flex-col gap-3">
          <p className="text-[14px]">
            {t('track.summary', {
              n: sum.count,
              from: timeOf(sum.from, tag),
              to: timeOf(sum.to, tag),
              km: Math.round(sum.km),
            })}
          </p>
          <Suspense fallback={<p className="text-ink-3">{t('common.loading')}</p>}>
            <TrackMap points={points} stops={stops} dark={dark} />
          </Suspense>
          <div>
            <Button
              small
              icon="Sync"
              disabled={track.isFetching}
              onClick={() => void track.refetch()}
            >
              {t('track.refresh')}
            </Button>
          </div>
        </div>
      )}
    </Panel>
  );
}
