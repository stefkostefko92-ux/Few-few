import { useState, type FormEvent } from 'react';
import { ApiError } from '@/api/client';
import { errorKey, invalidFields } from '@/api/errors';
import { FUEL_CLASSES, type FuelClass } from '@/api/invoices';
import {
  useDeleteFuelIncidence,
  useFuelIncidence,
  useSaveFuelIncidence,
  type FuelIncidence as Row,
  type IncidenceInput,
} from '@/api/master-fuel';
import type { Reauth } from '@/api/master';
import { useI18n } from '@/i18n/I18n';
import type { MessageKey } from '@/i18n/it';
import { todayIso } from '@/lib/format';
import { parsePercentToBp, percent } from '@/lib/fuel';
import { Button } from '@/ui/Button';
import { Confirm } from '@/ui/Confirm';
import { SelectField, TextField } from '@/ui/Field';
import { Empty, Notice, Panel } from '@/ui/Page';
import { QueryState } from '@/ui/QueryState';
import { ReauthDialog } from './Reauth';

/** The server's bounds (`routes/master-fuel.ts`). */
const FIRST_YEAR = 2026;
/** Literally „https://…“, as the CHECK in the database: `HTTPS://` and `https:host` are refused. */
const isHttps = (s: string): boolean => {
  try {
    return s.startsWith('https://') && new URL(s).protocol === 'https:';
  } catch {
    return false;
  }
};
type Asking = { kind: 'save'; body: IncidenceInput } | { kind: 'delete'; row: Row };

/**
 * „Carburante MIT“ (SPEC инв. 90): стойностите се преписват ръчно от публикацията на MIT; запис за същото
 * тримесечие и клас заменя предишния. Черновите ги ползват веднага, издадените фактури не се пипат. Записът и
 * триенето искат паролата и кода, като всяка промяна в мастъра.
 */
export function FuelIncidence() {
  const { t, tag } = useI18n();
  const list = useFuelIncidence();
  const save = useSaveFuelIncidence();
  const remove = useDeleteFuelIncidence();
  const today = todayIso();
  const thisYear = Number(today.slice(0, 4));
  const [year, setYear] = useState(thisYear);
  const [quarter, setQuarter] = useState(Math.floor((Number(today.slice(5, 7)) - 1) / 3) + 1);
  const [fuelClass, setClass] = useState<FuelClass>('D');
  const [min, setMin] = useState('');
  const [max, setMax] = useState('');
  const [sourceUrl, setSource] = useState('');
  const [publishedOn, setPublished] = useState(today);
  const [tried, setTried] = useState(false);
  const [error, setError] = useState<MessageKey | null>(null);
  const [saved, setSaved] = useState(false);
  const [deleting, setDeleting] = useState<Row | null>(null);
  const [asking, setAsking] = useState<Asking | null>(null);
  const [reauthError, setReauthError] = useState<string | null>(null);

  const minBp = parsePercentToBp(min);
  const maxBp = parsePercentToBp(max);
  const order = minBp !== null && maxBp !== null && minBp > maxBp;
  const urlOk = isHttps(sourceUrl.trim());
  const replaces = (list.data ?? []).some(
    (r) => r.year === year && r.quarter === quarter && r.fuelClass === fuelClass,
  );

  async function submit(e: FormEvent) {
    e.preventDefault();
    setTried(true);
    setError(null);
    setSaved(false);
    if (minBp === null || maxBp === null || order || !urlOk || !publishedOn) return;
    setReauthError(null);
    setAsking({
      kind: 'save',
      body: { year, quarter, fuelClass, minBp, maxBp, sourceUrl: sourceUrl.trim(), publishedOn },
    });
  }

  async function confirm(r: Reauth) {
    if (!asking) return;
    try {
      if (asking.kind === 'save') {
        await save.mutateAsync({ ...asking.body, ...r });
        setSaved(true);
        setTried(false);
        setMin('');
        setMax('');
      } else {
        await remove.mutateAsync({ id: asking.row.id, ...r });
      }
      setAsking(null);
    } catch (err) {
      // A wrong password or code keeps the dialog open; anything else is said under the form.
      if (err instanceof ApiError && err.code === 'REAUTH_FAILED') {
        setReauthError(t('master.err.REAUTH_FAILED'));
        return;
      }
      setAsking(null);
      setError(invalidFields(err).has('sourceUrl') ? 'mfuel.err.url' : errorKey(err));
    }
  }

  return (
    <Panel className="flex flex-col gap-5 p-6">
      <div>
        <h2 className="text-lg font-bold">{t('mfuel.title')}</h2>
        <p className="mt-1 text-[14px] text-ink-2">{t('mfuel.lead')}</p>
      </div>
      <QueryState query={list} />
      {list.data && list.data.length === 0 && <Empty icon="Payments" text={t('mfuel.empty')} />}
      {list.data && list.data.length > 0 && (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[560px] text-[14px]">
            <thead>
              <tr className="text-left text-[13px] text-ink-3">
                <th className="py-2 pr-3 font-semibold">{t('mfuel.col.period')}</th>
                <th className="px-3 py-2 font-semibold">{t('mfuel.class')}</th>
                <th className="px-3 py-2 text-right font-semibold">{t('mfuel.col.range')}</th>
                <th className="px-3 py-2 font-semibold">{t('mfuel.col.source')}</th>
                <th className="py-2 pl-3" />
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {list.data.map((r) => (
                <tr key={r.id}>
                  <td className="num py-2 pr-3 font-semibold">
                    {t('fuel.period', { q: r.quarter, y: r.year })}
                  </td>
                  <td className="px-3 py-2">{r.fuelClass}</td>
                  <td className="num px-3 py-2 text-right">
                    {percent(r.minBp, tag)} – {percent(r.maxBp, tag)}
                  </td>
                  <td className="px-3 py-2">
                    <a
                      href={r.sourceUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-sky-ink hover:underline"
                    >
                      {new Date(`${r.publishedOn}T00:00:00Z`).toLocaleDateString(tag, {
                        timeZone: 'UTC',
                      })}
                    </a>
                  </td>
                  <td className="py-2 pl-3 text-right">
                    <Button small variant="ghost" icon="Delete" onClick={() => setDeleting(r)}>
                      {t('mfuel.delete')}
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <form
        onSubmit={submit}
        noValidate
        className="grid grid-cols-1 gap-4 rounded-2xl bg-road p-4 sm:grid-cols-3"
      >
        <SelectField
          label={t('mfuel.year')}
          value={String(year)}
          onChange={(e) => setYear(Number(e.target.value))}
        >
          {Array.from({ length: thisYear + 2 - FIRST_YEAR }, (_, i) => FIRST_YEAR + i).map((y) => (
            <option key={y} value={y}>
              {y}
            </option>
          ))}
        </SelectField>
        <SelectField
          label={t('mfuel.quarter')}
          value={String(quarter)}
          onChange={(e) => setQuarter(Number(e.target.value))}
        >
          {[1, 2, 3, 4].map((q) => (
            <option key={q} value={q}>
              {t('fuel.period', { q, y: year })}
            </option>
          ))}
        </SelectField>
        <SelectField
          label={t('mfuel.class')}
          value={fuelClass}
          onChange={(e) => setClass(e.target.value as FuelClass)}
        >
          {FUEL_CLASSES.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </SelectField>
        <TextField
          label={t('mfuel.min')}
          required
          inputMode="decimal"
          maxLength={6}
          className="num"
          value={min}
          error={
            !tried
              ? null
              : minBp === null
                ? t('mfuel.err.pct')
                : order
                  ? t('mfuel.err.order')
                  : null
          }
          onChange={(e) => setMin(e.target.value)}
        />
        <TextField
          label={t('mfuel.max')}
          required
          inputMode="decimal"
          maxLength={6}
          className="num"
          value={max}
          error={tried && maxBp === null ? t('mfuel.err.pct') : null}
          onChange={(e) => setMax(e.target.value)}
        />
        <TextField
          label={t('mfuel.published')}
          type="date"
          required
          className="num"
          value={publishedOn}
          onChange={(e) => setPublished(e.target.value)}
        />
        <TextField
          label={t('mfuel.source')}
          type="url"
          required
          maxLength={500}
          className="sm:col-span-3"
          value={sourceUrl}
          error={tried && !urlOk ? t('mfuel.err.url') : null}
          onChange={(e) => setSource(e.target.value)}
        />
        {replaces && (
          <div className="sm:col-span-3">
            <Notice>{t('mfuel.replaces')}</Notice>
          </div>
        )}
        {error && (
          <div className="sm:col-span-3">
            <Notice tone="error">{t(error)}</Notice>
          </div>
        )}
        {saved && !error && (
          <div className="sm:col-span-3">
            <Notice tone="ok">{t('mfuel.saved')}</Notice>
          </div>
        )}
        <div className="flex justify-end sm:col-span-3">
          <Button type="submit" variant="primary" icon="Check" disabled={save.isPending}>
            {t('mfuel.save')}
          </Button>
        </div>
      </form>
      <Confirm
        open={deleting !== null}
        title={t('mfuel.delete')}
        text={t('mfuel.deleteConfirm')}
        action={t('mfuel.delete')}
        cancel={t('common.cancel')}
        close={t('common.close')}
        onClose={() => setDeleting(null)}
        onConfirm={() => {
          if (!deleting) return;
          setError(null);
          setSaved(false);
          setReauthError(null);
          setAsking({ kind: 'delete', row: deleting });
          setDeleting(null);
        }}
      />
      <ReauthDialog
        open={asking !== null}
        busy={save.isPending || remove.isPending}
        error={reauthError}
        onConfirm={(r) => void confirm(r)}
        onClose={() => setAsking(null)}
      />
    </Panel>
  );
}
