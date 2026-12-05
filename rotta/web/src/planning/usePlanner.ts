import { useState } from 'react';
import { useActiveAssignments } from '@/api/assignments';
import { usePlanCommesse } from '@/api/planning';
import { useMoveTrip } from '@/api/trip-save';
import type { TripRow } from '@/api/schemas';
import { commessaError } from '@/commesse/form';
import { useI18n } from '@/i18n/I18n';

/** Видът на влачените данни: курс от плана или commessa от панела. */
export const TRIP_TYPE = 'text/rotta-trip';
export const COMMESSA_TYPE = 'text/rotta-commessa';

export interface PlanStatus {
  tone: 'ok' | 'error';
  text: string;
  /** Шофьорът отсъства в деня (инв. 92): само предупреждение, курсът е записан. */
  warn?: string;
}

type Move = { date?: string; driverId?: string | null; startMinute?: number | null };

/**
 * Действията в плана на деня (SPEC инв. 85): commessa върху шофьор и час, курс към друг час, шофьор или ден.
 * При друг шофьор курсът взима неговия камион по разпределението (инв. 77), ако има такъв.
 */
export function usePlanner(
  day: string,
  /** Името на шофьора, ако отсъства в деня; иначе null. */
  absentName: (driverId: string, date: string) => string | null = () => null,
) {
  const { t } = useI18n();
  const plan = usePlanCommesse();
  const move = useMoveTrip();
  const assigned = useActiveAssignments(day);
  const [status, setStatus] = useState<PlanStatus | null>(null);
  const nameOf = (d: { firstName: string; lastName: string } | null) =>
    d ? `${d.firstName} ${d.lastName}` : t('plan.unassigned');

  function placeCommessa(
    c: { id: string; code: string },
    driverId: string | null,
    startMinute: number | null,
    done?: () => void,
  ): void {
    setStatus(null);
    plan.mutate(
      { commessaIds: [c.id], date: day, driverId, startMinute },
      {
        onSuccess: (r) => {
          const key = r.created ? 'plan.created' : 'plan.added';
          const name = nameOf(r.trip.driver);
          const warn = r.warnings.includes('DRIVER_ABSENT')
            ? t('plan.absentWarn', { name })
            : undefined;
          setStatus({ tone: 'ok', text: t(key, { code: c.code, name }), warn });
          done?.();
        },
        onError: (e) => {
          setStatus({ tone: 'error', text: commessaError(e, t) });
          done?.();
        },
      },
    );
  }

  function moveTrip(trip: TripRow, to: Move): void {
    // Курс в ход, приключен или отменен не мърда (инв. 55; сървърът също отказва деня и шофьора).
    if (trip.status !== 'PLANNED') return;
    const patch: Move & { vehicleId?: string } = { ...to };
    const sameDay = to.date === undefined || to.date === trip.date.slice(0, 10);
    const sameDriver = to.driverId === undefined || to.driverId === trip.driverId;
    const sameStart = to.startMinute === undefined || to.startMinute === (trip.startMinute ?? null);
    if (sameDay && sameDriver && sameStart) return;
    if (!sameDriver && to.driverId) {
      const own = (assigned.data ?? []).find((a) => a.driverId === to.driverId);
      if (own && own.vehicleId !== trip.vehicleId) patch.vehicleId = own.vehicleId;
    }
    setStatus(null);
    move.mutate(
      { id: trip.id, ...patch },
      {
        onSuccess: () => {
          const driverId = to.driverId === undefined ? trip.driverId : to.driverId;
          const away = driverId ? absentName(driverId, to.date ?? trip.date.slice(0, 10)) : null;
          const warn = away ? t('plan.absentWarn', { name: away }) : undefined;
          setStatus({ tone: 'ok', text: t('plan.moved'), warn });
        },
        onError: (e) => setStatus({ tone: 'error', text: commessaError(e, t) }),
      },
    );
  }

  return { placeCommessa, moveTrip, status, planning: plan.isPending };
}
