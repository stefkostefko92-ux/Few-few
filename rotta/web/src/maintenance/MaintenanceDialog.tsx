import { useState, type FormEvent } from 'react';
import { ApiError } from '@/api/client';
import { errorKey } from '@/api/errors';
import {
  MAINTENANCE_KINDS,
  useCreateMaintenance,
  useMaintenance,
  useUpdateMaintenance,
  type MaintenanceKind,
  type MaintenanceRecord,
  type MaintenanceSubject,
} from '@/api/maintenance';
import { useFleet } from '@/api/queries';
import { useI18n } from '@/i18n/I18n';
import type { MessageKey } from '@/i18n/it';
import {
  centsToInput,
  dayLabel,
  orNull,
  parseEuroToCents,
  todayIso,
  wholeWithin,
} from '@/lib/format';
import { Button } from '@/ui/Button';
import { Dialog } from '@/ui/Dialog';
import { Segmented, SelectField, TextArea, TextField } from '@/ui/Field';
import { Notice } from '@/ui/Page';
import { QueryState } from '@/ui/QueryState';
import { MaintenancePhotos } from './MaintenancePhotos';

/** Сигналът на шофьора, от който тръгва записът (инв. 94): камионът на курса, денят и отговорите „не“. */
export interface FromReport {
  reportId: string;
  vehicleId: string | null;
  date: string;
  text: string;
}

const MAX_KM = 9_999_999;
const DOMAIN_ERRORS = ['FUTURE_DATE', 'KM_VEHICLE_ONLY', 'REPORT_KIND', 'REPORT_LINKED'];
const saveError = (e: unknown): MessageKey =>
  e instanceof ApiError && DOMAIN_ERRORS.includes(e.code)
    ? (`mnt.err.${e.code}` as MessageKey)
    : errorKey(e);

/**
 * Нов запис или промяна (SPEC инв. 94). Субектът се избира само при създаване; километрите са само за камион.
 * След първото запазване диалогът остава отворен за снимките.
 */
export function MaintenanceDialog({
  record,
  prefill,
  onClose,
}: {
  record: MaintenanceRecord | null;
  prefill?: FromReport;
  onClose: () => void;
}) {
  const { t, tag } = useI18n();
  const list = useMaintenance();
  const vehicles = useFleet('vehicles');
  const trailers = useFleet('trailers');
  const create = useCreateMaintenance();
  const update = useUpdateMaintenance();
  const [created, setCreated] = useState<MaintenanceRecord | null>(null);
  const id = record?.id ?? created?.id;
  const current = list.data?.items.find((i) => i.id === id) ?? created ?? record;

  const [type, setType] = useState<MaintenanceSubject>(record?.subject.type ?? 'VEHICLE');
  const [subjectId, setSubjectId] = useState(record?.subject.id ?? prefill?.vehicleId ?? '');
  const [kind, setKind] = useState<MaintenanceKind>(
    record?.kind ?? (prefill ? 'RIPARAZIONE' : 'TAGLIANDO'),
  );
  const [performedOn, setPerformedOn] = useState(
    record?.performedOn ?? prefill?.date ?? todayIso(),
  );
  const [description, setDescription] = useState(record?.description ?? prefill?.text ?? '');
  const [workshop, setWorkshop] = useState(record?.workshop ?? '');
  const [cost, setCost] = useState(centsToInput(record?.costCents ?? null));
  const [km, setKm] = useState(record?.odometerKm != null ? String(record.odometerKm) : '');
  const [tried, setTried] = useState(false);
  const [error, setError] = useState<MessageKey | null>(null);

  if (!current && (vehicles.isPending || trailers.isPending)) return null;

  const isVehicle = type === 'VEHICLE';
  const costCents = cost.trim() ? parseEuroToCents(cost) : null;
  const costBad = cost.trim() !== '' && costCents === null;
  const kmBad = isVehicle && km.trim() !== '' && !wholeWithin(km.trim(), 0, MAX_KM);
  const descriptionBad = !description.trim();
  const today = todayIso();
  const dateBad = !performedOn || performedOn > today;
  const fleet = (isVehicle ? vehicles.data : trailers.data) ?? [];
  const options = fleet.filter((v) => v.active || v.id === subjectId);

  const pickType = (v: MaintenanceSubject) => {
    setType(v);
    setSubjectId('');
    setKm('');
  };

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setTried(true);
    if (costBad || kmBad || descriptionBad || dateBad || (!current && !subjectId)) return;
    const fields = {
      kind,
      performedOn,
      description: description.trim(),
      workshop: orNull(workshop),
      costCents,
      ...(isVehicle ? { odometerKm: km.trim() ? Number(km.trim()) : null } : {}),
    };
    try {
      if (current) {
        await update.mutateAsync({ id: current.id, ...fields });
        onClose();
      } else {
        const r = await create.mutateAsync({
          ...fields,
          ...(isVehicle ? { vehicleId: subjectId } : { trailerId: subjectId }),
          ...(prefill ? { reportId: prefill.reportId } : {}),
        });
        setCreated(r.item);
      }
    } catch (err) {
      setError(saveError(err));
    }
  }

  return (
    <Dialog
      open
      title={t(current ? 'mnt.edit' : 'mnt.new')}
      onClose={onClose}
      closeLabel={t('common.close')}
    >
      {!current && <QueryState query={isVehicle ? vehicles : trailers} className="mb-4" />}
      <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
        {created && <Notice tone="ok">{t('mnt.saved')}</Notice>}
        {prefill && !current && (
          <Notice>{t('mnt.fromReport', { day: dayLabel(prefill.date, tag) })}</Notice>
        )}
        {current ? (
          <p className="font-semibold">
            {t(`mnt.subject.${current.subject.type}`)} · {current.subject.plate}
          </p>
        ) : (
          <>
            <Segmented<MaintenanceSubject>
              label={t('mnt.subject')}
              value={type}
              onChange={pickType}
              options={(['VEHICLE', 'TRAILER'] as const).map((v) => ({
                value: v,
                label: t(`mnt.subject.${v}`),
              }))}
            />
            <SelectField
              label={t(`mnt.pick.${type}`)}
              required
              value={subjectId}
              error={tried && !subjectId ? t('mnt.err.subject') : null}
              onChange={(e) => setSubjectId(e.target.value)}
            >
              <option value="" disabled>
                —
              </option>
              {options.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.plate}
                </option>
              ))}
            </SelectField>
          </>
        )}
        <SelectField
          label={t('mnt.kind')}
          value={kind}
          onChange={(e) => setKind(e.target.value as MaintenanceKind)}
        >
          {MAINTENANCE_KINDS.map((k) => (
            <option key={k} value={k}>
              {t(`mnt.kind.${k}`)}
            </option>
          ))}
        </SelectField>
        <TextField
          label={t('mnt.date')}
          type="date"
          required
          className="num"
          max={today}
          value={performedOn}
          error={tried && dateBad ? t('mnt.err.FUTURE_DATE') : null}
          onChange={(e) => setPerformedOn(e.target.value)}
        />
        <TextArea
          label={t('mnt.description')}
          hint={t('mnt.descriptionHint')}
          required
          maxLength={500}
          value={description}
          error={tried && descriptionBad ? t('mnt.err.description') : null}
          onChange={(e) => setDescription(e.target.value)}
        />
        <TextField
          label={t('mnt.workshop')}
          maxLength={120}
          value={workshop}
          onChange={(e) => setWorkshop(e.target.value)}
        />
        <TextField
          label={t('mnt.cost')}
          inputMode="decimal"
          className="num"
          value={cost}
          error={costBad ? t('mnt.err.cost') : null}
          onChange={(e) => setCost(e.target.value)}
        />
        {isVehicle && (
          <TextField
            label={t('mnt.km')}
            hint={t('mnt.kmHint')}
            inputMode="numeric"
            className="num"
            value={km}
            error={kmBad ? t('mnt.err.km') : null}
            onChange={(e) => setKm(e.target.value.replace(/\D/g, '').slice(0, 7))}
          />
        )}
        {error && <Notice tone="error">{t(error)}</Notice>}
        <Button
          type="submit"
          variant="primary"
          icon="Check"
          disabled={create.isPending || update.isPending}
        >
          {t('mnt.save')}
        </Button>
      </form>
      {current && (
        <div className="mt-4">
          <MaintenancePhotos record={current} />
        </div>
      )}
    </Dialog>
  );
}
