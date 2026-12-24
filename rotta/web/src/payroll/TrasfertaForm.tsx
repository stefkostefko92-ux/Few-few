import { useState, type FormEvent } from 'react';
import { useAddTrasfertaCorrection, type NewTrasfertaCorrection } from '@/api/trasferte';
import { useI18n } from '@/i18n/I18n';
import type { MessageKey } from '@/i18n/it';
import { Button } from '@/ui/Button';
import { SelectField, TextField } from '@/ui/Field';
import { Notice } from '@/ui/Page';
import { daysOf, payErrorKey, shortDay } from './format';
import { dayMinOf } from './trasfertaFormat';

const FLAGS = ['excluded', 'mealProvided', 'lodgingProvided', 'mealAtBase'] as const;
type Flag = (typeof FLAGS)[number];
const FLAG_LABEL: Record<Flag, MessageKey> = {
  excluded: 'trf.form.excluded',
  mealProvided: 'trf.flag.meal',
  lodgingProvided: 'trf.flag.lodging',
  mealAtBase: 'trf.flag.mealAtBase',
};

interface Form {
  date: string;
  away: string;
  abroad: string;
  overnight: '' | 'yes' | 'no';
  flags: Record<Flag, boolean>;
  reason: string;
}

const empty = (date: string): Form => ({
  date,
  away: '',
  abroad: '',
  overnight: '',
  flags: { excluded: false, mealProvided: false, lodgingProvided: false, mealAtBase: false },
  reason: '',
});

/**
 * Поправката на деня (SPEC инв. 93): нов запис с причина, който важи изцяло за деня — празно поле оставя
 * изчисленото. Записът не се променя; грешната поправка се анулира с причина.
 */
export function TrasfertaForm({ driverId, month }: { driverId: string; month: string }) {
  const { t, tag } = useI18n();
  const add = useAddTrasfertaCorrection();
  const days = daysOf(month);
  const [f, setF] = useState<Form>(() => empty(days[0] ?? `${month}-01`));
  const [error, setError] = useState<MessageKey | null>(null);
  const away = dayMinOf(f.away);
  const abroad = dayMinOf(f.abroad);
  const awayBad = Number.isNaN(away);
  const abroadBad =
    Number.isNaN(abroad) || (abroad !== null && away !== null && !awayBad && abroad > away);
  const ready = !awayBad && !abroadBad && f.reason.trim().length >= 3;

  function submit(e: FormEvent) {
    e.preventDefault();
    if (!ready) return;
    setError(null);
    const body: NewTrasfertaCorrection = {
      driverId,
      date: f.date,
      ...(away === null ? {} : { awayMin: away }),
      ...(abroad === null ? {} : { abroadMin: abroad }),
      ...(f.overnight ? { overnight: f.overnight === 'yes' } : {}),
      ...f.flags,
      reason: f.reason.trim(),
    };
    add.mutate(body, {
      onSuccess: () => setF(empty(f.date)),
      onError: (err) => setError(payErrorKey(err)),
    });
  }

  return (
    <form onSubmit={submit} className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-4">
      <SelectField
        label={t('pay.adj.date')}
        value={f.date}
        onChange={(e) => setF({ ...f, date: e.target.value })}
      >
        {days.map((d) => (
          <option key={d} value={d}>
            {shortDay(d, tag)}
          </option>
        ))}
      </SelectField>
      <TextField
        label={t('trf.form.away')}
        hint={t('trf.form.hoursHint')}
        inputMode="numeric"
        value={f.away}
        error={awayBad ? t('error.validation') : null}
        onChange={(e) => setF({ ...f, away: e.target.value })}
      />
      <TextField
        label={t('trf.form.abroad')}
        hint={t('trf.form.hoursHint')}
        inputMode="numeric"
        value={f.abroad}
        error={abroadBad ? t('trf.form.abroadBad') : null}
        onChange={(e) => setF({ ...f, abroad: e.target.value })}
      />
      <SelectField
        label={t('trf.form.overnight')}
        value={f.overnight}
        onChange={(e) => {
          const v = e.target.value;
          setF({ ...f, overnight: v === 'yes' || v === 'no' ? v : '' });
        }}
      >
        <option value="">{t('trf.form.computed')}</option>
        <option value="yes">{t('trf.form.yes')}</option>
        <option value="no">{t('trf.form.no')}</option>
      </SelectField>
      <div className="flex flex-wrap gap-x-6 gap-y-2 sm:col-span-4">
        {FLAGS.map((k) => (
          <label key={k} className="flex items-center gap-2 text-[14px]">
            <input
              type="checkbox"
              className="h-4 w-4"
              checked={f.flags[k]}
              onChange={(e) => setF({ ...f, flags: { ...f.flags, [k]: e.target.checked } })}
            />
            {t(FLAG_LABEL[k])}
          </label>
        ))}
      </div>
      <div className="sm:col-span-4">
        <TextField
          label={t('pay.reason')}
          hint={t('pay.reasonHint')}
          required
          minLength={3}
          maxLength={300}
          value={f.reason}
          onChange={(e) => setF({ ...f, reason: e.target.value })}
        />
      </div>
      {error && (
        <div className="sm:col-span-4">
          <Notice tone="error">{t(error)}</Notice>
        </div>
      )}
      <div className="sm:col-span-4">
        <Button type="submit" icon="Add" disabled={!ready || add.isPending}>
          {t('trf.form.add')}
        </Button>
      </div>
    </form>
  );
}
