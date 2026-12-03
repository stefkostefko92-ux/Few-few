import { lazy, Suspense, useState } from 'react';
import { ApiError } from '@/api/client';
import { useTrack } from '@/api/map';
import type { AccessPurpose } from '@/api/schemas';
import { useI18n } from '@/i18n/I18n';
import type { MessageKey } from '@/i18n/it';
import { timeOf } from '@/lib/format';
import { Button } from '@/ui/Button';
import { Notice, Panel } from '@/ui/Page';
import { trackSummary } from './live';
import { PurposePicker } from './PurposePicker';
import { TrackLegend } from './TrackLegend';
import type { TrackStop } from './TrackMap';

/**
 * Пътят на курса в детайла му (SPEC инв. 80, 83): чете се само след избрана цел и натискане — всяко четене е ред
 * в одита по шофьор с целта. „Aggiorna“ чете наново по желание, никога само. Пътят по улиците е оценка и го
 * казва; дисциплинарната бележка следва правилата на OWNER.
 */
const TrackMap = lazy(() => import('./TrackMap'));

/** Отказът казва какво липсва: ролята, целта или включеният път. */
const REFUSALS: Record<string, MessageKey> = {
  PURPOSE_NOT_ALLOWED: 'purpose.denied',
  ROUTE_VIEW_OFF: 'track.off',
};

export function TripTrack({
  tripId,
  stops,
  purposes,
}: {
  tripId: string;
  stops: TrackStop[];
  purposes: readonly AccessPurpose[];
}) {
  const { t, tag } = useI18n();
  const [purpose, setPurpose] = useState<AccessPurpose | null>(null);
  const [asked, setAsked] = useState(false);
  const track = useTrack(tripId, purpose, asked);
  const dark = document.documentElement.getAttribute('data-theme') === 'dark';
  const refusal =
    track.error instanceof ApiError && track.error.status === 403
      ? (REFUSALS[track.error.code] ?? 'track.denied')
      : 'error.generic';
  const data = track.data;
  const sum = trackSummary(data?.positions ?? []);
  const km = new Intl.NumberFormat(tag, { maximumFractionDigits: 1 }).format(data?.km ?? 0);

  return (
    <Panel className="p-5">
      <h2 className="font-bold">{t('track.title')}</h2>
      <p className="mt-1 mb-3 text-[13px] text-ink-2">{t('track.lead')}</p>
      <PurposePicker
        purposes={purposes}
        value={purpose}
        onChange={(next) => {
          // Нова цел = ново четене само след ново натискане (инв. 83: одитът пази целта, с която е поискано).
          setPurpose(next);
          setAsked(false);
        }}
        className="mb-3"
      />
      {purposes.length > 0 &&
        (!asked ? (
          <Button icon="Route" disabled={!purpose} onClick={() => setAsked(true)}>
            {t('track.show')}
          </Button>
        ) : track.isPending ? (
          <p className="text-ink-3">{t('common.loading')}</p>
        ) : track.isError ? (
          <Notice tone="error">{t(refusal)}</Notice>
        ) : !data || sum.count === 0 ? (
          <p className="text-[14px] text-ink-2">{t('track.empty')}</p>
        ) : (
          <div className="flex flex-col gap-3">
            <p className="text-[14px]">
              {t('track.points', {
                n: sum.count,
                from: timeOf(sum.from, tag),
                to: timeOf(sum.to, tag),
              })}{' '}
              {t(data.reconstruction === 'ok' ? 'track.kmRoad' : 'track.kmStraight', { km })}
            </p>
            {data.reconstruction === 'ok' && (
              <p className="text-[14px] font-semibold">{t('track.reconstructed')}</p>
            )}
            {data.reconstruction === 'unavailable' && <Notice>{t('track.unavailable')}</Notice>}
            <Suspense fallback={<p className="text-ink-3">{t('common.loading')}</p>}>
              <TrackMap
                points={data.positions}
                segments={data.segments}
                stops={stops}
                dark={dark}
              />
            </Suspense>
            <TrackLegend segments={data.segments} />
            <p className="text-[13px] text-ink-2">{t('track.gaps')}</p>
            <p className="text-[13px] font-semibold">
              {t(data.disciplinary ? 'track.evidence' : 'track.noDisciplinary')}
            </p>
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
        ))}
    </Panel>
  );
}
