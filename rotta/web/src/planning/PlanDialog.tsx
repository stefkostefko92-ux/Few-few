import { useState, type FormEvent } from 'react';
import type { Commessa } from '@/api/commesse';
import { useI18n } from '@/i18n/I18n';
import { clockOf, dayLabel } from '@/lib/format';
import { Button } from '@/ui/Button';
import { Dialog } from '@/ui/Dialog';
import { SelectField } from '@/ui/Field';
import type { PlanRow } from './Timeline';

const HOURS = Array.from({ length: 24 }, (_, h) => h * 60);

/** Commessa в плана без влачене (WCAG 2.5.7): шофьор и час за избрания ден — правилото е същото (инв. 85). */
export function PlanDialog({
  commessa,
  day,
  rows,
  busy,
  onSubmit,
  onClose,
}: {
  commessa: Commessa;
  day: string;
  rows: readonly PlanRow[];
  busy: boolean;
  onSubmit: (driverId: string | null, startMinute: number) => void;
  onClose: () => void;
}) {
  const { t, tag } = useI18n();
  const [driverId, setDriverId] = useState('');
  const [minute, setMinute] = useState(8 * 60);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    onSubmit(driverId || null, minute);
  };
  return (
    <Dialog
      open
      title={t('plan.scheduleCode', { code: commessa.code })}
      closeLabel={t('common.close')}
      onClose={onClose}
    >
      <form onSubmit={submit} noValidate>
        <p className="mb-4 font-semibold first-letter:uppercase">
          {t('plan.dialog.day', { day: dayLabel(day, tag) })}
        </p>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <SelectField
            label={t('plan.driver')}
            value={driverId}
            onChange={(e) => setDriverId(e.target.value)}
          >
            {rows.map((r) => (
              <option key={r.driverId ?? ''} value={r.driverId ?? ''}>
                {r.absent ? `${r.name} — ${t('plan.absent')}` : r.name}
              </option>
            ))}
          </SelectField>
          <SelectField
            label={t('plan.dialog.hour')}
            value={String(minute)}
            onChange={(e) => setMinute(Number(e.target.value))}
          >
            {HOURS.map((m) => (
              <option key={m} value={m}>
                {clockOf(m)}
              </option>
            ))}
          </SelectField>
        </div>
        <p className="mt-3 text-[13px] text-ink-3">{t('plan.dialog.rule')}</p>
        <div className="mt-5 flex flex-wrap justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" variant="primary" icon="Schedule" disabled={busy}>
            {t('plan.schedule')}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
