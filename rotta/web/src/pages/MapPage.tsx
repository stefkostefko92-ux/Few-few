import { lazy, Suspense, useState } from 'react';
import { useMapDay } from '@/api/map';
import { useI18n } from '@/i18n/I18n';
import { todayIso } from '@/lib/format';
import { TextField } from '@/ui/Field';
import { Notice, PageHeader } from '@/ui/Page';

/** Картата на деня (SPEC инв. 75) — MapLibre се зарежда само на тази страница. */
const StopsMap = lazy(() => import('@/map/StopsMap'));

export function MapPage() {
  const { t } = useI18n();
  const [date, setDate] = useState(todayIso());
  const day = useMapDay(date);
  const dark = document.documentElement.getAttribute('data-theme') === 'dark';
  const missing = (day.data ?? []).reduce(
    (n, tr) => n + tr.stops.filter((s) => s.lat === null || s.lng === null).length,
    0,
  );
  return (
    <>
      <PageHeader title={t('map.title')}>
        <TextField
          label={t('map.date')}
          type="date"
          className="num"
          value={date}
          onChange={(e) => setDate(e.target.value)}
        />
      </PageHeader>
      {day.isError && <Notice tone="error">{t('error.generic')}</Notice>}
      {missing > 0 && (
        <p className="mb-3 text-[13px] text-ink-3">{t('map.missing', { n: missing })}</p>
      )}
      <Suspense fallback={<p className="text-ink-3">{t('common.loading')}</p>}>
        <StopsMap trips={day.data ?? []} dark={dark} />
      </Suspense>
    </>
  );
}
