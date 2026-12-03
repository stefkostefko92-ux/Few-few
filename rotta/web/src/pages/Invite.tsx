import { useEffect, useState, type FormEvent } from 'react';
import { z } from 'zod';
import { Terms } from '@/api/billing';
import { api, ApiError } from '@/api/client';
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
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);
  const [accepted, setAccepted] = useState(false);
  useEffect(() => {
    api('GET', `/invite/${encodeURIComponent(token)}`, Info)
      .then(setInfo)
      .catch((e: unknown) =>
        setFatal(ERR[e instanceof ApiError ? e.code : ''] ?? 'invite.err.NOT_FOUND'),
      );
  }, [token]);
  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    if (password !== repeat) return setError(t('invite.mismatch'));
    setBusy(true);
    try {
      await api('POST', `/invite/${encodeURIComponent(token)}`, z.object({ ok: z.literal(true) }), {
        password,
        ...(info?.terms ? { termsVersion: info.terms.version } : {}),
      });
      setDone(true);
    } catch (err) {
      const code = err instanceof ApiError ? err.code : '';
      setError(t(ERR[code] ?? 'invite.weak'));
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
        {info && !done && (
          <form onSubmit={submit} className="flex flex-col gap-4">
            <p className="text-ink-2">{t('invite.lead', { company: info.company })}</p>
            <p className="text-[14px] font-semibold">{info.email}</p>
            <TextField
              label={t('invite.password')}
              type="password"
              autoComplete="new-password"
              minLength={12}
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
              value={repeat}
              onChange={(e) => setRepeat(e.target.value)}
            />
            {info.terms && (
              <TermsCheck terms={info.terms} checked={accepted} onChange={setAccepted} />
            )}
            {error && <Notice tone="error">{error}</Notice>}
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
