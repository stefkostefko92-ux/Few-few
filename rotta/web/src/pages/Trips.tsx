import { useState } from 'react';
import { Link } from 'react-router';
import { errorKey } from '@/api/errors';
import { useTrips } from '@/api/queries';
import { can, useSession } from '@/app/session';
import { useI18n } from '@/i18n/I18n';
import { addDays, dayLabel, isIsoDate, todayIso } from '@/lib/format';
import { matches } from '@/lib/search';
import { Icon } from '@/ui/Icon';
import { Chip, Empty, Notice, PageHeader, Panel } from '@/ui/Page';
import { Button } from '@/ui/Button';
import { TextField } from '@/ui/Field';
import { SearchField } from '@/ui/SearchField';
import { ImportCsv } from '@/trips/ImportCsv';

/** The server's widest period for the list (`RangeQuery` in `trip-schema.ts`). */
const MAX_SPAN_DAYS = 30;

/**
 * Курсовете за избран период — по подразбиране от седмица назад до две напред; сървърът дава до 30 дни
 * (SPEC инв. 48).
 */
export function Trips() {
  const { t, tag } = useI18n();
  const me = useSession();
  const today = todayIso();
  const [from, setFrom] = useState(() => addDays(today, -7));
  const [to, setTo] = useState(() => addDays(today, 14));
  const periodError =
    !isIsoDate(from) || !isIsoDate(to)
      ? t('trips.err.period')
      : from > to
        ? t('km.reversed')
        : to > addDays(from, MAX_SPAN_DAYS)
          ? t('trips.err.span', { n: MAX_SPAN_DAYS })
          : null;
  const trips = useTrips(from, to, periodError === null);
  const [importing, setImporting] = useState(false);
  const [query, setQuery] = useState('');
  const list = trips.data?.trips;
  const rows = (list ?? []).filter((trip) =>
    matches(
      query,
      dayLabel(trip.date.slice(0, 10), tag, { month: 'short' }),
      trip.reference,
      trip.driver && `${trip.driver.firstName} ${trip.driver.lastName}`,
      trip.vehicle?.plate,
      t(`trip.status.${trip.status}`),
    ),
  );
  return (
    <>
      {importing && <ImportCsv onClose={() => setImporting(false)} />}
      <PageHeader title={t('trips.title')}>
        <SearchField label={t('common.search')} value={query} onChange={setQuery} />
        {can(me, 'DISPATCHER') && (
          <Button icon="Upload" onClick={() => setImporting(true)}>
            {t('import.action')}
          </Button>
        )}
        {can(me, 'DISPATCHER') && (
          <Link
            to="/viaggi/nuovo"
            className="inline-flex h-10 items-center gap-2 rounded-full bg-sky px-4 font-semibold text-on-sky"
          >
            <Icon name="Add" size={18} />
            {t('trips.new')}
          </Link>
        )}
      </PageHeader>
      <div className="mb-4 flex flex-wrap items-start gap-3">
        <TextField
          label={t('trips.from')}
          type="date"
          value={from}
          onChange={(e) => setFrom(e.target.value)}
        />
        <TextField
          label={t('trips.to')}
          type="date"
          min={from || undefined}
          max={isIsoDate(from) ? addDays(from, MAX_SPAN_DAYS) : undefined}
          value={to}
          error={periodError}
          onChange={(e) => setTo(e.target.value)}
        />
      </div>
      {trips.isError && <Notice tone="error">{t(errorKey(trips.error))}</Notice>}
      {trips.isFetching && !trips.data && (
        <p role="status" className="text-ink-3">
          {t('common.loading')}
        </p>
      )}
      {trips.data?.truncated && <Notice tone="error">{t('trips.truncated')}</Notice>}
      {list && list.length === 0 && (
        <Panel>
          <Empty
            icon="Route"
            text={t('trips.emptyPeriod', {
              from: dayLabel(from, tag, { month: 'short' }),
              to: dayLabel(to, tag, { month: 'short' }),
            })}
          />
        </Panel>
      )}
      {list && list.length > 0 && rows.length === 0 && (
        <Panel>
          <Empty
            icon="Search"
            text={`${t('common.noMatches', { q: query.trim() })} ${t('trips.searchScope')}`}
          />
        </Panel>
      )}
      {rows.length > 0 && (
        <Panel className="overflow-x-auto">
          <table className="w-full min-w-[720px] text-left text-[14px]">
            <thead className="text-[13px] text-ink-3">
              <tr>
                {(['date', 'reference', 'driver', 'vehicle', 'stops', 'status'] as const).map(
                  (c) => (
                    <th
                      key={c}
                      scope="col"
                      className="border-b border-line px-5 py-3 font-semibold"
                    >
                      {t(`trips.col.${c}`)}
                    </th>
                  ),
                )}
              </tr>
            </thead>
            <tbody>
              {rows.map((trip) => (
                <tr key={trip.id} className="border-b border-line last:border-0 hover:bg-panel-2">
                  <td className="px-5 py-3 first-letter:uppercase">
                    <Link to={`/viaggi/${trip.id}`} className="font-semibold hover:underline">
                      {dayLabel(trip.date.slice(0, 10), tag, { month: 'short' })}
                    </Link>
                  </td>
                  <td className="px-5 py-3">
                    {trip.reference ?? '—'}
                    {trip.adr && (
                      <span
                        title={t('adr.title')}
                        className="ml-2 rounded-md bg-amber-soft px-1.5 py-0.5 text-[12px] font-bold text-amber"
                      >
                        {t('adr.badge')}
                      </span>
                    )}
                  </td>
                  <td className="px-5 py-3">
                    {trip.driver ? `${trip.driver.firstName} ${trip.driver.lastName}` : '—'}
                  </td>
                  <td className="num px-5 py-3">{trip.vehicle?.plate ?? '—'}</td>
                  <td className="num px-5 py-3">{trip._count.stops}</td>
                  <td className="px-5 py-3">
                    <Chip
                      tone={
                        trip.status === 'IN_PROGRESS'
                          ? 'live'
                          : trip.status === 'COMPLETED'
                            ? 'ok'
                            : trip.status === 'CANCELLED'
                              ? 'danger'
                              : 'muted'
                      }
                    >
                      {t(`trip.status.${trip.status}`)}
                    </Chip>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Panel>
      )}
    </>
  );
}
