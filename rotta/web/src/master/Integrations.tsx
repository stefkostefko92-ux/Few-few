import { useEffect, useState } from 'react';
import { ApiError } from '@/api/client';
import { errorKey } from '@/api/errors';
import {
  SETTING_KEYS,
  useMasterSettings,
  useRemoveSetting,
  useSaveSetting,
  useTestSetting,
  type Reauth,
  type SettingKey,
  type SettingStatus,
} from '@/api/master';
import { useI18n } from '@/i18n/I18n';
import { COMPANY_TZ } from '@/lib/format';
import type { MessageKey } from '@/i18n/it';
import { Button } from '@/ui/Button';
import { Segmented, TextField } from '@/ui/Field';
import { Chip, Notice, Panel } from '@/ui/Page';
import { QueryState } from '@/ui/QueryState';
import { FIELDS, fieldProblems } from './integration-fields';
import { PushHealth } from './PushHealth';
import { ReauthDialog } from './Reauth';

/** Интеграциите от мастър панела (SPEC инв. 63): SMTP на Brevo, OpenCage, OSRM, Firebase, Vertex AI (инв. 108). */

const SECRET_LABEL: Record<SettingKey, MessageKey | null> = {
  smtp: 'master.smtp.key',
  opencage: 'master.opencage.key',
  osrm: null,
  firebase: 'master.firebase.account',
  vertex: 'master.vertex.account',
};
/** Тайната е файлът на service account (JSON), не поле за писане. */
const ACCOUNT_FILE = new Set<SettingKey>(['firebase', 'vertex']);
const PORTS = ['2525', '587', '465'] as const;
const KNOWN = new Set([
  'REAUTH_FAILED',
  'SECRET_REQUIRED',
  'BAD_SECRET',
  'BAD_SERVICE_ACCOUNT',
  'PROJECT_MISMATCH',
  'NOT_CONFIGURED',
  'SMTP_AUTH',
  'SMTP_CONNECT',
  'SMTP_TLS',
  'SMTP_SENDER',
  'SMTP_FAILED',
  'OPENCAGE_KEY',
  'OPENCAGE_EMPTY',
  'OPENCAGE_UNREACHABLE',
  'OSRM_EMPTY',
  'OSRM_UNREACHABLE',
  'OSRM_NOT_INTERNAL',
  'FIREBASE_AUTH',
  'VERTEX_AUTH',
]);

/** A known code of ours by name; anything else by what kind of failure it was (offline, forbidden, …). */
function useErrorText() {
  const { t } = useI18n();
  return (e: unknown): string => {
    const code = e instanceof ApiError ? e.code : typeof e === 'string' ? e : null;
    if (code && KNOWN.has(code)) return t(`master.err.${code}` as MessageKey);
    return t(typeof e === 'string' ? 'error.generic' : errorKey(e));
  };
}

/** Без настройка — стойностите на Brevo по подразбиране, за да не се запише празен сървър. */
const DEFAULTS: Partial<Record<SettingKey, Record<string, string>>> = {
  smtp: { host: 'smtp-relay.brevo.com', port: '2525', fromName: 'Rotta' },
};
const draftOf = (k: SettingKey, s: SettingStatus): Record<string, string> => ({
  ...DEFAULTS[k],
  ...Object.fromEntries(Object.entries(s.value ?? {}).map(([f, v]) => [f, String(v ?? '')])),
});
const fileInput =
  'block text-[14px] text-ink-2 file:mr-3 file:h-10 file:cursor-pointer file:rounded-full file:border file:border-line-strong file:bg-panel file:px-4 file:font-semibold file:text-ink hover:file:bg-road';

function Card({ k, status }: { k: SettingKey; status: SettingStatus }) {
  const { t, tag } = useI18n();
  const errorText = useErrorText();
  const save = useSaveSetting(k);
  const remove = useRemoveSetting(k);
  const probe = useTestSetting(k);
  const [draft, setDraft] = useState<Record<string, string>>(() => draftOf(k, status));
  const [secret, setSecret] = useState('');
  const [asking, setAsking] = useState<'save' | 'remove' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [tried, setTried] = useState(false);
  const problems = fieldProblems(k, draft);
  useEffect(() => setDraft(draftOf(k, status)), [k, status]);
  const askSave = () => {
    setSaved(false);
    setTried(true);
    if (problems.size === 0) setAsking('save');
  };

  async function confirm(r: Reauth) {
    setError(null);
    try {
      if (asking === 'remove') {
        await remove.mutateAsync(r);
      } else {
        const values: Record<string, unknown> = Object.fromEntries(
          FIELDS[k].map((f) => [f.name, (draft[f.name] ?? '').trim()]),
        );
        if (k === 'smtp') values.port = Number(draft.port ?? '2525');
        await save.mutateAsync({ ...values, ...(secret.trim() ? { secret } : {}), ...r });
        setSecret('');
      }
      setAsking(null);
      setSaved(true);
    } catch (e) {
      setError(errorText(e));
    }
  }

  const sourceTone = status.source === 'panel' ? 'ok' : status.source === 'env' ? 'sky' : 'muted';
  const secretLabel = SECRET_LABEL[k];
  return (
    <Panel className="p-6">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold">{t(`master.${k}.title` as MessageKey)}</h2>
          <p className="text-[13px] text-ink-3">{t(`master.${k}.what` as MessageKey)}</p>
        </div>
        <Chip tone={sourceTone}>{t(`master.source.${status.source}` as MessageKey)}</Chip>
      </div>
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        {FIELDS[k].map((f) => (
          <TextField
            key={f.name}
            label={t(f.label)}
            type={f.type ?? 'text'}
            required
            maxLength={f.max}
            autoComplete="off"
            placeholder={f.placeholder}
            error={tried && problems.has(f.name) ? t(f.fix) : null}
            value={draft[f.name] ?? ''}
            onChange={(e) => setDraft((d) => ({ ...d, [f.name]: e.target.value }))}
          />
        ))}
        {k === 'smtp' && (
          <div>
            <p className="mb-1 text-[13px] font-semibold text-ink-2">{t('master.smtp.port')}</p>
            <Segmented<(typeof PORTS)[number]>
              label={t('master.smtp.port')}
              value={
                (PORTS as readonly string[]).includes(draft.port ?? '')
                  ? (draft.port as (typeof PORTS)[number])
                  : '2525'
              }
              onChange={(port) => setDraft((d) => ({ ...d, port }))}
              options={PORTS.map((p) => ({ value: p, label: p }))}
            />
          </div>
        )}
        {secretLabel && !ACCOUNT_FILE.has(k) && (
          <TextField
            label={t(secretLabel)}
            type="password"
            autoComplete="off"
            value={secret}
            placeholder={status.secretSet ? t('master.secretKept') : ''}
            onChange={(e) => setSecret(e.target.value)}
          />
        )}
        {secretLabel && ACCOUNT_FILE.has(k) && (
          <div>
            <label
              className="mb-1 block text-[13px] font-semibold text-ink-2"
              htmlFor={`${k}-account`}
            >
              {t(secretLabel)}
            </label>
            <input
              id={`${k}-account`}
              type="file"
              className={fileInput}
              accept="application/json,.json"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void file.text().then(setSecret);
              }}
            />
            <p className="mt-1 text-[13px] text-ink-3">
              {secret
                ? t('master.firebase.loaded')
                : status.secretSet
                  ? t('master.secretKept')
                  : ''}
            </p>
          </div>
        )}
      </div>
      {status.updatedAt && (
        <p className="mt-3 text-[13px] text-ink-3">
          {t('master.updated', {
            at: new Date(status.updatedAt).toLocaleString(tag, { timeZone: COMPANY_TZ }),
            by: status.updatedBy ?? '—',
          })}
        </p>
      )}
      <div className="mt-4 flex flex-wrap gap-3">
        <Button variant="primary" icon="Check" onClick={askSave}>
          {t('common.save')}
        </Button>
        <Button icon="Send" disabled={probe.isPending} onClick={() => probe.mutate()}>
          {t('master.test')}
        </Button>
        {status.source === 'panel' && (
          <Button icon="Delete" onClick={() => (setSaved(false), setAsking('remove'))}>
            {t('master.backToEnv')}
          </Button>
        )}
      </div>
      {saved && !asking && (
        <div className="mt-3">
          <Notice tone="ok">{t('master.saved')}</Notice>
        </div>
      )}
      {probe.data && (
        <div className="mt-3">
          <Notice tone={probe.data.ok ? 'ok' : 'error'}>
            {probe.data.ok ? t('master.testOk') : errorText(probe.data.error ?? '')}
          </Notice>
        </div>
      )}
      {probe.error && (
        <div className="mt-3">
          <Notice tone="error">{errorText(probe.error)}</Notice>
        </div>
      )}
      {k === 'firebase' && <PushHealth />}
      <ReauthDialog
        open={asking !== null}
        busy={save.isPending || remove.isPending}
        error={error}
        onConfirm={(r) => void confirm(r)}
        onClose={() => (setAsking(null), setError(null))}
      />
    </Panel>
  );
}

export function Integrations() {
  const { t } = useI18n();
  const settings = useMasterSettings();
  if (!settings.data) return <QueryState query={settings} />;
  return (
    <div className="flex flex-col gap-6">
      <Notice>{t('master.notHere')}</Notice>
      {SETTING_KEYS.map((k) => (
        <Card key={k} k={k} status={settings.data[k]} />
      ))}
    </div>
  );
}
