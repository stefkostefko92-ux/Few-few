import { useState, type FormEvent } from 'react';
import { ApiError } from '@/api/client';
import type { Terms } from '@/api/billing';
import { useBillingConfig, useSaveTerms } from '@/api/master-billing';
import type { Reauth } from '@/api/master';
import { useI18n } from '@/i18n/I18n';
import { Button } from '@/ui/Button';
import { TextField } from '@/ui/Field';
import { Notice, Panel } from '@/ui/Page';
import { ReauthDialog } from './Reauth';

/**
 * Условията и договорът по чл. 28 GDPR (SPEC инв. 66): версията и публичните адреси. Собственикът ги приема при
 * поканата и при всяко плащане; в Production без тях не се продава. Нова версия = ново приемане.
 */
function Form({ terms, builtIn }: { terms: Terms | null; builtIn: Terms }) {
  const { t } = useI18n();
  const save = useSaveTerms();
  const [version, setVersion] = useState(terms?.version ?? '');
  const [conditionsUrl, setConditions] = useState(terms?.conditionsUrl ?? '');
  const [dpaUrl, setDpa] = useState(terms?.dpaUrl ?? '');
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  function next(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setAsking(true);
  }
  async function confirm(r: Reauth) {
    try {
      await save.mutateAsync({
        version: version.trim(),
        conditionsUrl: conditionsUrl.trim(),
        dpaUrl: dpaUrl.trim(),
        ...r,
      });
      setAsking(false);
    } catch (err) {
      const code = err instanceof ApiError ? err.code : null;
      if (code !== 'REAUTH_FAILED') setAsking(false);
      setError(
        t(
          code === 'REAUTH_FAILED'
            ? 'master.err.REAUTH_FAILED'
            : code === 'NOTICE_REQUIRED'
              ? 'notice.e.NOTICE_REQUIRED'
              : 'error.validation',
        ),
      );
    }
  }
  return (
    <>
      <form onSubmit={next} className="grid grid-cols-1 gap-4 md:grid-cols-4">
        <TextField
          label={t('master.pay.termsVersion')}
          required
          pattern="[A-Za-z0-9._\-]{1,40}"
          placeholder="2026-12"
          className="num"
          value={version}
          onChange={(e) => setVersion(e.target.value)}
        />
        <TextField
          label={t('master.pay.termsUrl')}
          type="url"
          required
          pattern="https://.*"
          className="md:col-span-3"
          value={conditionsUrl}
          onChange={(e) => setConditions(e.target.value)}
        />
        <TextField
          label={t('master.pay.dpaUrl')}
          type="url"
          required
          pattern="https://.*"
          className="md:col-span-3"
          value={dpaUrl}
          onChange={(e) => setDpa(e.target.value)}
        />
        <div className="flex flex-wrap items-end gap-2 md:col-span-4">
          <Button
            icon="Description"
            onClick={() => {
              setVersion(builtIn.version);
              setConditions(builtIn.conditionsUrl);
              setDpa(builtIn.dpaUrl);
            }}
          >
            {t('contract.useBuiltIn', { version: builtIn.version })}
          </Button>
          <Button type="submit" variant="primary" icon="Lock" disabled={save.isPending}>
            {t('common.save')}
          </Button>
        </div>
        {error && !asking && (
          <div className="md:col-span-4">
            <Notice tone="error">{error}</Notice>
          </div>
        )}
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

export function TermsConfig() {
  const { t } = useI18n();
  const q = useBillingConfig();
  const terms = q.data?.terms ?? null;
  return (
    <Panel className="p-6">
      <h2 className="mb-1 text-lg font-bold">{t('master.pay.terms')}</h2>
      <p className="mb-4 text-[13px] text-ink-3">{t('master.pay.termsWhat')}</p>
      <div className="mb-4">
        {terms ? (
          <Notice tone="ok">{t('master.pay.termsNow', { version: terms.version })}</Notice>
        ) : (
          <Notice tone="error">{t('master.pay.noTerms')}</Notice>
        )}
      </div>
      {q.data && (
        <Form key={terms?.version ?? 'none'} terms={terms} builtIn={q.data.builtInTerms} />
      )}
    </Panel>
  );
}
