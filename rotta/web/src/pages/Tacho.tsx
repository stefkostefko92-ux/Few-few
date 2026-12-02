import { useState } from 'react';
import { ApiError } from '@/api/client';
import { useDrivers } from '@/api/queries';
import { useTachoDriver, useUploadTacho, type Imported } from '@/api/tacho';
import { useI18n } from '@/i18n/I18n';
import type { MessageKey } from '@/i18n/it';
import { addDays, todayIso } from '@/lib/format';
import { hm, KIND_CLASS, Timeline } from '@/tacho/Timeline';
import { Notice, PageHeader, Panel } from '@/ui/Page';
import { SelectField, TextField } from '@/ui/Field';

/** Тахографът (SPEC инв. 69): внос на картата, времената по дни, възможните нарушения — ориентировъчно. */
const ERR: Record<string, MessageKey> = {
  NOT_DRIVER_CARD: 'tacho.err.NOT_DRIVER_CARD',
  CARD_FILE: 'tacho.err.CARD_FILE',
  ALREADY_IMPORTED: 'tacho.err.ALREADY_IMPORTED',
};
const fileInput =
  'block text-[14px] text-ink-2 file:mr-3 file:h-10 file:cursor-pointer file:rounded-full file:border file:border-line-strong file:bg-panel file:px-4 file:font-semibold file:text-ink hover:file:bg-road';

export function Tacho() {
  const { t, tag } = useI18n();
  const drivers = useDrivers();
  const [driverId, setDriver] = useState<string | null>(null);
  const [to, setTo] = useState(todayIso());
  const [from, setFrom] = useState(addDays(todayIso(), -27));
  const data = useTachoDriver(driverId, from, to);
  const send = useUploadTacho();
  const [result, setResult] = useState<Imported | null>(null);
  const [error, setError] = useState<string | null>(null);
  const day = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString(tag) : '—');

  async function upload(file: File | undefined) {
    if (!file || !driverId) return;
    setError(null);
    setResult(null);
    try {
      setResult(await send.mutateAsync({ driverId, file }));
    } catch (e) {
      setError(t((e instanceof ApiError ? ERR[e.code] : undefined) ?? 'error.generic'));
    }
  }

  const total = (data.data?.days ?? []).reduce((n, d) => n + d.driving, 0);
  return (
    <>
      <PageHeader title={t('tacho.title')} />
      <div className="flex flex-col gap-6">
        <Panel className="grid gap-4 p-6 md:grid-cols-4">
          <SelectField
            label={t('tacho.driver')}
            value={driverId ?? ''}
            onChange={(e) => (setDriver(e.target.value || null), setResult(null))}
          >
            <option value="">—</option>
            {(drivers.data ?? [])
              .filter((d) => d.active)
              .map((d) => (
                <option key={d.id} value={d.id}>
                  {d.firstName} {d.lastName}
                </option>
              ))}
          </SelectField>
          <TextField
            label={t('tacho.from')}
            type="date"
            className="num"
            value={from}
            max={to}
            onChange={(e) => setFrom(e.target.value)}
          />
          <TextField
            label={t('tacho.to')}
            type="date"
            className="num"
            value={to}
            onChange={(e) => setTo(e.target.value)}
          />
          <div>
            <label className="mb-1 block text-[13px] font-semibold text-ink-2" htmlFor="tacho-file">
              {send.isPending ? t('tacho.uploading') : t('tacho.upload')}
            </label>
            <input
              id="tacho-file"
              type="file"
              accept=".ddd,.DDD,.c1b,.C1B,.tgd,.TGD,.esm,.ESM,application/octet-stream"
              disabled={!driverId || send.isPending}
              className={fileInput}
              onChange={(e) => void upload(e.target.files?.[0])}
            />
          </div>
          <p className="text-[13px] text-ink-3 md:col-span-4">{t('tacho.uploadHint')}</p>
          {result && (
            <div className="flex flex-col gap-2 md:col-span-4">
              <Notice tone="ok">
                {t('tacho.imported', {
                  n: result.activities,
                  from: day(result.periodFrom),
                  to: day(result.periodTo),
                })}
              </Notice>
              {!result.nameMatches && result.holder && (
                <Notice tone="error">{t('tacho.nameMismatch', { holder: result.holder })}</Notice>
              )}
            </div>
          )}
          {error && (
            <div className="md:col-span-4">
              <Notice tone="error">{error}</Notice>
            </div>
          )}
        </Panel>

        {data.data && (
          <>
            <Panel className="p-6">
              <div className="mb-4 flex flex-wrap items-baseline justify-between gap-3">
                <h2 className="text-lg font-bold">{t('tacho.total', { h: hm(total) })}</h2>
                {data.data.lastImport && (
                  <span className="text-[13px] text-ink-3">
                    {t('tacho.lastImport', { at: day(data.data.lastImport.createdAt) })}
                  </span>
                )}
              </div>
              {data.data.days.length === 0 ? (
                <p className="text-ink-2">{t('tacho.none')}</p>
              ) : (
                <>
                  <Timeline data={data.data} />
                  <ul className="mt-4 flex flex-wrap gap-4 text-[12px] text-ink-2">
                    {(['DRIVING', 'WORK', 'AVAILABLE', 'REST', 'UNKNOWN'] as const).map((k) => (
                      <li key={k} className="flex items-center gap-1.5">
                        <span
                          className={`inline-block h-3 w-3 rounded-sm border border-line ${KIND_CLASS[k]}`}
                        />
                        {t(`tacho.kind.${k}`)}
                      </li>
                    ))}
                  </ul>
                </>
              )}
            </Panel>
            <Panel className="p-6">
              <h2 className="mb-1 text-lg font-bold">{t('tacho.infringements')}</h2>
              <p className="mb-4 text-[13px] text-ink-3">{t('tacho.disclaimer')}</p>
              {data.data.infringements.length === 0 ? (
                <Notice tone="ok">{t('tacho.ok')}</Notice>
              ) : (
                <ul className="divide-y divide-line">
                  {data.data.infringements.map((i) => (
                    <li
                      key={`${i.kind}-${i.at}`}
                      className="flex flex-wrap items-baseline justify-between gap-3 py-2"
                    >
                      <span className="text-danger">
                        {t(`tacho.inf.${i.kind}`, {
                          value:
                            i.kind === 'WEEKLY_REST'
                              ? t('tacho.days', { n: Math.round(i.value / 1440) })
                              : hm(i.value),
                          n: i.value,
                        })}
                      </span>
                      <span className="num text-[13px] text-ink-3">{day(i.at)}</span>
                    </li>
                  ))}
                </ul>
              )}
            </Panel>
          </>
        )}
      </div>
    </>
  );
}
