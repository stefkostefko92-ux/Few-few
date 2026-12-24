import { useState, type DragEvent } from 'react';
import { Link, useSearchParams } from 'react-router';
import { absentOn, useAbsenceCalendar } from '@/api/absences';
import { useCommesse, type Commessa } from '@/api/commesse';
import { errorKey } from '@/api/errors';
import { useDrivers, useTrips } from '@/api/queries';
import { can, useSession } from '@/app/session';
import { useI18n } from '@/i18n/I18n';
import { addDays, isIsoDate, todayIso, weekStart } from '@/lib/format';
import { CommessePanel } from '@/planning/CommessePanel';
import { DayStrip } from '@/planning/DayStrip';
import { PlanDialog } from '@/planning/PlanDialog';
import { Timeline, type PlanRow } from '@/planning/Timeline';
import { COMMESSA_TYPE, TRIP_TYPE, usePlanner } from '@/planning/usePlanner';
import { Button, IconButton } from '@/ui/Button';
import { Icon } from '@/ui/Icon';
import { Notice, PageHeader } from '@/ui/Page';

/**
 * Планът на деня по часове (SPEC инв. 85): шофьорите по редове, 00–23 по колони, лента със седмицата отгоре и
 * свободните commesse вдясно. Commessa, пусната върху шофьор и час, влиза в курса му за деня или в нов курс.
 */
export function Planning() {
  const { t } = useI18n();
  const me = useSession();
  const editable = can(me, 'DISPATCHER');
  const [params, setParams] = useSearchParams();
  // `?w=` е старият адрес на седмицата — денят е нейният понеделник.
  const raw = params.get('d') ?? params.get('w') ?? '';
  const day = isIsoDate(raw) ? raw : todayIso();
  const from = weekStart(day);
  const days = Array.from({ length: 7 }, (_, i) => addDays(from, i));
  const trips = useTrips(from, days[6]!);
  const drivers = useDrivers();
  const free = useCommesse({ state: 'DA_PIANIFICARE' });
  // Отсъствията (инв. 92): само периодът на одобрените — „Assente“ при шофьора, без вида.
  const calendar = useAbsenceCalendar(from, days[6]!, editable && Boolean(me.payroll?.absences));
  const absences = calendar.data ?? [];
  const away = absentOn(absences, day);
  const [picking, setPicking] = useState<Commessa | null>(null);

  const all = trips.data?.trips ?? [];
  const pending = trips.isPending || drivers.isPending;
  const counts = new Map(days.map((d) => [d, all.filter((x) => x.date.slice(0, 10) === d).length]));
  const dayTrips = all.filter((x) => x.date.slice(0, 10) === day);
  const active: PlanRow[] = (drivers.data ?? [])
    .filter((d) => d.active)
    .map((d) => ({ driverId: d.id, name: `${d.firstName} ${d.lastName}`, absent: away.has(d.id) }));
  // A trip of a driver deactivated since then keeps a row, so the day shows every trip it counts.
  const former = new Map<string, string>();
  for (const x of dayTrips) {
    if (x.driver && !active.some((r) => r.driverId === x.driver!.id)) {
      former.set(x.driver.id, `${x.driver.firstName} ${x.driver.lastName}`);
    }
  }
  const unassigned: PlanRow = { driverId: null, name: t('plan.unassigned') };
  const rows: PlanRow[] = [
    ...active,
    ...[...former].map(([driverId, name]) => ({ driverId, name, absent: away.has(driverId) })),
    unassigned,
  ];
  const names = new Map(rows.map((r) => [r.driverId, r.name]));
  const planner = usePlanner(day, (driverId, date) =>
    absentOn(absences, date).has(driverId) ? (names.get(driverId) ?? null) : null,
  );
  const failed = trips.error ?? drivers.error ?? free.error ?? calendar.error;
  const setDay = (d: string) => setParams(d === todayIso() ? {} : { d });

  const onDropLane = (driverId: string | null, startMinute: number | null, e: DragEvent) => {
    const commessaId = e.dataTransfer.getData(COMMESSA_TYPE);
    if (commessaId) {
      const c = free.data?.find((x) => x.id === commessaId);
      if (c) planner.placeCommessa(c, driverId, startMinute);
      return;
    }
    const trip = all.find((x) => x.id === e.dataTransfer.getData(TRIP_TYPE));
    if (trip) planner.moveTrip(trip, { date: day, driverId, startMinute });
  };
  const onDropDay = (d: string, e: DragEvent) => {
    const trip = all.find((x) => x.id === e.dataTransfer.getData(TRIP_TYPE));
    if (trip) planner.moveTrip(trip, { date: d });
  };

  return (
    <>
      <PageHeader title={t('plan.title')}>
        <IconButton
          icon="ChevronLeft"
          label={t('date.weekPrev')}
          onClick={() => setDay(addDays(day, -7))}
        />
        <Button small variant="ghost" onClick={() => setParams({})}>
          {t('date.today')}
        </Button>
        <IconButton
          icon="ChevronRight"
          label={t('date.weekNext')}
          onClick={() => setDay(addDays(day, 7))}
        />
        {editable && (
          <Link
            to={`/viaggi/nuovo?d=${day}`}
            className="inline-flex h-10 items-center gap-2 rounded-full bg-sky px-4 font-semibold text-on-sky"
          >
            <Icon name="Add" size={18} />
            {t('trips.new')}
          </Link>
        )}
      </PageHeader>
      {editable && <p className="-mt-3 mb-4 text-[13px] text-ink-3">{t('plan.hint')}</p>}
      <DayStrip
        days={days}
        day={day}
        counts={counts}
        editable={editable}
        onPick={setDay}
        onDropTrip={onDropDay}
      />
      <div aria-live="polite" className="empty:hidden mb-4">
        {planner.status && (
          <Notice tone={planner.status.tone === 'ok' ? 'ok' : 'error'}>
            {planner.status.text}
          </Notice>
        )}
        {planner.status?.warn && (
          <div className="mt-2">
            <Notice tone="error">{planner.status.warn}</Notice>
          </div>
        )}
      </div>
      {failed && <Notice tone="error">{t(errorKey(failed))}</Notice>}
      {/* Над 500 курса сървърът връща най-новите: първите дни на седмицата биха изглеждали празни (инв. 85). */}
      {trips.data?.truncated && <Notice tone="error">{t('plan.truncated')}</Notice>}
      {/* The line keeps its height while loading and after: the plan below does not jump up (CLS). */}
      <p role="status" className="mb-2 min-h-6 text-ink-3">
        {pending ? t('common.loading') : ''}
      </p>
      <div
        className={`grid grid-cols-1 items-start gap-4 xl:grid-cols-[minmax(0,1fr)_20rem] ${pending ? 'min-h-96' : ''}`}
      >
        <Timeline day={day} rows={rows} trips={dayTrips} editable={editable} onDrop={onDropLane} />
        <CommessePanel
          list={free.data ?? []}
          loading={free.isPending}
          day={day}
          editable={editable}
          onPlan={setPicking}
        />
      </div>
      {picking && (
        <PlanDialog
          commessa={picking}
          day={day}
          rows={[...active, unassigned]}
          busy={planner.planning}
          onClose={() => setPicking(null)}
          onSubmit={(driverId, minute) =>
            planner.placeCommessa(picking, driverId, minute, () => setPicking(null))
          }
        />
      )}
    </>
  );
}
