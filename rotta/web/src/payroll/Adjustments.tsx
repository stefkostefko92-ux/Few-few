import { useState, type FormEvent } from 'react';
import { useAddAdjustment, useVoidAdjustment, type Adjustment } from '@/api/payroll';
import { useI18n } from '@/i18n/I18n';
import type { MessageKey } from '@/i18n/it';
import { Button } from '@/ui/Button';
import { SelectField, TextField } from '@/ui/Field';
import { Notice } from '@/ui/Page';
import { daysOf, hm, payErrorKey, shortDay } from './format';
import { ReasonDialog } from './ReasonDialog';

const CATEGORIES = ['WORK', 'AVAILABLE'] as const;
type Category = (typeof CATEGORIES)[number];

/** Цели минути от −1440 до 1440, без нула — като на сървъра. */
function minutesOf(v: string): number | null {
  const m = /^\s*([+\-−]?)\s*(\d{1,4})\s*$/.exec(v);
  if (!m) return null;
  const n = Number(m[2]) * (m[1] === '-' || m[1] === '−' ? -1 : 1);
  return n !== 0 && Math.abs(n) <= 1440 ? n : null;
}

/** Поправките на офиса по ден (SPEC инв. 91): с причина, без триене — анулират се с причина. */
export function Adjustments({
  driverId,
  month,
  items,
  editable,
}: {
  driverId: string;
  month: string;
  items: Adjustment[];
  editable: boolean;
}) {
  const { t, tag } = useI18n();
  const add = useAddAdjustment();
  const voidOne = useVoidAdjustment();
  const days = daysOf(month);
  const [f, setF] = useState<{ date: string; category: Category; minutes: string; reason: string }>(
    { date: days[0] ?? `${month}-01`, category: 'WORK', minutes: '', reason: '' },
  );
  const [error, setError] = useState<MessageKey | null>(null);
  const [voiding, setVoiding] = useState<Adjustment | null>(null);
  const [voidError, setVoidError] = useState<MessageKey | null>(null);
  const minutes = minutesOf(f.minutes);
  const ready = minutes !== null && f.reason.trim().length >= 3;

  function submit(e: FormEvent) {
    e.preventDefault();
    if (minutes === null || !ready) return;
    setError(null);
    add.mutate(
      { driverId, date: f.date, category: f.category, minutes, reason: f.reason.trim() },
      {
        onSuccess: () => setF({ ...f, minutes: '', reason: '' }),
        onError: (err) => setError(payErrorKey(err)),
      },
    );
  }

  return (
    <section aria-labelledby="pay-adjustments">
      <h3 id="pay-adjustments" className="mb-2 font-bold">
        {t('pay.adjustments')}
      </h3>
      {items.length === 0 && <p className="text-[13px] text-ink-3">—</p>}
      <ul className="num divide-y divide-line text-[13.5px]">
        {items.map((a) => (
          <li key={a.id} className="flex flex-wrap items-center gap-3 py-1.5">
            <span className={`min-w-[190px] font-semibold ${a.voided ? 'line-through' : ''}`}>
              {shortDay(a.date, tag)} · {t(`pay.adj.${a.category}`)} · {a.minutes > 0 ? '+' : ''}
              {hm(a.minutes)}
            </span>
            <span className="flex-1 text-ink-3">{a.reason}</span>
            {editable && !a.voided && (
              <Button small variant="ghost" icon="Block" onClick={() => setVoiding(a)}>
                {t('pay.adj.void')}
              </Button>
            )}
          </li>
        ))}
      </ul>
      {editable && (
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
          <SelectField
            label={t('pay.adj.category')}
            value={f.category}
            onChange={(e) => {
              const c = CATEGORIES.find((x) => x === e.target.value);
              if (c) setF({ ...f, category: c });
            }}
          >
            {CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {t(`pay.adj.${c}`)}
              </option>
            ))}
          </SelectField>
          <TextField
            label={t('pay.adj.minutes')}
            inputMode="numeric"
            required
            value={f.minutes}
            error={f.minutes && minutes === null ? t('error.validation') : null}
            onChange={(e) => setF({ ...f, minutes: e.target.value })}
          />
          <TextField
            label={t('pay.reason')}
            hint={t('pay.reasonHint')}
            required
            minLength={3}
            maxLength={300}
            value={f.reason}
            onChange={(e) => setF({ ...f, reason: e.target.value })}
          />
          {error && (
            <div className="sm:col-span-4">
              <Notice tone="error">{t(error)}</Notice>
            </div>
          )}
          <div className="sm:col-span-4">
            <Button type="submit" icon="Add" disabled={!ready || add.isPending}>
              {t('pay.adj.add')}
            </Button>
          </div>
        </form>
      )}
      <ReasonDialog
        open={voiding !== null}
        title={t('pay.adj.void')}
        action={t('pay.adj.void')}
        busy={voidOne.isPending}
        error={voidError ? t(voidError) : null}
        onClose={() => {
          setVoiding(null);
          setVoidError(null);
        }}
        onConfirm={(reason) =>
          voiding &&
          voidOne.mutate(
            { id: voiding.id, reason },
            {
              onSuccess: () => setVoiding(null),
              onError: (err) => setVoidError(payErrorKey(err)),
            },
          )
        }
      />
    </section>
  );
}
