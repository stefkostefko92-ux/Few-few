import { useEffect, useState, type FormEvent } from 'react';
import { z } from 'zod';
import { Terms } from '@/api/billing';
import { api, ApiError } from '@/api/client';
import { errorKey } from '@/api/errors';
import { TermsCheck } from '@/billing/TermsCheck';
import { LocaleSwitch, useI18n } from '@/i18n/I18n';
import type { MessageKey } from '@/i18n/it';
import { Button } from '@/ui/Button';
import { TextField } from '@/ui/Field';
import { Notice, Panel } from '@/ui/Page';

/** Поканата за собственика на нова фирма (SPEC инв. 65): паролата, после обичаен вход с TOTP. */

const Info = z.object({ company: z.string(), email: z.string(), terms: Terms.nullable() });
const ERR: Record<string, MessageKey> = {
  INVITE_USED: 'invite.err.INVITE_USED',
  INVITE_EXPIRED: 'invite.err.INVITE_EXPIRED',
  NOT_FOUND: 'invite.err.NOT_FOUND',
  TERMS_CHANGED: 'bill.err.TERMS_CHANGED',
};

export function InvitePage({ token }: { token: string }) {
  const { t } = useI18n();
  const [info, setInfo] = useState<z.infer<typeof Info> | null>(null);
  const [fatal, setFatal] = useState<MessageKey | null>(null);
  const [password, setPassword] = useState('');
  const [repeat, setRepeat] = useState('');
  const [error, setError] = useState<MessageKey | null>(null);
  // A failed read that is not „invalid invite“ (offline, too many tries) can be asked again.
  const [attempt, setAttempt] = useState(0);
  const [retry, setRetry] = useState(false);
  const [tried, setTried] = useState(false);
  // Said at the field as soon as the repeat is as long as the password, or after a try.
  const mismatch =
    repeat !== password && (tried || (repeat.length > 0 && repeat.length >= password.length));
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);
  const [accepted, setAccepted] = useState(false);
  useEffect(() => {
    setFatal(null);
    setRetry(false);
    api('GET', `/invite/${encodeURIComponent(token)}`, Info)
      .then(setInfo)
      .catch((e: unknown) => {
        const known = e instanceof ApiError ? ERR[e.code] : undefined;
        const invalid = e instanceof ApiError && e.status === 404;
        setFatal(known ?? (invalid ? 'invite.err.NOT_FOUND' : errorKey(e)));
        setRetry(!known && !invalid);
      });
  }, [token, attempt]);
  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setTried(true);
    if (password !== repeat) return;
    setBusy(true);
    try {
      await api('POST', `/invite/${encodeURIComponent(token)}`, z.object({ ok: z.literal(true) }), {
        password,
        ...(info?.terms ? { termsVersion: info.terms.version } : {}),
      });
      setDone(true);
    } catch (err) {
      const known = err instanceof ApiError ? ERR[err.code] : undefined;
      const weak = err instanceof ApiError && err.code === 'VALIDATION' ? 'invite.weak' : undefined;
      setError(known ?? weak ?? errorKey(err));
    } finally {
      setBusy(false);
    }
  }
  return (
    <main className="grid min-h-dvh place-items-center bg-road px-4 py-10">
      <Panel className="w-full max-w-md p-8">
        <div className="mb-1 flex items-center">
          <h1 className="text-2xl font-extrabold">Rotta</h1>
          <span className="ml-auto">
            <LocaleSwitch />
          </span>
        </div>
        {fatal && <Notice tone="error">{t(fatal)}</Notice>}
        {fatal && retry && (
          <Button className="mt-4" onClick={() => setAttempt((n) => n + 1)}>
            {t('common.retry')}
          </Button>
        )}
        {!info && !fatal && (
          <p role="status" className="text-ink-3">
            {t('common.loading')}
          </p>
        )}
        {info && !done && (
          <form onSubmit={submit} className="flex flex-col gap-4">
            <p className="text-ink-2">{t('invite.lead', { company: info.company })}</p>
            <p className="text-[14px] font-semibold">{info.email}</p>
            <TextField
              label={t('invite.password')}
              type="password"
              autoComplete="new-password"
              minLength={12}
              maxLength={256}
              required
              hint={t('invite.rules')}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
            <TextField
              label={t('invite.repeat')}
              type="password"
              autoComplete="new-password"
              required
              maxLength={256}
              error={mismatch ? t('invite.mismatch') : null}
              value={repeat}
              onChange={(e) => setRepeat(e.target.value)}
            />
            {info.terms && (
              <TermsCheck terms={info.terms} checked={accepted} onChange={setAccepted} />
            )}
            {error && <Notice tone="error">{t(error)}</Notice>}
            <Button
              type="submit"
              variant="primary"
              icon="Lock"
              disabled={busy || password.length < 12 || (info.terms !== null && !accepted)}
            >
              {t('invite.save')}
            </Button>
          </form>
        )}
        {done && (
          <div className="flex flex-col gap-4">
            <Notice tone="ok">{t('invite.done')}</Notice>
            <Button variant="primary" onClick={() => window.location.assign('/')}>
              {t('invite.toLogin')}
            </Button>
          </div>
        )}
      </Panel>
    </main>
  );
}
