import { useState, type FormEvent } from 'react';
import { ApiError } from '@/api/client';
import {
  useAssignVehicle,
  useDeleteAssignment,
  useEndAssignment,
  useVehicleAssignments,
} from '@/api/assignments';
import { useDrivers } from '@/api/queries';
import { can, useSession } from '@/app/session';
import { useI18n } from '@/i18n/I18n';
import type { MessageKey } from '@/i18n/it';
import { todayIso } from '@/lib/format';
import { Button } from '@/ui/Button';
import { Dialog } from '@/ui/Dialog';
import { SelectField, TextField } from '@/ui/Field';
import { Chip, Notice } from '@/ui/Page';

/** Шофьорите на един камион и историята им (SPEC инв. 77). */
const ERR: Record<string, MessageKey> = {
  ASSIGNMENT_OVERLAP: 'assign.err.ASSIGNMENT_OVERLAP',
  ASSIGNMENT_STARTED: 'assign.err.ASSIGNMENT_STARTED',
};

export function Assignments({
  vehicle,
  onClose,
}: {
  vehicle: { id: string; plate: string };
  onClose: () => void;
}) {
  const { t, tag } = useI18n();
  const me = useSession();
  const editable = can(me, 'DISPATCHER');
  const list = useVehicleAssignments(vehicle.id);
  const drivers = useDrivers();
  const assign = useAssignVehicle(vehicle.id);
  const end = useEndAssignment();
  const remove = useDeleteAssignment();
  const today = todayIso();
  const [driverId, setDriverId] = useState('');
  const [from, setFrom] = useState(today);
  const [to, setTo] = useState('');
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  // Кое разпределение се приключва в момента и с кой последен ден (по подразбиране днес).
  const [ending, setEnding] = useState<{ id: string; day: string } | null>(null);
  const fmt = (d: string) =>
    new Date(`${d}T00:00:00Z`).toLocaleDateString(tag, { timeZone: 'UTC' });

  async function run(action: () => Promise<unknown>) {
    setError(null);
    try {
      await action();
    } catch (e) {
      setError(t((e instanceof ApiError ? ERR[e.code] : undefined) ?? 'error.validation'));
    }
  }
  function submit(e: FormEvent) {
    e.preventDefault();
    if (!driverId) return;
    void run(async () => {
      await assign.mutateAsync({
        driverId,
        fromDate: from,
        toDate: to || null,
        note: note.trim() || null,
      });
      setDriverId('');
      setNote('');
      setTo('');
    });
  }

  return (
    <Dialog
      open
      title={t('assign.title', { plate: vehicle.plate })}
      onClose={onClose}
      closeLabel={t('common.close')}
      wide
    >
      <div className="flex flex-col gap-5">
        <p className="text-[14px] text-ink-2">{t('assign.lead')}</p>
        {editable && (
          <form
            onSubmit={submit}
            className="grid grid-cols-1 items-end gap-3 sm:grid-cols-[1fr_150px_150px_auto]"
          >
            <SelectField
              label={t('assign.driver')}
              value={driverId}
              required
              onChange={(e) => setDriverId(e.target.value)}
            >
              <option value="">—</option>
              {(drivers.data ?? [])
                .filter((d) => d.active)
                .map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.firstName} {d.lastName}
                  </option>
                ))}
            </SelectField>
            <TextField
              label={t('assign.from')}
              type="date"
              className="num"
              required
              value={from}
              onChange={(e) => setFrom(e.target.value)}
            />
            <TextField
              label={t('assign.to')}
              type="date"
              className="num"
              min={from}
              value={to}
              onChange={(e) => setTo(e.target.value)}
            />
            <Button
              type="submit"
              variant="primary"
              icon="Add"
              disabled={!driverId || assign.isPending}
            >
              {t('assign.add')}
            </Button>
            <TextField
              label={t('assign.note')}
              className="sm:col-span-4"
              maxLength={200}
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
          </form>
        )}
        {error && <Notice tone="error">{error}</Notice>}
        <section>
          <h3 className="mb-2 font-bold">{t('assign.history')}</h3>
          {list.data && list.data.length === 0 && <p className="text-ink-3">{t('assign.none')}</p>}
          <ul className="divide-y divide-line rounded-xl border border-line">
            {(list.data ?? []).map((a) => {
              const open = !a.toDate || a.toDate >= today;
              const started = a.fromDate <= today;
              // Започнатото преди днес се приключва с последен ден; днешното и бъдещото се трият (SPEC инв. 77).
              const endable = open && a.fromDate < today;
              const deletable = a.fromDate >= today;
              return (
                <li key={a.id} className="flex flex-wrap items-center gap-3 px-3 py-2">
                  <span className="min-w-40 flex-1 font-semibold">
                    {a.driver.firstName} {a.driver.lastName}
                    {a.note && (
                      <span className="block text-[12px] font-normal text-ink-3">{a.note}</span>
                    )}
                  </span>
                  <span className="num text-[14px] text-ink-2">
                    {fmt(a.fromDate)} – {a.toDate ? fmt(a.toDate) : '…'}
                  </span>
                  {open && started && <Chip tone="ok">{t('assign.open')}</Chip>}
                  {editable && endable && ending?.id !== a.id && (
                    <Button
                      small
                      variant="ghost"
                      icon="Check"
                      onClick={() => setEnding({ id: a.id, day: today })}
                    >
                      {t('assign.end')}
                    </Button>
                  )}
                  {editable && deletable && (
                    <Button
                      small
                      variant="ghost"
                      icon="Delete"
                      disabled={remove.isPending}
                      onClick={() => void run(() => remove.mutateAsync(a.id))}
                    >
                      {t('assign.remove')}
                    </Button>
                  )}
                  {editable && endable && ending?.id === a.id && (
                    <form
                      className="flex w-full flex-wrap items-end gap-2"
                      onSubmit={(e) => {
                        e.preventDefault();
                        const day = ending.day;
                        if (day < a.fromDate || (a.toDate && day > a.toDate)) return;
                        void run(async () => {
                          await end.mutateAsync({ id: a.id, toDate: day });
                          setEnding(null);
                        });
                      }}
                    >
                      <TextField
                        label={t('assign.lastDay')}
                        hint={t('assign.lastDayHint')}
                        type="date"
                        className="num"
                        required
                        min={a.fromDate}
                        max={a.toDate ?? undefined}
                        value={ending.day}
                        onChange={(e) => setEnding({ id: a.id, day: e.target.value })}
                      />
                      <Button
                        type="submit"
                        small
                        variant="primary"
                        disabled={end.isPending || !ending.day}
                      >
                        {t('assign.endConfirm')}
                      </Button>
                      <Button small variant="ghost" onClick={() => setEnding(null)}>
                        {t('common.cancel')}
                      </Button>
                    </form>
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      </div>
    </Dialog>
  );
}
