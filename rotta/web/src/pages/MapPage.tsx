import { lazy, Suspense, useEffect, useMemo, useState } from 'react';
import { useLive, useMapDay } from '@/api/map';
import type { AccessPurpose } from '@/api/schemas';
import { useSession } from '@/app/session';
import { useI18n } from '@/i18n/I18n';
import type { MessageKey } from '@/i18n/it';
import { todayIso } from '@/lib/format';
import { LiveDrivers } from '@/map/LiveDrivers';
import { driverFeatures } from '@/map/live';
import { MissingStops } from '@/map/MissingStops';
import { PurposePicker } from '@/map/PurposePicker';
import type { Focus } from '@/map/StopsMap';
import { TextField } from '@/ui/Field';
import { Notice, PageHeader } from '@/ui/Page';

/**
 * Картата на деня (SPEC инв. 75, 80, 83) — MapLibre се зарежда само на тази страница. Позициите на шофьорите —
 * само днес, при включен GPS, за ролите с право и след избрана цел; всяко четене е в одита с целта.
 */
const StopsMap = lazy(() => import('@/map/StopsMap'));

/** Часовникът за „стара позиция“ — тиктака без да чете сървъра (четенето е в одита). */
function useNow(stepMs: number): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), stepMs);
    return () => clearInterval(id);
  }, [stepMs]);
  return now;
}

export function MapPage() {
  const { t } = useI18n();
  const me = useSession();
  const today = todayIso();
  const [date, setDate] = useState(today);
  const [focus, setFocus] = useState<Focus | null>(null);
  const day = useMapDay(date);
  const tracking = me.tracking ?? null;
  const [purpose, setPurpose] = useState<AccessPurpose | null>(null);
  const mayLive = date === today && !!tracking?.active && tracking.live;
  const showLive = mayLive && purpose !== null;
  const live = useLive(purpose, showLive);
  const dark = document.documentElement.getAttribute('data-theme') === 'dark';

  const trips = useMemo(() => day.data ?? [], [day.data]);
  const tripIds = useMemo(() => trips.map((x) => x.id), [trips]);
  const now = Math.max(useNow(30_000), live.dataUpdatedAt);
  const drivers = useMemo(
    () =>
      showLive && live.data
        ? driverFeatures(live.data.live, tripIds, now, live.data.samplingSeconds)
        : [],
    [showLive, live.data, tripIds, now],
  );

  // Защо няма позиции — една бележка, по реда на причините.
  const why: MessageKey | null = !tracking
    ? null
    : date !== today
      ? tracking.active && tracking.live
        ? 'map.live.otherDay'
        : null
      : !tracking.active
        ? 'map.live.off'
        : !tracking.live
          ? 'map.live.noRole'
          : null;

  return (
    <>
      <PageHeader title={t('map.title')}>
        <TextField
          label={t('map.date')}
          type="date"
          className="num"
          value={date}
          onChange={(e) => {
            setFocus(null);
            setDate(e.target.value);
          }}
        />
      </PageHeader>
      {day.isError && <Notice tone="error">{t('error.generic')}</Notice>}
      {why && <p className="mb-3 text-[14px] text-ink-2">{t(why)}</p>}
      {mayLive && tracking && (
        <PurposePicker
          purposes={tracking.purposes}
          value={purpose}
          onChange={setPurpose}
          className="mb-3 max-w-md"
        />
      )}
      <MissingStops trips={trips} date={date} />
      <div className={showLive ? 'grid grid-cols-1 gap-4 lg:grid-cols-[1fr_320px]' : ''}>
        <Suspense fallback={<p className="text-ink-3">{t('common.loading')}</p>}>
          <StopsMap trips={trips} drivers={drivers} focus={focus} dark={dark} />
        </Suspense>
        {showLive && live.isError && <Notice tone="error">{t('error.generic')}</Notice>}
        {showLive && live.data && (
          <LiveDrivers
            live={live.data.live}
            samplingSeconds={live.data.samplingSeconds}
            tripIds={tripIds}
            now={now}
            onFocus={(at) => setFocus({ at, key: Date.now() })}
          />
        )}
      </div>
    </>
  );
}
