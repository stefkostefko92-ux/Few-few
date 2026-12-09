import { useState, type FormEvent } from 'react';
import { ApiError } from '@/api/client';
import { useCancelClosure, useClosure, useRequestClosure } from '@/api/contract';
import { useSession } from '@/app/session';
import { useI18n } from '@/i18n/I18n';
import type { MessageKey } from '@/i18n/it';
import { Button } from '@/ui/Button';
import { TextField } from '@/ui/Field';
import { Notice } from '@/ui/Page';

/**
 * Краят на договора (SPEC инв. 31; договорът, т. 6.3–6.4): собственикът го иска с името на фирмата, паролата и
 * кода; данните се трият след 60 дни, до тогава се отменя.
 */
const ERRORS: Record<string, MessageKey> = {
  CONFIRMATION_MISMATCH: 'closure.err.name',
  REAUTH_FAILED: 'closure.err.reauth',
  ALREADY_SCHEDULED: 'closure.err.already',
};

export function Closure() {
  const { t, tag } = useI18n();
  const me = useSession();
  const state = useClosure(true);
  const request = useRequestClosure();
  const cancel = useCancelClosure();
  const [name, setName] = useState('');
  const [password, setPassword] = useState('');
  const [totpCode, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      await request.mutateAsync({ confirmName: name.trim(), password, totpCode: totpCode.trim() });
      setPassword('');
      setCode('');
    } catch (err) {
      const key = err instanceof ApiError ? ERRORS[err.code] : undefined;
      setError(t(key ?? 'error.generic'));
    }
  }

  const scheduled = state.data?.scheduledFor;
  if (scheduled) {
    return (
      <div className="flex flex-col gap-3">
        <Notice tone="error">
          {t('closure.scheduled', { at: new Date(scheduled).toLocaleDateString(tag) })}
        </Notice>
        <div>
          <Button icon="History" disabled={cancel.isPending} onClick={() => cancel.mutate()}>
            {t('closure.cancel')}
          </Button>
        </div>
      </div>
    );
  }
  return (
    <form onSubmit={submit} className="flex flex-col gap-4">
      <p className="text-ink-2">{t('closure.lead')}</p>
      <div className="grid gap-4 md:grid-cols-3">
        <TextField
          label={t('closure.name', { name: me.company?.name ?? '' })}
          required
          autoComplete="off"
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        <TextField
          label={t('settings.currentPassword')}
          type="password"
          autoComplete="current-password"
          required
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
        <TextField
          label={t('totp.code')}
          inputMode="numeric"
          autoComplete="one-time-code"
          maxLength={6}
          required
          className="num"
          value={totpCode}
          onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
        />
      </div>
      {error && <Notice tone="error">{error}</Notice>}
      <div>
        <Button
          type="submit"
          variant="danger"
          icon="Delete"
          disabled={request.isPending || name.trim() !== (me.company?.name ?? '')}
        >
          {t('closure.request')}
        </Button>
      </div>
    </form>
  );
}
