import { useState } from 'react';
import {
  isAbsenceKind,
  useCancelAbsence,
  useDecideAbsence,
  useMonthAbsences,
  type Absence,
} from '@/api/absences';
import type { GridRow } from '@/api/payroll';
import { can, useSession } from '@/app/session';
import { useI18n } from '@/i18n/I18n';
import type { MessageKey } from '@/i18n/it';
import { dayLabel } from '@/lib/format';
import { Button } from '@/ui/Button';
import { Confirm } from '@/ui/Confirm';
import { Chip, Notice } from '@/ui/Page';
import { QueryState } from '@/ui/QueryState';
import { AbsenceForm } from './AbsenceForm';
import { hm, payErrorKey } from './format';

const STATUS_TONE = {
  REQUESTED: 'live',
  APPROVED: 'ok',
  REJECTED: 'danger',
  CANCELLED: 'muted',
} as const;

type Pending = { absence: Absence; action: 'reject' | 'cancel' };

/**
 * Отсъствията през месеца (SPEC инв. 92). Видът и протоколът ги виждат само OWNER, ADMIN и консултантът; MANAGER
 * вижда само одобрените, като „Assente“. Решава и въвежда ADMIN; отказът и отмяната искат потвърждение.
 */
export function Absences({ month, drivers }: { month: string; drivers: GridRow[] }) {
  const { t, tag } = useI18n();
  const me = useSession();
  const q = useMonthAbsences(month);
  const decide = useDecideAbsence();
  const cancel = useCancelAbsence();
  const admin = can(me, 'ADMIN');
  const kinds = admin || (me.role === 'PAYROLL' && !me.support);
  const [pending, setPending] = useState<Pending | null>(null);
  const [error, setError] = useState<MessageKey | null>(null);
  const names = new Map(drivers.map((d) => [d.id, `${d.lastName} ${d.firstName}`]));

  const day = (iso: string) => dayLabel(iso, tag, { weekday: 'short', month: 'short' });
  const period = (a: Absence) =>
    a.fromDate === a.toDate ? day(a.fromDate) : `${day(a.fromDate)} – ${day(a.toDate)}`;
  const nameOf = (a: Absence) => names.get(a.driverId) ?? '—';
  const fail = (err: unknown) => setError(payErrorKey(err));
  const close = () => {
    setPending(null);
    setError(null);
  };

  const rows = q.data ?? [];
  return (
    <section aria-labelledby="abs-title" className="flex flex-col gap-4">
      <h2 id="abs-title" className="text-lg font-bold">
        {t('abs.title')}
      </h2>
      {!kinds && <p className="text-[13px] text-ink-3">{t('abs.managerNote')}</p>}
      <QueryState query={q} />
      {q.data && rows.length === 0 && <p className="text-ink-3">{t('abs.none')}</p>}
      {error && !pending && <Notice tone="error">{t(error)}</Notice>}
      {rows.length > 0 && (
        <div className="overflow-x-auto">
          <table className="num w-full text-left text-[13.5px]">
            <thead className="text-[12px] text-ink-3">
              <tr>
                <th scope="col" className="py-1.5 pr-3 font-semibold">
                  {t('abs.col.driver')}
                </th>
                <th scope="col" className="py-1.5 pr-3 font-semibold">
                  {t('abs.col.period')}
                </th>
                <th scope="col" className="py-1.5 pr-3 font-semibold">
                  {t('abs.col.time')}
                </th>
                <th scope="col" className="py-1.5 pr-3 font-semibold">
                  {kinds ? t('abs.col.kind') : t('abs.col.status')}
                </th>
                {kinds && (
                  <>
                    <th scope="col" className="py-1.5 pr-3 font-semibold">
                      {t('abs.col.protocol')}
                    </th>
                    <th scope="col" className="py-1.5 pr-3 font-semibold">
                      {t('abs.col.status')}
                    </th>
                    <th scope="col" className="py-1.5 pr-3 font-semibold">
                      {t('abs.col.origin')}
                    </th>
                  </>
                )}
                {admin && (
                  <th scope="col" className="py-1.5 font-semibold">
                    {t('abs.col.actions')}
                  </th>
                )}
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {rows.map((a) => {
                const status = a.status ?? 'APPROVED';
                const vars = { name: nameOf(a), period: period(a) };
                return (
                  <tr key={a.id}>
                    <th scope="row" className="py-2 pr-3 font-semibold whitespace-nowrap">
                      {nameOf(a)}
                    </th>
                    <td className="py-2 pr-3 whitespace-nowrap">{period(a)}</td>
                    <td className="py-2 pr-3">
                      {a.minutes === null ? t('abs.fullDay') : hm(a.minutes)}
                    </td>
                    <td className="py-2 pr-3">
                      {kinds ? (
                        isAbsenceKind(a.kind) ? (
                          t(`abs.kind.${a.kind}`)
                        ) : (
                          (a.kind ?? '—')
                        )
                      ) : (
                        <Chip tone="muted">{t('abs.absent')}</Chip>
                      )}
                    </td>
                    {kinds && (
                      <>
                        <td className="py-2 pr-3">{a.protocol ?? '—'}</td>
                        <td className="py-2 pr-3">
                          <Chip tone={STATUS_TONE[status]}>{t(`abs.status.${status}`)}</Chip>
                        </td>
                        <td className="py-2 pr-3 text-ink-2">
                          {a.origin ? t(`abs.origin.${a.origin}`) : '—'}
                        </td>
                      </>
                    )}
                    {admin && (
                      <td className="py-2">
                        <div className="flex flex-wrap gap-1.5">
                          {status === 'REQUESTED' && (
                            <>
                              <Button
                                small
                                icon="Check"
                                aria-label={t('abs.approveFor', vars)}
                                disabled={decide.isPending}
                                onClick={() => {
                                  setError(null);
                                  decide.mutate({ id: a.id, approve: true }, { onError: fail });
                                }}
                              >
                                {t('abs.approve')}
                              </Button>
                              <Button
                                small
                                variant="ghost"
                                icon="Block"
                                aria-label={t('abs.rejectFor', vars)}
                                onClick={() => setPending({ absence: a, action: 'reject' })}
                              >
                                {t('abs.reject')}
                              </Button>
                            </>
                          )}
                          {(status === 'REQUESTED' || status === 'APPROVED') && (
                            <Button
                              small
                              variant="ghost"
                              icon="Cancel"
                              aria-label={t('abs.cancelFor', vars)}
                              onClick={() => setPending({ absence: a, action: 'cancel' })}
                            >
                              {t('abs.cancel')}
                            </Button>
                          )}
                        </div>
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {admin && <AbsenceForm month={month} drivers={drivers} />}
      <Confirm
        open={pending !== null}
        title={
          pending
            ? t(pending.action === 'reject' ? 'abs.rejectFor' : 'abs.cancelFor', {
                name: nameOf(pending.absence),
                period: period(pending.absence),
              })
            : ''
        }
        text={pending?.action === 'reject' ? t('abs.rejectText') : t('abs.cancelText')}
        action={pending?.action === 'reject' ? t('abs.reject') : t('abs.cancel')}
        cancel={t('abs.keep')}
        close={t('abs.keep')}
        busy={decide.isPending || cancel.isPending}
        error={pending && error ? t(error) : null}
        onClose={close}
        onConfirm={() => {
          if (!pending) return;
          setError(null);
          const opts = { onSuccess: close, onError: fail };
          if (pending.action === 'reject')
            decide.mutate({ id: pending.absence.id, approve: false }, opts);
          else cancel.mutate(pending.absence.id, opts);
        }}
      />
    </section>
  );
}
