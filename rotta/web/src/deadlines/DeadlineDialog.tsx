import { useState, type FormEvent } from 'react';
import { ApiError } from '@/api/client';
import { errorKey } from '@/api/errors';
import {
  REPEAT_DEFAULT,
  SUBJECT_KINDS,
  useCreateDeadline,
  type DeadlineKind,
  type Subject,
} from '@/api/deadlines';
import { useDrivers, useFleet } from '@/api/queries';
import { useI18n } from '@/i18n/I18n';
import type { MessageKey } from '@/i18n/it';
import { todayIso, wholeWithin } from '@/lib/format';
import { Button } from '@/ui/Button';
import { Dialog } from '@/ui/Dialog';
import { Segmented, SelectField, TextField } from '@/ui/Field';
import { Notice } from '@/ui/Page';

/**
 * Нов срок (SPEC инв. 68): субект → вид (само за него) → дата; свалянето от тахографа се повтаря само. За камион и
 * километри (инв. 94): важи кое дойде първо.
 */
export function DeadlineDialog({ onClose }: { onClose: () => void }) {
  const { t } = useI18n();
  const create = useCreateDeadline();
  const vehicles = useFleet('vehicles');
  const trailers = useFleet('trailers');
  const drivers = useDrivers();
  const [type, setType] = useState<Subject>('VEHICLE');
  const [subject, setSubject] = useState('');
  const [kind, setKind] = useState<DeadlineKind>('REVISIONE');
  const [dueOn, setDueOn] = useState(todayIso());
  const [label, setLabel] = useState('');
  const [repeat, setRepeat] = useState('');
  const [dueKm, setDueKm] = useState('');
  const [repeatKm, setRepeatKm] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [tried, setTried] = useState(false);

  const options =
    type === 'DRIVER'
      ? (drivers.data ?? [])
          .filter((d) => d.active)
          .map((d) => ({ id: d.id, label: `${d.firstName} ${d.lastName}` }))
      : ((type === 'VEHICLE' ? vehicles.data : trailers.data) ?? [])
          .filter((v) => v.active)
          .map((v) => ({ id: v.id, label: v.plate }));

  const pickType = (v: Subject) => {
    setType(v);
    setSubject('');
    setDueKm('');
    setRepeatKm('');
    const k = SUBJECT_KINDS[v][0];
    setKind(k);
    setRepeat(REPEAT_DEFAULT[k] ? String(REPEAT_DEFAULT[k]) : '');
  };
  const pickKind = (k: DeadlineKind) => {
    setKind(k);
    setRepeat(REPEAT_DEFAULT[k] ? String(REPEAT_DEFAULT[k]) : '');
  };

  const repeatDays = repeat ? Number(repeat) : null;
  const repeatBad = repeatDays !== null && (repeatDays < 1 || repeatDays > 3650);
  const dueKmBad = dueKm !== '' && !wholeWithin(dueKm, 1, 9_999_999);
  const repeatKmBad = repeatKm !== '' && !wholeWithin(repeatKm, 1, 1_000_000);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setTried(true);
    if (!dueOn || repeatBad || dueKmBad || repeatKmBad) return;
    const key = type === 'VEHICLE' ? 'vehicleId' : type === 'TRAILER' ? 'trailerId' : 'driverId';
    try {
      await create.mutateAsync({
        kind,
        [key]: subject,
        dueOn,
        label: label.trim() || null,
        repeatDays,
        ...(type === 'VEHICLE'
          ? {
              dueKm: dueKm ? Number(dueKm) : null,
              repeatKm: repeatKm ? Number(repeatKm) : null,
            }
          : {}),
      });
      onClose();
    } catch (err) {
      setError(
        t(
          err instanceof ApiError && err.code === 'KIND_SUBJECT'
            ? 'dl.err.KIND_SUBJECT'
            : errorKey(err),
        ),
      );
    }
  }

  return (
    <Dialog open title={t('dl.new')} onClose={onClose} closeLabel={t('common.close')}>
      <form onSubmit={submit} className="flex flex-col gap-4">
        <Segmented<Subject>
          label={t('dl.subjectType')}
          value={type}
          onChange={pickType}
          options={(['VEHICLE', 'TRAILER', 'DRIVER'] as const).map((v) => ({
            value: v,
            label: t(`dl.filter.${v}`),
          }))}
        />
        <SelectField
          label={t('dl.subject')}
          required
          value={subject}
          onChange={(e) => setSubject(e.target.value)}
        >
          <option value="" disabled>
            —
          </option>
          {options.map((o) => (
            <option key={o.id} value={o.id}>
              {o.label}
            </option>
          ))}
        </SelectField>
        <SelectField
          label={t('dl.kind')}
          value={kind}
          onChange={(e) => pickKind(e.target.value as DeadlineKind)}
        >
          {SUBJECT_KINDS[type].map((k) => (
            <option key={k} value={k}>
              {t(`dl.kind.${k}` as MessageKey)}
            </option>
          ))}
        </SelectField>
        <TextField
          label={t('dl.date')}
          type="date"
          required
          className="num"
          value={dueOn}
          error={tried && !dueOn ? t('dl.err.date') : null}
          onChange={(e) => setDueOn(e.target.value)}
        />
        <TextField
          label={t('dl.label')}
          hint={t('dl.labelHint')}
          maxLength={120}
          value={label}
          onChange={(e) => setLabel(e.target.value)}
        />
        <TextField
          label={t('dl.repeat')}
          hint={t('dl.repeatHint')}
          inputMode="numeric"
          className="num"
          error={repeatBad ? t('dl.err.repeat') : null}
          value={repeat}
          onChange={(e) => setRepeat(e.target.value.replace(/\D/g, '').slice(0, 4))}
        />
        {type === 'VEHICLE' && (
          <>
            <TextField
              label={t('dl.dueKm')}
              hint={t('dl.dueKmHint')}
              inputMode="numeric"
              className="num"
              error={dueKmBad ? t('dl.err.km') : null}
              value={dueKm}
              onChange={(e) => setDueKm(e.target.value.replace(/\D/g, '').slice(0, 7))}
            />
            <TextField
              label={t('dl.repeatKm')}
              hint={t('dl.repeatKmHint')}
              inputMode="numeric"
              className="num"
              error={repeatKmBad ? t('dl.err.repeatKm') : null}
              value={repeatKm}
              onChange={(e) => setRepeatKm(e.target.value.replace(/\D/g, '').slice(0, 7))}
            />
          </>
        )}
        {error && <Notice tone="error">{error}</Notice>}
        <Button type="submit" variant="primary" icon="Add" disabled={create.isPending || !subject}>
          {t('dl.new')}
        </Button>
      </form>
    </Dialog>
  );
}
