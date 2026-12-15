import { useState } from 'react';
import { useSetPalletsReturned } from '@/api/pallets';
import type { Stop } from '@/api/schemas';
import { useI18n } from '@/i18n/I18n';
import { palletError, palletTypeText } from '@/pallets/labels';
import { Button } from '@/ui/Button';
import { Chip } from '@/ui/Page';

/**
 * Палетите на спирката в детайла на курса (SPEC инв. 100): видът, броят и условието, а при приключена спирка с
 * размяна — колко са върнати на място. Празното поле значи „още не е въведено“.
 */
export function StopPallets({
  stop,
  tripId,
  editable,
}: {
  stop: Stop;
  tripId: string;
  editable: boolean;
}) {
  const { t } = useI18n();
  const save = useSetPalletsReturned(tripId);
  const saved = stop.palletsReturned ?? null;
  const [value, setValue] = useState(saved === null ? '' : String(saved));
  // Новата стойност от сървъра заменя черновата (без ефект: setState по време на рендера).
  const [seen, setSeen] = useState(saved);
  if (seen !== saved) {
    setSeen(saved);
    setValue(saved === null ? '' : String(saved));
  }
  if (!stop.palletType || stop.palletCount == null) return null;
  const total = stop.palletCount;
  const terms = stop.palletTerms ?? 'EXCHANGE';
  const exchange = terms === 'EXCHANGE';
  const open = stop.status === 'PENDING';
  const parsed = /^\d{1,5}$/.test(value.trim()) ? Number(value.trim()) : null;
  const valid = value.trim() === '' || (parsed !== null && parsed <= total);
  const changed = (value.trim() === '' ? null : parsed) !== saved;
  return (
    <div className="mt-2 flex flex-wrap items-center gap-2 text-[13px]">
      <span className="num rounded-full bg-road px-2.5 py-0.5 font-semibold">
        {t('pal.line', {
          n: total,
          type: palletTypeText(t, stop.palletType, stop.palletTypeName ?? null),
        })}
      </span>
      <Chip tone="muted">{t(`pal.terms.${terms}`)}</Chip>
      {exchange && !open && !editable && (
        <span className="num text-ink-2">
          {saved === null ? t('pal.returnedNone') : t('pal.returnedOf', { n: saved, total })}
        </span>
      )}
      {exchange && !open && editable && (
        <form
          className="flex items-center gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (!valid || !changed) return;
            save.mutate({ stopId: stop.id, palletsReturned: value.trim() === '' ? null : parsed });
          }}
        >
          <label className="flex items-center gap-2 text-ink-2">
            {t('pal.returned')}
            <input
              inputMode="numeric"
              className={`num h-8 w-20 rounded-full border bg-panel px-3 ${valid ? 'border-line-strong' : 'border-danger'}`}
              value={value}
              aria-invalid={!valid || undefined}
              onChange={(e) => setValue(e.target.value)}
            />
            <span className="num">/ {total}</span>
          </label>
          <Button small type="submit" disabled={!valid || !changed || save.isPending}>
            {t('pal.save')}
          </Button>
        </form>
      )}
      {save.isError && (
        <span role="alert" className="w-full text-danger">
          {palletError(t, save.error)}
        </span>
      )}
    </div>
  );
}
