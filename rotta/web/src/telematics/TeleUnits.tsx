import { useState } from 'react';
import { useFleet } from '@/api/queries';
import type { Vehicle } from '@/api/schemas';
import { useLinkUnit, useReadUnits, type Unit } from '@/api/telematics';
import { useI18n } from '@/i18n/I18n';
import type { MessageKey } from '@/i18n/it';
import { Button } from '@/ui/Button';
import { SelectField } from '@/ui/Field';
import { Notice } from '@/ui/Page';
import { teleErrorKey } from './shared';

/**
 * Камион ↔ уред (SPEC инв. 109): уредите се четат само при поискване (доставчикът има лимит), без позиции и без
 * да се пазят; връзката записва ADMIN+. Неактивните камиони не се показват.
 */
const unitLabel = (u: Unit) =>
  [u.name, u.plate && u.plate !== u.name ? u.plate : null, u.number && `#${u.number}`]
    .filter(Boolean)
    .join(' · ');

function TruckRow({ v, units }: { v: Vehicle; units: Unit[] | null }) {
  const { t } = useI18n();
  const link = useLinkUnit();
  const [state, setState] = useState<{ ok: boolean; error: MessageKey | null }>({
    ok: false,
    error: null,
  });
  const current = v.telematicsUnit ?? null;

  if (!units) {
    return (
      <li className="flex flex-wrap items-center justify-between gap-2 py-2">
        <span className="num font-semibold">{v.plate}</span>
        <span className="text-ink-2">
          {current ? t('tele.units.linked', { unit: current }) : t('tele.units.none')}
        </span>
      </li>
    );
  }
  // Свързаният уред остава в списъка, дори доставчикът вече да не го връща.
  const options =
    current && !units.some((u) => u.unit === current)
      ? [{ unit: current, name: current, number: null, plate: null }, ...units]
      : units;
  return (
    <li className="py-2">
      <SelectField
        label={t('tele.units.for', { plate: v.plate })}
        className="max-w-md"
        value={current ?? ''}
        disabled={link.isPending}
        onChange={(e) => {
          setState({ ok: false, error: null });
          link.mutate(
            { vehicleId: v.id, unit: e.target.value || null },
            {
              onSuccess: () => setState({ ok: true, error: null }),
              onError: (err) => setState({ ok: false, error: teleErrorKey(err) }),
            },
          );
        }}
      >
        <option value="">{t('tele.units.none')}</option>
        {options.map((u) => (
          <option key={u.unit} value={u.unit}>
            {unitLabel(u)}
          </option>
        ))}
      </SelectField>
      {state.error && (
        <div className="mt-2">
          <Notice tone="error">{t(state.error)}</Notice>
        </div>
      )}
      {state.ok && (
        <div className="mt-2">
          <Notice tone="ok">{t('tele.units.saved')}</Notice>
        </div>
      )}
    </li>
  );
}

export function TeleUnits() {
  const { t } = useI18n();
  const fleet = useFleet('vehicles');
  const read = useReadUnits();
  const trucks = (fleet.data ?? []).filter((v) => v.active);
  const units = read.data?.units ?? null;
  return (
    <div className="flex flex-col gap-3">
      <h3 className="font-bold">{t('tele.units.title')}</h3>
      <p className="max-w-3xl text-[13px] text-ink-2">{t('tele.units.hint')}</p>
      <div>
        <Button
          small
          variant="ghost"
          icon="Sync"
          disabled={read.isPending}
          onClick={() => read.mutate()}
        >
          {t('tele.units.read')}
        </Button>
      </div>
      {read.error && <Notice tone="error">{t(teleErrorKey(read.error))}</Notice>}
      {units && units.length === 0 && <Notice>{t('tele.units.empty')}</Notice>}
      {fleet.data && trucks.length === 0 ? (
        <p className="text-ink-2">{t('tele.units.noTrucks')}</p>
      ) : (
        <ul className="divide-y divide-line">
          {trucks.map((v) => (
            <TruckRow key={v.id} v={v} units={units} />
          ))}
        </ul>
      )}
    </div>
  );
}
