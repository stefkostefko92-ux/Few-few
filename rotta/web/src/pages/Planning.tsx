import { useState, type DragEvent } from 'react';
import { Link, useSearchParams } from 'react-router';
import type { TripRow } from '@/api/schemas';
import { useDrivers, useMoveTrip, useTrips } from '@/api/queries';
import { can, useSession } from '@/app/session';
import { useI18n } from '@/i18n/I18n';
import { addDays, dayLabel, isIsoDate, todayIso, weekStart } from '@/lib/format';
import { Button, IconButton } from '@/ui/Button';
import { Icon } from '@/ui/Icon';
import { Notice, PageHeader } from '@/ui/Page';

const NONE = 'none';
const STATUS_BAR: Record<TripRow['status'], string> = {
  PLANNED: 'bg-line-strong',
  IN_PROGRESS: 'bg-amber',
  COMPLETED: 'bg-sky',
  CANCELLED: 'bg-danger',
};

/** Планът на седмицата: шофьор × ден. Курсът се влачи към друг шофьор или ден; приключените не мърдат. */
export function Planning() {
  const { t, tag } = useI18n();
  const me = useSession();
  const editable = can(me, 'DISPATCHER');
  const [params, setParams] = useSearchParams();
  const raw = params.get('w') ?? '';
  const from = weekStart(isIsoDate(raw) ? raw : todayIso());
  const days = Array.from({ length: 7 }, (_, i) => addDays(from, i));
  const to = days[6]!;
  const trips = useTrips(from, to);
  const drivers = useDrivers();
  const move = useMoveTrip();
  const [over, setOver] = useState<string | null>(null);

  const rows = [
    ...(drivers.data ?? [])
      .filter((d) => d.active)
      .map((d) => ({ id: d.id, name: `${d.firstName} ${d.lastName}` })),
    { id: NONE, name: t('plan.unassigned') },
  ];
  const cell = (driverId: string, day: string) =>
    (trips.data ?? []).filter(
      (x) => (x.driverId ?? NONE) === driverId && x.date.slice(0, 10) === day,
    );

  const onDrop = (e: DragEvent, driverId: string, day: string) => {
    e.preventDefault();
    setOver(null);
    const id = e.dataTransfer.getData('text/rotta-trip');
    const trip = trips.data?.find((x) => x.id === id);
    // Курс в ход, приключен или отменен не сменя деня и шофьора (инв. 55; сървърът също отказва).
    if (!trip || trip.status !== 'PLANNED') return;
    const newDriver = driverId === NONE ? null : driverId;
    if (trip.driverId === newDriver && trip.date.slice(0, 10) === day) return;
    move.mutate({ id, date: day, driverId: newDriver });
  };

  return (
    <>
      <PageHeader title={t('plan.title')}>
        <IconButton
          icon="ChevronLeft"
          label={t('date.weekPrev')}
          onClick={() => setParams({ w: addDays(from, -7) })}
        />
        <Button small variant="ghost" onClick={() => setParams({})}>
          {t('date.thisWeek')}
        </Button>
        <IconButton
          icon="ChevronRight"
          label={t('date.weekNext')}
          onClick={() => setParams({ w: addDays(from, 7) })}
        />
      </PageHeader>
      {editable && <p className="-mt-3 mb-4 text-[13px] text-ink-3">{t('plan.hint')}</p>}
      {move.isError && <Notice tone="error">{t('error.generic')}</Notice>}
      <div className="overflow-x-auto rounded-3xl border border-line bg-panel shadow-panel">
        <table className="w-full min-w-[980px] table-fixed border-collapse text-[13px]">
          <thead>
            <tr>
              <th
                scope="col"
                className="w-44 border-b border-line px-4 py-3 text-left font-semibold text-ink-3"
              />
              {days.map((d) => (
                <th
                  key={d}
                  scope="col"
                  className={`border-b border-line px-2 py-3 text-left font-semibold first-letter:uppercase ${
                    d === todayIso() ? 'text-amber' : 'text-ink-2'
                  }`}
                >
                  {dayLabel(d, tag, { month: 'short' })}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id} className="align-top">
                <th scope="row" className="border-b border-line px-4 py-3 text-left font-semibold">
                  {r.name}
                </th>
                {days.map((d) => {
                  const key = `${r.id}:${d}`;
                  return (
                    <td
                      key={d}
                      onDragOver={(e) => {
                        if (!editable) return;
                        e.preventDefault();
                        setOver(key);
                      }}
                      onDragLeave={() => setOver((o) => (o === key ? null : o))}
                      onDrop={(e) => onDrop(e, r.id, d)}
                      className={`h-24 border-b border-l border-line p-1.5 ${over === key ? 'bg-road' : ''}`}
                    >
                      <div className="flex flex-col gap-1.5">
                        {cell(r.id, d).map((trip) => (
                          <Link
                            key={trip.id}
                            to={`/viaggi/${trip.id}`}
                            draggable={editable && trip.status === 'PLANNED'}
                            onDragStart={(e) => e.dataTransfer.setData('text/rotta-trip', trip.id)}
                            className="group flex overflow-hidden rounded-xl border border-line bg-panel-2 hover:border-ink-3"
                          >
                            <span className={`w-1 shrink-0 ${STATUS_BAR[trip.status]}`} />
                            <span className="min-w-0 px-2 py-1.5">
                              <span className="num block truncate font-semibold">
                                {trip.vehicle?.plate ?? trip.reference ?? '—'}
                              </span>
                              <span className="block truncate text-ink-3">
                                {t('plan.stops', { n: trip._count.stops })}
                              </span>
                            </span>
                          </Link>
                        ))}
                        {editable && (
                          <Link
                            to={`/viaggi/nuovo?d=${d}${r.id === NONE ? '' : `&driver=${r.id}`}`}
                            aria-label={`${t('trips.new')} — ${r.name}, ${d}`}
                            className="grid h-7 place-items-center rounded-xl text-ink-3 opacity-0 hover:bg-road focus:opacity-100 [td:hover_&]:opacity-100"
                          >
                            <Icon name="Add" size={18} />
                          </Link>
                        )}
                      </div>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
