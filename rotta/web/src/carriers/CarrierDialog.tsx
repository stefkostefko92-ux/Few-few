import { useState, type FormEvent } from 'react';
import { ApiError } from '@/api/client';
import { useSaveCarrier, type Carrier } from '@/api/carriers';
import { errorKey } from '@/api/errors';
import { useI18n } from '@/i18n/I18n';
import type { MessageKey } from '@/i18n/it';
import { orNull, todayIso } from '@/lib/format';
import { Button } from '@/ui/Button';
import { Dialog } from '@/ui/Dialog';
import { TextField } from '@/ui/Field';
import { Notice } from '@/ui/Page';

/** Нов подизпълнител или промяна (SPEC инв. 95). Празните полета отиват като null. */
export function CarrierDialog({ carrier, onClose }: { carrier?: Carrier; onClose: () => void }) {
  const { t } = useI18n();
  const save = useSaveCarrier();
  const [name, setName] = useState(carrier?.name ?? '');
  const [vat, setVat] = useState(carrier?.vatNumber ?? '');
  const [albo, setAlbo] = useState(carrier?.alboNumber ?? '');
  const [checkedOn, setCheckedOn] = useState(carrier?.regularityCheckedOn ?? '');
  const [active, setActive] = useState(carrier?.active ?? true);
  const [error, setError] = useState<MessageKey | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    if (!name.trim()) {
      setError('error.validation');
      return;
    }
    try {
      await save.mutateAsync({
        ...(carrier ? { id: carrier.id } : {}),
        name: name.trim(),
        vatNumber: orNull(vat),
        alboNumber: orNull(albo),
        regularityCheckedOn: checkedOn || null,
        active,
      });
      onClose();
    } catch (err) {
      setError(
        err instanceof ApiError && err.code === 'FUTURE_DATE'
          ? 'car.err.FUTURE_DATE'
          : errorKey(err),
      );
    }
  }

  return (
    <Dialog
      open
      title={carrier ? t('car.edit') : t('car.new')}
      onClose={onClose}
      closeLabel={t('common.close')}
    >
      <form onSubmit={submit} noValidate className="flex flex-col gap-4">
        <TextField
          label={t('car.name')}
          required
          maxLength={200}
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <TextField
            label={t('car.vat')}
            className="num"
            maxLength={30}
            value={vat}
            onChange={(e) => setVat(e.target.value)}
          />
          <TextField
            label={t('car.albo')}
            className="num"
            maxLength={30}
            value={albo}
            onChange={(e) => setAlbo(e.target.value)}
          />
        </div>
        <TextField
          label={t('car.regularityOn')}
          type="date"
          className="num"
          max={todayIso()}
          hint={t('car.regularityHint')}
          value={checkedOn}
          onChange={(e) => setCheckedOn(e.target.value)}
        />
        {carrier && (
          <label className="flex items-center gap-3">
            <input
              type="checkbox"
              className="h-5 w-5 accent-[var(--sky-ink)]"
              checked={active}
              onChange={(e) => setActive(e.target.checked)}
            />
            <span className="font-semibold">{t('car.active')}</span>
          </label>
        )}
        {error && <Notice tone="error">{t(error)}</Notice>}
        <div className="flex justify-end gap-2">
          <Button onClick={onClose}>{t('common.cancel')}</Button>
          <Button type="submit" variant="primary" disabled={save.isPending}>
            {t('common.save')}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
