import { useState, type FormEvent } from 'react';
import {
  PUNCH_KINDS,
  useAddPunch,
  useVoidPunches,
  type Punch,
  type PunchKind,
} from '@/api/payroll';
import { useI18n } from '@/i18n/I18n';
import type { MessageKey } from '@/i18n/it';
import { hhmmOf, localInstant, todayIso } from '@/lib/format';
import { Button } from '@/ui/Button';
import { SelectField, TextField } from '@/ui/Field';
import { Notice } from '@/ui/Page';
import { daysOf, payErrorKey, shortDay } from './format';
import { ReasonDialog } from './ReasonDialog';

/**
 * Отметките на месеца (SPEC инв. 91): не се трият — поправката е нова отметка, която заменя старата, или
 * анулиране с причина. Офисът (MANAGER+) пипа само отворен месец.
 */
export function Punches({
  driverId,
  month,
  punches,
  editable,
}: {
  driverId: string;
  month: string;
  punches: Punch[];
  editable: boolean;
}) {
  const { t, tag } = useI18n();
  const add = useAddPunch();
  const voidMany = useVoidPunches();
  const days = daysOf(month);
  const today = todayIso();
  const firstDay = days[0] ?? `${month}-01`;
  const lastDay = days[days.length - 1] ?? firstDay;
  const defaultDay = today >= firstDay && today <= lastDay ? today : firstDay;
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [fixing, setFixing] = useState<Punch | null>(null);
  const [voiding, setVoiding] = useState(false);
  const [f, setF] = useState<{ kind: PunchKind; date: string; time: string; reason: string }>({
    kind: 'START',
    date: defaultDay,
    time: '',
    reason: '',
  });
  const [error, setError] = useState<MessageKey | null>(null);
  const [voidError, setVoidError] = useState<MessageKey | null>(null);

  const when = (at: string) => `${shortDay(todayIso(new Date(at)), tag)} ${hhmmOf(at)}`;
  const at = localInstant(f.date, f.time);
  const ready = at !== null && f.reason.trim().length >= 3;

  const toggle = (id: string) =>
    setSelected((s) => {
      const next = new Set(s);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const startFix = (p: Punch) => {
    setFixing(p);
    setF({ kind: p.kind, date: todayIso(new Date(p.at)), time: hhmmOf(p.at), reason: '' });
  };

  function submit(e: FormEvent) {
    e.preventDefault();
    if (!at || !ready) return;
    setError(null);
    add.mutate(
      {
        driverId,
        kind: f.kind,
        at,
        reason: f.reason.trim(),
        ...(fixing ? { replaces: fixing.id } : {}),
      },
      {
        onSuccess: () => {
          setFixing(null);
          setF({ kind: 'START', date: f.date, time: '', reason: '' });
        },
        onError: (err) => setError(payErrorKey(err)),
      },
    );
  }

  return (
    <section aria-labelledby="pay-punches">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <h3 id="pay-punches" className="font-bold">
          {t('pay.punches')}
        </h3>
        {editable && selected.size > 0 && (
          <Button small variant="danger" icon="Block" onClick={() => setVoiding(true)}>
            {t('pay.voidSelected')}
          </Button>
        )}
      </div>
      {punches.length === 0 && <p className="text-[13px] text-ink-3">—</p>}
      <ul className="num divide-y divide-line text-[13.5px]">
        {punches.map((p) => {
          const label = `${when(p.at)} · ${t(`pay.kind.${p.kind}`)}`;
          return (
            <li key={p.id} className="flex flex-wrap items-center gap-3 py-1.5">
              {editable && !p.voided ? (
                <input
                  type="checkbox"
                  className="h-4 w-4"
                  aria-label={t('pay.select', { what: label })}
                  checked={selected.has(p.id)}
                  onChange={() => toggle(p.id)}
                />
              ) : (
                <span className="w-4" />
              )}
              <span className={`min-w-[190px] font-semibold ${p.voided ? 'line-through' : ''}`}>
                {label}
              </span>
              <span className="flex-1 text-ink-3">
                {p.voided
                  ? t('pay.voided', { reason: p.voidReason ?? '' })
                  : p.source === 'APP'
                    ? t('pay.byApp')
                    : t('pay.byOffice', { reason: p.reason ?? '' })}
              </span>
              {editable && !p.voided && (
                <Button small variant="ghost" icon="Edit" onClick={() => startFix(p)}>
                  {t('pay.fix')}
                </Button>
              )}
            </li>
          );
        })}
      </ul>
      {editable && (
        <form onSubmit={submit} className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-4">
          {fixing && (
            <div className="flex flex-wrap items-center gap-2 sm:col-span-4">
              <Notice>{t('pay.fixing', { at: when(fixing.at) })}</Notice>
              <Button small variant="ghost" onClick={() => setFixing(null)}>
                {t('pay.cancelFix')}
              </Button>
            </div>
          )}
          <SelectField
            label={t('pay.kind')}
            value={f.kind}
            onChange={(e) => {
              const k = PUNCH_KINDS.find((x) => x === e.target.value);
              if (k) setF({ ...f, kind: k });
            }}
          >
            {PUNCH_KINDS.map((k) => (
              <option key={k} value={k}>
                {t(`pay.kind.${k}`)}
              </option>
            ))}
          </SelectField>
          <TextField
            label={t('pay.col.date')}
            type="date"
            required
            min={firstDay}
            max={lastDay}
            value={f.date}
            onChange={(e) => setF({ ...f, date: e.target.value })}
          />
          <TextField
            label={t('pay.time')}
            type="time"
            required
            value={f.time}
            onChange={(e) => setF({ ...f, time: e.target.value })}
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
            <Button type="submit" icon={fixing ? 'Edit' : 'Add'} disabled={!ready || add.isPending}>
              {fixing ? t('pay.fixSave') : t('pay.addPunch')}
            </Button>
          </div>
        </form>
      )}
      <ReasonDialog
        open={voiding}
        title={t('pay.voidSelected')}
        action={t('pay.voidSelected')}
        busy={voidMany.isPending}
        error={voidError ? t(voidError) : null}
        onClose={() => {
          setVoiding(false);
          setVoidError(null);
        }}
        onConfirm={(reason) =>
          voidMany.mutate(
            { ids: [...selected], reason },
            {
              onSuccess: () => {
                setSelected(new Set());
                setVoiding(false);
              },
              onError: (err) => setVoidError(payErrorKey(err)),
            },
          )
        }
      />
    </section>
  );
}
