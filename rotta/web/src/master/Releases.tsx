import { useState, type FormEvent } from 'react';
import { ApiError } from '@/api/client';
import { errorKey } from '@/api/errors';
import { usePublishRelease, useReleases, useUploadRelease, type Reauth } from '@/api/master';
import { useI18n } from '@/i18n/I18n';
import type { MessageKey } from '@/i18n/it';
import { Button } from '@/ui/Button';
import { TextField } from '@/ui/Field';
import { Chip, Notice, Panel } from '@/ui/Page';
import { QueryState } from '@/ui/QueryState';
import { ReauthDialog } from './Reauth';

/** Изданията на приложението (SPEC инв. 64): качване, публикуване с повторен вход, връщане назад. */

const UPLOAD_ERRORS: Record<string, MessageKey> = {
  NOT_APK: 'master.app.err.NOT_APK',
  WRONG_APP: 'master.app.err.WRONG_APP',
  VERSION_EXISTS: 'master.app.err.VERSION_EXISTS',
  MIN_SUPPORTED: 'master.app.err.MIN_SUPPORTED',
  TOO_LARGE: 'master.app.err.TOO_LARGE',
  RELEASES_OFF: 'master.app.off',
};

const fileInput =
  'block text-[14px] text-ink-2 file:mr-3 file:h-10 file:cursor-pointer file:rounded-full file:border file:border-line-strong file:bg-panel file:px-4 file:font-semibold file:text-ink hover:file:bg-road';

function UploadForm() {
  const { t } = useI18n();
  const upload = useUploadRelease();
  const [file, setFile] = useState<File | null>(null);
  const [min, setMin] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<{ name: string; code: number } | null>(null);
  // The input is remounted after an upload, so it shows no stale file name and the same file fires again.
  const [inputKey, setInputKey] = useState(0);
  const minBad = min !== '' && Number(min) < 1;
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!file || minBad) return;
    setError(null);
    setDone(null);
    try {
      const { release } = await upload.mutateAsync({
        file,
        minSupported: min ? Number(min) : null,
      });
      setDone({ name: release.versionName, code: release.versionCode });
      setFile(null);
      setMin('');
      setInputKey((n) => n + 1);
    } catch (err) {
      const key = err instanceof ApiError ? UPLOAD_ERRORS[err.code] : undefined;
      setError(t(key ?? errorKey(err)));
    }
  }
  return (
    <form onSubmit={submit} className="grid grid-cols-1 gap-4 md:grid-cols-[2fr_1fr_auto]">
      <div className="md:col-span-3">
        <label className="mb-1 block text-[13px] font-semibold text-ink-2" htmlFor="apk-file">
          {t('master.app.file')}
        </label>
        <input
          key={inputKey}
          id="apk-file"
          type="file"
          accept=".apk,application/vnd.android.package-archive"
          className={fileInput}
          onChange={(e) => setFile(e.target.files?.[0] ?? null)}
        />
      </div>
      <TextField
        label={t('master.app.minSupported')}
        inputMode="numeric"
        className="num"
        hint={t('master.app.minHint')}
        maxLength={10}
        error={minBad ? t('master.app.err.minZero') : null}
        value={min}
        onChange={(e) => setMin(e.target.value.replace(/\D/g, ''))}
      />
      <div className="flex items-end">
        <Button type="submit" variant="primary" icon="Upload" disabled={!file || upload.isPending}>
          {upload.isPending ? t('master.app.uploading') : t('master.app.upload')}
        </Button>
      </div>
      {error && (
        <div className="md:col-span-3">
          <Notice tone="error">{error}</Notice>
        </div>
      )}
      {done && (
        <div className="md:col-span-3">
          <Notice tone="ok">
            {t('master.app.uploaded', { name: done.name, code: String(done.code) })}
          </Notice>
        </div>
      )}
    </form>
  );
}

export function Releases() {
  const { t, tag } = useI18n();
  const list = useReleases();
  const publish = usePublishRelease();
  const [asking, setAsking] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  async function confirm(r: Reauth) {
    if (!asking) return;
    setError(null);
    try {
      await publish.mutateAsync({ id: asking, ...r });
      setAsking(null);
    } catch (e) {
      const code = e instanceof ApiError ? e.code : '';
      setError(
        t(
          code === 'REAUTH_FAILED'
            ? 'master.err.REAUTH_FAILED'
            : code === 'VERSION_MISMATCH'
              ? 'master.app.err.VERSION_MISMATCH'
              : errorKey(e),
        ),
      );
    }
  }
  if (!list.data) return <QueryState query={list} />;
  if (!list.data.enabled) return <Notice>{t('master.app.off')}</Notice>;
  const mb = (n: number) => (n / 1024 / 1024).toLocaleString(tag, { maximumFractionDigits: 1 });
  return (
    <div className="flex flex-col gap-6">
      <Panel className="p-6">
        <h2 className="mb-1 text-lg font-bold">{t('master.app.new')}</h2>
        <p className="mb-4 text-[13px] text-ink-3">{t('master.app.what')}</p>
        <UploadForm />
      </Panel>
      <Panel className="overflow-x-auto p-6">
        <table className="num w-full min-w-[640px] text-[14px]">
          <thead className="text-left text-[12px] text-ink-3">
            <tr>
              <th className="py-1 font-semibold">{t('master.app.versionName')}</th>
              <th className="py-1 font-semibold">{t('master.app.minSupported')}</th>
              <th className="py-1 font-semibold">SHA-256</th>
              <th className="py-1 text-right font-semibold">MB</th>
              <th className="py-1" />
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {list.data.releases.map((r) => (
              <tr key={r.id}>
                <td className="py-2 font-semibold">
                  {r.versionName} <span className="text-ink-3">({r.versionCode})</span>
                </td>
                <td className="py-2">{r.minSupported}</td>
                <td className="py-2 font-mono text-[12px] text-ink-3" title={r.sha256}>
                  {r.sha256.slice(0, 16)}…
                </td>
                <td className="py-2 text-right">{mb(r.sizeBytes)}</td>
                <td className="py-2 text-right">
                  {r.active ? (
                    <Chip tone="ok">{t('master.app.live')}</Chip>
                  ) : (
                    <Button small icon="Upload" onClick={() => (setError(null), setAsking(r.id))}>
                      {t('master.app.publish')}
                    </Button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {list.data.releases.length === 0 && <p className="text-ink-2">{t('master.app.none')}</p>}
      </Panel>
      <ReauthDialog
        open={asking !== null}
        busy={publish.isPending}
        error={error}
        onConfirm={(r) => void confirm(r)}
        onClose={() => setAsking(null)}
      />
    </div>
  );
}
