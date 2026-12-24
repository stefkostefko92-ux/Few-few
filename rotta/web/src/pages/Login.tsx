import { useState, type FormEvent } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { ApiError, api } from '@/api/client';
import { errorKey } from '@/api/errors';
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

/** The `secret` of an otpauth URI in groups of four, for an app that cannot scan (RFC 6238 key, base32). */
export function manualKey(uri: string): string | null {
  try {
    const secret = new URL(uri).searchParams.get('secret');
    return secret ? (secret.match(/.{1,4}/g) ?? []).join(' ') : null;
  } catch {
    return null;
  }
}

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
    setError((e instanceof ApiError ? ERRORS[e.code] : undefined) ?? errorKey(e));
  // A challenge expires; the way out is a new login, not a reload.
  const back = () => {
    setStep({ kind: 'password' });
    setCode('');
    setError(null);
  };
  const key = step.kind === 'totp' && step.setupUri ? manualKey(step.setupUri) : null;

  /** Нищо от предишната сесия (друг потребител, друга фирма) не остава в кеша; после се чете новата. */
  async function signedIn() {
    qc.removeQueries({ predicate: (q) => q.queryKey[0] !== keys.me[0] });
    await qc.invalidateQueries({ queryKey: keys.me });
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      if (step.kind === 'password') {
        const r = await api('POST', '/auth/login', LoginAnswer, { email: email.trim(), password });
        setPassword('');
        if (r.status === 'OK') await signedIn();
        else
          setStep({
            kind: 'totp',
            challenge: r.challenge,
            setupUri: r.status === 'TOTP_SETUP' ? r.otpauthUri : null,
          });
      } else {
        await api('POST', '/auth/totp', Ok, { challenge: step.challenge, code: code.trim() });
        await signedIn();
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
                maxLength={254}
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
              <TextField
                label={t('login.password')}
                type="password"
                autoComplete="current-password"
                required
                maxLength={256}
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
              <div className="mb-6 flex flex-col items-center gap-3">
                <QrCanvas text={step.setupUri} label={t('totp.setupTitle')} />
                {key && (
                  <p className="text-center text-[13px] text-ink-2">
                    {t('totp.manualKey')}
                    <code className="num mt-1 block text-[15px] font-semibold tracking-wider text-ink select-all">
                      {key}
                    </code>
                  </p>
                )}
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
        {step.kind === 'totp' && (
          <Button variant="ghost" onClick={back} className="mt-2 w-full" icon="ArrowBack">
            {t('totp.back')}
          </Button>
        )}
      </form>
    </div>
  );
}
