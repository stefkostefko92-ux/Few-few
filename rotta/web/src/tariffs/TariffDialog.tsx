import { useState, type FormEvent } from 'react';
import { ApiError } from '@/api/client';
import { errorKey } from '@/api/errors';
import { useCustomers } from '@/api/queries';
import { useSaveTariff, type Tariff } from '@/api/tariffs';
import { STOP_NEEDS } from '@/editor/needs';
import { useI18n } from '@/i18n/I18n';
import type { MessageKey } from '@/i18n/it';
import { todayIso } from '@/lib/format';
import { Button } from '@/ui/Button';
import { Dialog } from '@/ui/Dialog';
import { SelectField, TextField } from '@/ui/Field';
import { Notice } from '@/ui/Page';
import {
  checkTariff,
  draftOfTariff,
  emptyRule,
  emptyTariff,
  hasErrors,
  toTariffInput,
  type TariffDraft,
  type TariffErrors,
} from './form';
import { RuleCard } from './RuleCard';

const SERVER_ERRORS: Record<string, MessageKey> = {
  DATES: 'tar.err.DATES',
  TARIFF_OVERLAP: 'tar.err.TARIFF_OVERLAP',
  PROVINCE_ITALY_ONLY: 'tar.err.PROVINCE_ITALY_ONLY',
};

/** Нова ценова листа или промяна (SPEC инв. 98). Записът сменя правилата и надбавките изцяло. */
export function TariffDialog({ tariff, onClose }: { tariff?: Tariff; onClose: () => void }) {
  const { t } = useI18n();
  const save = useSaveTariff();
  const customers = useCustomers();
  const [d, setD] = useState<TariffDraft>(() =>
    tariff ? draftOfTariff(tariff) : emptyTariff(todayIso()),
  );
  const [errors, setErrors] = useState<TariffErrors>({ rules: {}, surcharges: {} });
  const [failure, setFailure] = useState<string | null>(null);
  const set = <K extends keyof TariffDraft>(k: K, v: TariffDraft[K]) =>
    setD((x) => ({ ...x, [k]: v }));
  const move = (i: number, dir: -1 | 1) =>
    setD((x) => {
      const rules = [...x.rules];
      const j = i + dir;
      if (j < 0 || j >= rules.length) return x;
      [rules[i], rules[j]] = [rules[j]!, rules[i]!];
      return { ...x, rules };
    });

  async function submit(e: FormEvent) {
    e.preventDefault();
    setFailure(null);
    const check = checkTariff(d);
    setErrors(check);
    if (hasErrors(check)) {
      const bad = d.rules.findIndex((r) => check.rules[r.key]);
      setFailure(bad >= 0 ? t('tar.err.rule', { n: bad + 1 }) : t('error.validation'));
      return;
    }
    try {
      await save.mutateAsync({ ...(tariff ? { id: tariff.id } : {}), ...toTariffInput(d) });
      onClose();
    } catch (err) {
      const known = err instanceof ApiError ? SERVER_ERRORS[err.code] : undefined;
      setFailure(t(known ?? errorKey(err)));
    }
  }

  return (
    <Dialog
      open
      wide
      title={tariff ? t('tar.edit') : t('tar.new')}
      onClose={onClose}
      closeLabel={t('common.close')}
    >
      <form onSubmit={submit} noValidate className="flex flex-col gap-4">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <TextField
            label={t('tar.name')}
            required
            maxLength={100}
            value={d.name}
            error={errors.name ? t('error.validation') : null}
            onChange={(e) => set('name', e.target.value)}
          />
          <SelectField
            label={t('tar.customer')}
            value={d.customerId}
            onChange={(e) => set('customerId', e.target.value)}
          >
            <option value="">{t('tar.general')}</option>
            {(customers.data ?? []).map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </SelectField>
          <TextField
            label={t('tar.validFrom')}
            type="date"
            className="num"
            required
            value={d.validFrom}
            error={errors.validFrom ? t('error.validation') : null}
            onChange={(e) => set('validFrom', e.target.value)}
          />
          <TextField
            label={t('tar.validTo')}
            type="date"
            className="num"
            min={d.validFrom || undefined}
            hint={t('tar.validToHint')}
            value={d.validTo}
            error={errors.dates ? t('tar.err.DATES') : null}
            onChange={(e) => set('validTo', e.target.value)}
          />
          <TextField
            label={t('tar.min')}
            className="num"
            inputMode="decimal"
            maxLength={12}
            hint={t('tar.minHint')}
            value={d.min}
            error={errors.min ? t('error.validation') : null}
            onChange={(e) => set('min', e.target.value)}
          />
        </div>
        <div>
          <h3 className="text-lg font-bold">{t('tar.rules')}</h3>
          <p className="mb-3 text-[14px] text-ink-3">{t('tar.rulesHint')}</p>
          <div className="flex flex-col gap-3">
            {d.rules.map((r, i) => (
              <RuleCard
                key={r.key}
                index={i}
                count={d.rules.length}
                rule={r}
                errors={errors.rules[r.key] ?? {}}
                onChange={(next) =>
                  set(
                    'rules',
                    d.rules.map((x) => (x.key === r.key ? next : x)),
                  )
                }
                onMove={(dir) => move(i, dir)}
                onRemove={() =>
                  set(
                    'rules',
                    d.rules.filter((x) => x.key !== r.key),
                  )
                }
              />
            ))}
          </div>
          <Button
            className="mt-3"
            icon="Add"
            disabled={d.rules.length >= 100}
            onClick={() => set('rules', [...d.rules, emptyRule()])}
          >
            {t('tar.addRule')}
          </Button>
        </div>
        <div>
          <h3 className="text-lg font-bold">{t('tar.surcharges')}</h3>
          <p className="mb-3 text-[14px] text-ink-3">{t('tar.surchargesHint')}</p>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            {STOP_NEEDS.map((need) => (
              <TextField
                key={need}
                label={`${t(`needs.${need}`)} (€)`}
                className="num"
                inputMode="decimal"
                maxLength={12}
                value={d.surcharges[need]}
                error={errors.surcharges[need] ? t('error.validation') : null}
                onChange={(e) => set('surcharges', { ...d.surcharges, [need]: e.target.value })}
              />
            ))}
          </div>
        </div>
        {failure && <Notice tone="error">{failure}</Notice>}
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
