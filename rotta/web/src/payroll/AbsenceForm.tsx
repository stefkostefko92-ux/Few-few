import { useState, type FormEvent } from 'react';
import { ABSENCE_KINDS, NOTICE_KINDS, useCreateAbsence, type AbsenceKind } from '@/api/absences';
import type { GridRow } from '@/api/payroll';
import { useI18n } from '@/i18n/I18n';
import type { MessageKey } from '@/i18n/it';
import { Button } from '@/ui/Button';
import { SelectField, TextField } from '@/ui/Field';
import { Notice } from '@/ui/Page';
import { payErrorKey } from './format';

/** Часовете за част от деня: „1,5“, „1.5“ или „1:30“ → минути 15–600, като на сървъра. */
export function partMinutes(v: string): number | null {
  const s = v.trim();
  const clock = /^(\d{1,2}):([0-5]\d)$/.exec(s);
  const dec = /^(\d{1,2})(?:[.,](\d{1,2}))?$/.exec(s);
  let min: number | null = null;
  if (clock) min = Number(clock[1]) * 60 + Number(clock[2]);
  else if (dec) min = Math.round(Number(`${dec[1]}.${dec[2] ?? '0'}`) * 60);
  return min !== null && min >= 15 && min <= 600 ? min : null;
}

const PROTOCOL = /^[A-Za-z0-9-]{4,30}$/;
const isNotice = (k: AbsenceKind): boolean => NOTICE_KINDS.includes(k);

/**
 * Отсъствие, въведено от офиса (SPEC инв. 92): само за служители, направо одобрено. Протоколът (PUC) — само при
 * болничен и злополука и само номерът; часове — само за един ден и не при болничен.
 */
export function AbsenceForm({ month, drivers }: { month: string; drivers: GridRow[] }) {
  const { t } = useI18n();
  const create = useCreateAbsence();
  const employees = drivers.filter((d) => d.employment === 'EMPLOYEE');
  const first = `${month}-01`;
  const [f, setF] = useState<{
    driverId: string;
    kind: AbsenceKind;
    fromDate: string;
    toDate: string;
    hours: string;
    protocol: string;
  }>({ driverId: '', kind: 'FERIE', fromDate: first, toDate: first, hours: '', protocol: '' });
  const [error, setError] = useState<MessageKey | null>(null);
  const [saved, setSaved] = useState(false);

  const oneDay = f.fromDate !== '' && f.fromDate === f.toDate;
  const notice = isNotice(f.kind);
  const partAllowed = oneDay && !notice;
  const minutes = partAllowed && f.hours.trim() ? partMinutes(f.hours) : null;
  const hoursBad = partAllowed && f.hours.trim() !== '' && minutes === null;
  const protocol = notice ? f.protocol.trim() : '';
  const protocolBad = protocol !== '' && !PROTOCOL.test(protocol);
  const rangeBad = f.fromDate !== '' && f.toDate !== '' && f.toDate < f.fromDate;
  const ready =
    f.driverId !== '' &&
    f.fromDate !== '' &&
    f.toDate !== '' &&
    !rangeBad &&
    !hoursBad &&
    !protocolBad;

  function submit(e: FormEvent) {
    e.preventDefault();
    if (!ready) return;
    setError(null);
    setSaved(false);
    create.mutate(
      {
        driverId: f.driverId,
        kind: f.kind,
        fromDate: f.fromDate,
        toDate: f.toDate,
        ...(minutes !== null ? { minutes } : {}),
        ...(protocol ? { protocol } : {}),
      },
      {
        onSuccess: () => {
          setSaved(true);
          setF({ ...f, hours: '', protocol: '' });
        },
        onError: (err) => setError(payErrorKey(err)),
      },
    );
  }

  return (
    <form
      onSubmit={submit}
      aria-labelledby="abs-new"
      className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3"
    >
      <h3 id="abs-new" className="font-bold sm:col-span-2 lg:col-span-3">
        {t('abs.new')}
      </h3>
      <SelectField
        label={t('abs.form.driver')}
        required
        value={f.driverId}
        onChange={(e) => setF({ ...f, driverId: e.target.value })}
      >
        <option value="">—</option>
        {employees.map((d) => (
          <option key={d.id} value={d.id}>
            {d.lastName} {d.firstName}
            {d.payrollCode ? ` (${d.payrollCode})` : ''}
          </option>
        ))}
      </SelectField>
      <SelectField
        label={t('abs.form.kind')}
        value={f.kind}
        onChange={(e) => {
          const k = ABSENCE_KINDS.find((x) => x === e.target.value);
          if (k) setF({ ...f, kind: k });
        }}
      >
        {ABSENCE_KINDS.map((k) => (
          <option key={k} value={k}>
            {t(`abs.kind.${k}`)}
          </option>
        ))}
      </SelectField>
      <div className="grid grid-cols-2 gap-3">
        <TextField
          label={t('abs.form.from')}
          type="date"
          required
          value={f.fromDate}
          onChange={(e) =>
            setF({
              ...f,
              fromDate: e.target.value,
              toDate: f.toDate < e.target.value ? e.target.value : f.toDate,
            })
          }
        />
        <TextField
          label={t('abs.form.to')}
          type="date"
          required
          min={f.fromDate || undefined}
          value={f.toDate}
          error={rangeBad ? t('abs.err.INVALID_RANGE') : null}
          onChange={(e) => setF({ ...f, toDate: e.target.value })}
        />
      </div>
      {partAllowed && (
        <TextField
          label={t('abs.form.hours')}
          hint={t('abs.form.hoursHint')}
          inputMode="decimal"
          maxLength={5}
          value={f.hours}
          error={hoursBad ? t('abs.err.MINUTES_NOT_ALLOWED') : null}
          onChange={(e) => setF({ ...f, hours: e.target.value })}
        />
      )}
      {notice && (
        <TextField
          label={t('abs.form.protocol')}
          hint={t('abs.form.protocolHint')}
          maxLength={30}
          autoComplete="off"
          value={f.protocol}
          error={protocolBad ? t('abs.err.INVALID_PROTOCOL') : null}
          onChange={(e) => setF({ ...f, protocol: e.target.value })}
        />
      )}
      {error && (
        <div className="sm:col-span-2 lg:col-span-3">
          <Notice tone="error">{t(error)}</Notice>
        </div>
      )}
      {saved && (
        <div className="sm:col-span-2 lg:col-span-3">
          <Notice tone="ok">{t('abs.saved')}</Notice>
        </div>
      )}
      <div className="sm:col-span-2 lg:col-span-3">
        <Button type="submit" icon="Add" disabled={!ready || create.isPending}>
          {t('abs.form.save')}
        </Button>
      </div>
    </form>
  );
}
