import { useState } from 'react';
import { Link } from 'react-router';
import { useTrips } from '@/api/queries';
import { can, useSession } from '@/app/session';
import { useI18n } from '@/i18n/I18n';
import { addDays, dayLabel, todayIso } from '@/lib/format';
import { matches } from '@/lib/search';
import { Icon } from '@/ui/Icon';
import { Chip, Empty, Notice, PageHeader, Panel } from '@/ui/Page';
import { Button } from '@/ui/Button';
import { SearchField } from '@/ui/SearchField';
import { ImportCsv } from '@/trips/ImportCsv';

/** Курсовете от седмица назад до седмица напред (сървърът дава до 31 дни — SPEC инв. 48). */
export function Trips() {
  const { t, tag } = useI18n();
  const me = useSession();
  const today = todayIso();
  const trips = useTrips(addDays(today, -7), addDays(today, 14));
  const [importing, setImporting] = useState(false);
  const [query, setQuery] = useState('');
  const rows = (trips.data ?? []).filter((trip) =>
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
      {trips.isError && <Notice tone="error">{t('error.generic')}</Notice>}
      {trips.data && trips.data.length === 0 && (
        <Panel>
          <Empty icon="Route" text={t('trips.empty')} />
        </Panel>
      )}
      {trips.data && trips.data.length > 0 && rows.length === 0 && (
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
                  <td className="px-5 py-3">{trip.reference ?? '—'}</td>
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
