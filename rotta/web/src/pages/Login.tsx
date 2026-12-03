import { useState, type FormEvent } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { ApiError, api } from '@/api/client';
import { LoginAnswer, Ok } from '@/api/schemas';
import { keys } from '@/api/queries';
import { LocaleSwitch, useI18n } from '@/i18n/I18n';
import type { MessageKey } from '@/i18n/it';
import { Button } from '@/ui/Button';
import { TextField } from '@/ui/Field';
import { Notice } from '@/ui/Page';
import { QrCanvas } from '@/ui/QrCanvas';

type Step = { kind: 'password' } | { kind: 'totp'; challenge: string; setupUri: string | null };

const ERRORS: Record<string, MessageKey> = {
  INVALID_CREDENTIALS: 'login.err.invalid',
  NO_OFFICE_ACCESS: 'login.err.noOffice',
  PASSWORD_CHANGE_REQUIRED: 'login.err.changePassword',
  RATE_LIMITED: 'login.err.rate',
  INVALID_CODE: 'totp.err',
  OFFLINE: 'error.offline',
};

/** Входът: имейл и парола, после TOTP за OWNER и ADMIN (SPEC инв. 6). Бисквитката е httpOnly — JS не я вижда. */
export function Login() {
  const { t } = useI18n();
  const qc = useQueryClient();
  const [step, setStep] = useState<Step>({ kind: 'password' });
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<MessageKey | null>(null);

  const fail = (e: unknown) =>
    setError(e instanceof ApiError ? (ERRORS[e.code] ?? 'error.generic') : 'error.generic');

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      if (step.kind === 'password') {
        const r = await api('POST', '/auth/login', LoginAnswer, { email: email.trim(), password });
        setPassword('');
        if (r.status === 'OK') await qc.invalidateQueries({ queryKey: keys.me });
        else
          setStep({
            kind: 'totp',
            challenge: r.challenge,
            setupUri: r.status === 'TOTP_SETUP' ? r.otpauthUri : null,
          });
      } else {
        await api('POST', '/auth/totp', Ok, { challenge: step.challenge, code: code.trim() });
        await qc.invalidateQueries({ queryKey: keys.me });
      }
    } catch (err) {
      fail(err);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="grid min-h-dvh place-items-center px-4 py-10">
      <form
        onSubmit={submit}
        className="w-full max-w-[420px] rounded-[28px] border border-line bg-panel p-8 shadow-panel"
      >
        <div className="mb-8 flex items-center gap-2">
          <span className="h-3 w-3 rounded-full bg-amber" />
          <span className="text-2xl font-extrabold tracking-tight">Rotta</span>
          <span className="ml-auto">
            <LocaleSwitch />
          </span>
        </div>
        {step.kind === 'password' ? (
          <>
            <h1 className="text-[26px] leading-tight font-extrabold">{t('login.title')}</h1>
            <p className="mt-1 mb-6 text-ink-2">{t('login.lead')}</p>
            <div className="flex flex-col gap-4">
              <TextField
                label={t('login.email')}
                type="email"
                autoComplete="username"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
              <TextField
                label={t('login.password')}
                type="password"
                autoComplete="current-password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </div>
          </>
        ) : (
          <>
            <h1 className="text-[26px] leading-tight font-extrabold">
              {step.setupUri ? t('totp.setupTitle') : t('totp.title')}
            </h1>
            <p className="mt-1 mb-6 text-ink-2">
              {step.setupUri ? t('totp.setupLead') : t('totp.lead')}
            </p>
            {step.setupUri && (
              <div className="mb-6 flex justify-center">
                <QrCanvas text={step.setupUri} label={t('totp.setupTitle')} />
              </div>
            )}
            <TextField
              label={t('totp.code')}
              inputMode="numeric"
              autoComplete="one-time-code"
              pattern="[0-9]{6}"
              maxLength={6}
              required
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
              className="num"
            />
          </>
        )}
        {error && (
          <div className="mt-4">
            <Notice tone="error">{t(error)}</Notice>
          </div>
        )}
        <Button type="submit" variant="primary" disabled={busy} className="mt-6 w-full" icon="Lock">
          {busy
            ? t('login.working')
            : step.kind === 'password'
              ? t('login.submit')
              : t('totp.submit')}
        </Button>
      </form>
    </div>
  );
}
