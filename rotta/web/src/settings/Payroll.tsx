import { useState, type FormEvent } from 'react';
import { ABSENCE_KINDS } from '@/api/absences';
import { ApiError } from '@/api/client';
import {
  CCNLS,
  PAY_ITEMS,
  useSavePayrollConfig,
  usePayrollConfig,
  type PayrollConfig,
} from '@/api/payroll';
import { can, useSession } from '@/app/session';
import { useI18n } from '@/i18n/I18n';
import type { MessageKey } from '@/i18n/it';
import { payErrorKey } from '@/payroll/format';
import { Button } from '@/ui/Button';
import { SelectField, TextField } from '@/ui/Field';
import { Notice } from '@/ui/Page';
import { QueryState } from '@/ui/QueryState';
import { PayrollInfoForm } from './PayrollInfo';
import { configOf, draftOf, weeklyMinOf, type CodeKey } from './payrollDraft';
import { AbsencesSwitch, PayrollSwitch, TrasferteSwitch } from './PayrollSwitch';
import { TrasferteFields } from './TrasferteFields';

function ConfigForm({
  config,
  editable,
  trasferte,
}: {
  config: PayrollConfig;
  editable: boolean;
  trasferte: boolean;
}) {
  const { t } = useI18n();
  const save = useSavePayrollConfig();
  const [d, setD] = useState(() => draftOf(config));
  const [error, setError] = useState<MessageKey | null>(null);
  const [saved, setSaved] = useState(false);
  const next = configOf(d, trasferte);

  function submit(e: FormEvent) {
    e.preventDefault();
    if (!next) return;
    setError(null);
    setSaved(false);
    save.mutate(next, {
      onSuccess: () => setSaved(true),
      onError: (err) =>
        setError(
          err instanceof ApiError && err.code === 'VALIDATION'
            ? 'pay.set.err.VALIDATION'
            : payErrorKey(err),
        ),
    });
  }

  const check = (key: 'useTacho' | 'useApp' | 'decimalComma', label: MessageKey) => (
    <label className="flex items-center gap-2 text-[14px]">
      <input
        type="checkbox"
        className="h-4 w-4"
        disabled={!editable}
        checked={d[key]}
        onChange={(e) => setD({ ...d, [key]: e.target.checked })}
      />
      {t(label)}
    </label>
  );

  const codeField = (key: CodeKey, label: string) => (
    <TextField
      key={key}
      label={label}
      disabled={!editable}
      required
      maxLength={10}
      pattern="[A-Za-z0-9_][A-Za-z0-9_\-]{0,9}"
      value={d.codes[key]}
      onChange={(e) => setD({ ...d, codes: { ...d.codes, [key]: e.target.value } })}
    />
  );

  return (
    <form onSubmit={submit} className="grid grid-cols-1 gap-4 sm:grid-cols-3">
      <SelectField
        label={t('pay.set.ccnl')}
        hint={t('pay.set.ccnlHint')}
        disabled={!editable}
        className="sm:col-span-3"
        value={d.ccnl}
        onChange={(e) => {
          const v = CCNLS.find((x) => x === e.target.value);
          if (v) setD({ ...d, ccnl: v });
        }}
      >
        {CCNLS.map((c) => (
          <option key={c} value={c}>
            {t(`pay.ccnl.${c}`)}
          </option>
        ))}
      </SelectField>
      <TextField
        label={t('pay.set.weekly')}
        inputMode="decimal"
        disabled={!editable}
        required
        value={d.weeklyHours}
        error={weeklyMinOf(d.weeklyHours) === null ? t('error.validation') : null}
        onChange={(e) => setD({ ...d, weeklyHours: e.target.value })}
      />
      <TextField
        label={t('pay.set.nightFrom')}
        type="time"
        disabled={!editable}
        required
        value={d.nightFrom}
        onChange={(e) => setD({ ...d, nightFrom: e.target.value })}
      />
      <TextField
        label={t('pay.set.nightTo')}
        type="time"
        disabled={!editable}
        required
        value={d.nightTo}
        onChange={(e) => setD({ ...d, nightTo: e.target.value })}
      />
      <TextField
        label={t('pay.set.patron')}
        hint={t('pay.set.patronHint')}
        disabled={!editable}
        maxLength={5}
        pattern="(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])"
        value={d.patronDay}
        onChange={(e) => setD({ ...d, patronDay: e.target.value })}
      />
      <SelectField
        label={t('abs.set.workDays')}
        hint={t('abs.set.workDaysHint')}
        disabled={!editable}
        value={String(d.workDaysPerWeek)}
        onChange={(e) => setD({ ...d, workDaysPerWeek: e.target.value === '6' ? 6 : 5 })}
      >
        <option value="5">{t('abs.set.days5')}</option>
        <option value="6">{t('abs.set.days6')}</option>
      </SelectField>
      <SelectField
        label={t('pay.set.sep')}
        disabled={!editable}
        value={d.csvSeparator}
        onChange={(e) => setD({ ...d, csvSeparator: e.target.value === ',' ? ',' : ';' })}
      >
        <option value=";">;</option>
        <option value=",">,</option>
      </SelectField>
      <div className="flex flex-col justify-end gap-2">
        {check('decimalComma', 'pay.set.decimalComma')}
      </div>
      <div className="flex flex-wrap gap-6 sm:col-span-3">
        {check('useTacho', 'pay.set.useTacho')}
        {check('useApp', 'pay.set.useApp')}
      </div>
      <fieldset className="sm:col-span-3">
        <legend className="mb-1 text-[13px] font-semibold text-ink-2">{t('pay.set.codes')}</legend>
        <p className="mb-2 text-[13px] text-ink-3">{t('pay.set.codesHint')}</p>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-6">
          {PAY_ITEMS.map((i) => codeField(i, t(`pay.item.${i}`)))}
        </div>
        <p className="mt-4 mb-2 text-[13px] font-semibold text-ink-2">{t('abs.set.codes')}</p>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-7">
          {ABSENCE_KINDS.map((k) => codeField(k, t(`abs.kind.${k}`)))}
        </div>
      </fieldset>
      {trasferte && (
        <TrasferteFields draft={d} editable={editable} onChange={setD} codeField={codeField} />
      )}
      {error && (
        <div className="sm:col-span-3">
          <Notice tone="error">{t(error)}</Notice>
        </div>
      )}
      {saved && (
        <div className="sm:col-span-3">
          <Notice tone="ok">{t('pay.saved')}</Notice>
        </div>
      )}
      {editable && (
        <div className="sm:col-span-3">
          <Button type="submit" icon="Check" disabled={!next || save.isPending}>
            {t('pay.set.save')}
          </Button>
        </div>
      )}
    </form>
  );
}

/** Impostazioni → Paghe (SPEC инв. 91): включването (OWNER) и параметрите по CCNL (ADMIN; MANAGER чете). */
export function PayrollSettings() {
  const me = useSession();
  const q = usePayrollConfig();
  return (
    <div className="flex flex-col gap-6">
      <QueryState query={q} />
      {q.data && <PayrollSwitch answer={q.data} />}
      {q.data && <AbsencesSwitch answer={q.data} />}
      {q.data && <TrasferteSwitch answer={q.data} />}
      {q.data && (
        <ConfigForm
          config={q.data.config}
          editable={can(me, 'ADMIN')}
          trasferte={q.data.trasferte.enabled}
        />
      )}
      {q.data && <PayrollInfoForm answer={q.data} editable={can(me, 'ADMIN')} />}
    </div>
  );
}
