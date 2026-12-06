import { useState, type FormEvent } from 'react';
import { ApiError } from '@/api/client';
import { errorKey, invalidFields } from '@/api/errors';
import {
  useDeleteExciseRate,
  useExciseRates,
  useSaveExciseRate,
  type ExciseRate,
  type ExciseRateInput,
} from '@/api/fuelToll';
import type { Reauth } from '@/api/master';
import { useI18n } from '@/i18n/I18n';
import type { MessageKey } from '@/i18n/it';
import { dayLabel, money, parseEuroToCents, todayIso } from '@/lib/format';
import { Button } from '@/ui/Button';
import { Confirm } from '@/ui/Confirm';
import { TextField } from '@/ui/Field';
import { Empty, Notice, Panel } from '@/ui/Page';
import { QueryState } from '@/ui/QueryState';
import { ReauthDialog } from './Reauth';

/** Литерално „https://…“, като CHECK в базата. */
const isHttps = (s: string): boolean => {
  try {
    return s.startsWith('https://') && new URL(s).protocol === 'https:';
  } catch {
    return false;
  }
};
/** Сумата на 1000 литра: 0,01–1000 € (сървърът: 1–100 000 цента). */
const MAX_CENTS = 100_000;
type Asking = { kind: 'save'; body: ExciseRateInput } | { kind: 'delete'; row: ExciseRate };

/**
 * „Accise gasolio“ (SPEC инв. 103): сумата за възстановяване на 1000 литра по подпериод, преписана ръчно от
 * информатива на ADM — никога автоматично. Периодите не се застъпват. Записът и триенето искат паролата и кода.
 */
export function ExciseRates() {
  const { t, tag } = useI18n();
  const list = useExciseRates();
  const save = useSaveExciseRate();
  const remove = useDeleteExciseRate();
  const today = todayIso();
  const [fromDate, setFrom] = useState('');
  const [toDate, setTo] = useState('');
  const [rate, setRate] = useState('');
  const [admProtocol, setProtocol] = useState('');
  const [publishedOn, setPublished] = useState(today);
  const [sourceUrl, setSource] = useState('');
  const [tried, setTried] = useState(false);
  const [error, setError] = useState<MessageKey | null>(null);
  const [saved, setSaved] = useState(false);
  const [deleting, setDeleting] = useState<ExciseRate | null>(null);
  const [asking, setAsking] = useState<Asking | null>(null);
  const [reauthError, setReauthError] = useState<string | null>(null);

  const cents = parseEuroToCents(rate, MAX_CENTS);
  const rateOk = cents !== null && cents >= 1;
  const order = Boolean(fromDate && toDate && fromDate > toDate);
  const urlOk = isHttps(sourceUrl.trim());
  const day = (iso: string) =>
    dayLabel(iso, tag, { weekday: undefined, month: 'short', year: 'numeric' });

  function submit(e: FormEvent) {
    e.preventDefault();
    setTried(true);
    setError(null);
    setSaved(false);
    if (!fromDate || !toDate || order || !rateOk || !admProtocol.trim() || !urlOk || !publishedOn) {
      return;
    }
    setReauthError(null);
    setAsking({
      kind: 'save',
      body: {
        fromDate,
        toDate,
        centsPer1000L: cents,
        admProtocol: admProtocol.trim(),
        publishedOn,
        sourceUrl: sourceUrl.trim(),
      },
    });
  }

  async function confirm(r: Reauth) {
    if (!asking) return;
    try {
      if (asking.kind === 'save') {
        await save.mutateAsync({ ...asking.body, ...r });
        setSaved(true);
        setTried(false);
        setFrom('');
        setTo('');
        setRate('');
        setProtocol('');
      } else {
        await remove.mutateAsync({ id: asking.row.id, ...r });
      }
      setAsking(null);
    } catch (err) {
      if (err instanceof ApiError && err.code === 'REAUTH_FAILED') {
        setReauthError(t('master.err.REAUTH_FAILED'));
        return;
      }
      setAsking(null);
      setError(
        err instanceof ApiError && err.code === 'RATE_OVERLAP'
          ? 'mexc.err.overlap'
          : invalidFields(err).has('sourceUrl')
            ? 'mexc.err.url'
            : errorKey(err),
      );
    }
  }

  return (
    <Panel className="flex flex-col gap-5 p-6">
      <div>
        <h2 className="text-lg font-bold">{t('mexc.title')}</h2>
        <p className="mt-1 text-[14px] text-ink-2">{t('mexc.lead')}</p>
      </div>
      <QueryState query={list} />
      {list.data && list.data.length === 0 && <Empty icon="Payments" text={t('mexc.empty')} />}
      {list.data && list.data.length > 0 && (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[620px] text-[14px]">
            <thead>
              <tr className="text-left text-[13px] text-ink-3">
                <th className="py-2 pr-3 font-semibold">{t('mexc.col.period')}</th>
                <th className="px-3 py-2 text-right font-semibold">{t('mexc.col.rate')}</th>
                <th className="px-3 py-2 font-semibold">{t('mexc.col.source')}</th>
                <th className="py-2 pl-3" />
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {list.data.map((r) => (
                <tr key={r.id}>
                  <td className="num py-2 pr-3 font-semibold">
                    {day(r.fromDate)} – {day(r.toDate)}
                  </td>
                  <td className="num px-3 py-2 text-right">{money(r.centsPer1000L, tag)}</td>
                  <td className="px-3 py-2">
                    <a
                      href={r.sourceUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-sky-ink hover:underline"
                    >
                      {r.admProtocol} · {day(r.publishedOn)}
                    </a>
                  </td>
                  <td className="py-2 pl-3 text-right">
                    <Button small variant="ghost" icon="Delete" onClick={() => setDeleting(r)}>
                      {t('mexc.delete')}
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
        <TextField
          label={t('mexc.from')}
          type="date"
          required
          className="num"
          value={fromDate}
          error={tried && !fromDate ? t('mexc.err.date') : null}
          onChange={(e) => setFrom(e.target.value)}
        />
        <TextField
          label={t('mexc.to')}
          type="date"
          required
          className="num"
          value={toDate}
          min={fromDate || undefined}
          error={tried && (!toDate || order) ? t(order ? 'mexc.err.order' : 'mexc.err.date') : null}
          onChange={(e) => setTo(e.target.value)}
        />
        <TextField
          label={t('mexc.rate')}
          required
          inputMode="decimal"
          maxLength={9}
          className="num"
          hint={t('mexc.rateHint')}
          value={rate}
          error={tried && !rateOk ? t('mexc.err.rate') : null}
          onChange={(e) => setRate(e.target.value)}
        />
        <TextField
          label={t('mexc.protocol')}
          required
          maxLength={60}
          value={admProtocol}
          error={tried && !admProtocol.trim() ? t('mexc.err.protocol') : null}
          onChange={(e) => setProtocol(e.target.value)}
        />
        <TextField
          label={t('mexc.published')}
          type="date"
          required
          className="num"
          value={publishedOn}
          onChange={(e) => setPublished(e.target.value)}
        />
        <TextField
          label={t('mexc.source')}
          type="url"
          required
          maxLength={500}
          value={sourceUrl}
          error={tried && !urlOk ? t('mexc.err.url') : null}
          onChange={(e) => setSource(e.target.value)}
        />
        {error && (
          <div className="sm:col-span-3">
            <Notice tone="error">{t(error)}</Notice>
          </div>
        )}
        {saved && !error && (
          <div className="sm:col-span-3">
            <Notice tone="ok">{t('mexc.saved')}</Notice>
          </div>
        )}
        <div className="flex justify-end sm:col-span-3">
          <Button type="submit" variant="primary" icon="Check" disabled={save.isPending}>
            {t('mexc.save')}
          </Button>
        </div>
      </form>
      <Confirm
        open={deleting !== null}
        title={t('mexc.delete')}
        text={t('mexc.deleteConfirm')}
        action={t('mexc.delete')}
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
