import { useState, type FormEvent } from 'react';
import { ApiError } from '@/api/client';
import {
  useBillingConfig,
  useSaveBillingConfig,
  type BillingConfig as Config,
} from '@/api/master-billing';
import type { Reauth } from '@/api/master';
import { useI18n } from '@/i18n/I18n';
import type { MessageKey } from '@/i18n/it';
import { Button } from '@/ui/Button';
import { Segmented, TextField } from '@/ui/Field';
import { Chip, Notice, Panel } from '@/ui/Page';
import { ReauthDialog } from './Reauth';

/** Revolut от мастър панела (SPEC инв. 66): среда, включено, таен ключ — с парола и код. Ключът не се показва. */

const ERRORS: Record<string, MessageKey> = {
  REVOLUT_KEY: 'master.pay.err.REVOLUT_KEY',
  REVOLUT_UNAVAILABLE: 'master.pay.err.REVOLUT_UNAVAILABLE',
  REAUTH_FAILED: 'master.err.REAUTH_FAILED',
};

function Form({ config, webhookUrl }: { config: Config; webhookUrl: string }) {
  const { t } = useI18n();
  const save = useSaveBillingConfig();
  const [environment, setEnv] = useState(config.environment);
  const [active, setActive] = useState(config.active);
  const [secret, setSecret] = useState('');
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  function next(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setSaved(false);
    setAsking(true);
  }
  async function confirm(r: Reauth) {
    try {
      await save.mutateAsync({
        environment,
        active,
        ...(secret.trim() ? { secret: secret.trim() } : {}),
        ...r,
      });
      setSecret('');
      setAsking(false);
      setSaved(true);
    } catch (err) {
      const key = err instanceof ApiError ? ERRORS[err.code] : undefined;
      if (err instanceof ApiError && err.code !== 'REAUTH_FAILED') setAsking(false);
      setError(t(key ?? 'error.validation'));
    }
  }
  return (
    <>
      <form onSubmit={next} className="flex flex-col gap-4">
        <div className="flex flex-wrap gap-2">
          <Chip tone={config.keySet ? 'ok' : 'muted'}>
            {config.keySet ? t('master.pay.keySet') : t('master.pay.noKey')}
          </Chip>
          <Chip tone={config.webhook ? 'ok' : 'muted'}>
            {config.webhook ? t('master.pay.webhook') : t('master.pay.noWebhook')}
          </Chip>
          {config.webhook && (
            <Chip tone={config.disputes ? 'ok' : 'live'}>
              {config.disputes ? t('master.pay.disputesOn') : t('master.pay.disputesOff')}
            </Chip>
          )}
          <Chip tone={config.environment === 'PRODUCTION' ? 'live' : 'sky'}>
            {config.environment}
          </Chip>
        </div>
        <div className="flex flex-wrap items-center gap-6">
          <Segmented
            label={t('master.pay.env')}
            value={environment}
            options={[
              { value: 'SANDBOX', label: 'Sandbox' },
              { value: 'PRODUCTION', label: 'Production' },
            ]}
            onChange={setEnv}
          />
          <label className="flex items-center gap-2 text-[14px] font-semibold">
            <input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} />
            {t('master.pay.active')}
          </label>
        </div>
        <TextField
          label={t('master.pay.secret')}
          type="password"
          autoComplete="off"
          spellCheck={false}
          minLength={10}
          maxLength={500}
          hint={config.keySet ? t('master.pay.secretKeep') : undefined}
          value={secret}
          onChange={(e) => setSecret(e.target.value)}
        />
        <p className="text-[13px] break-all text-ink-3">
          {t('master.pay.webhookUrl', { url: webhookUrl })}
        </p>
        <div>
          <Button type="submit" variant="primary" icon="Lock" disabled={save.isPending}>
            {t('common.save')}
          </Button>
        </div>
        {error && !asking && <Notice tone="error">{error}</Notice>}
        {saved && <Notice tone="ok">{t('master.pay.saved')}</Notice>}
      </form>
      <ReauthDialog
        open={asking}
        busy={save.isPending}
        error={error}
        onConfirm={(r) => void confirm(r)}
        onClose={() => setAsking(false)}
      />
    </>
  );
}

export function BillingConfig() {
  const { t } = useI18n();
  const q = useBillingConfig();
  return (
    <Panel className="p-6">
      <h2 className="mb-1 text-lg font-bold">{t('master.pay.config')}</h2>
      <p className="mb-4 text-[13px] text-ink-3">{t('master.pay.configWhat')}</p>
      {q.data && <Form config={q.data.config} webhookUrl={q.data.webhookUrl} />}
    </Panel>
  );
}
