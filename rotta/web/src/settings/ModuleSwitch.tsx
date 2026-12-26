import { useState, type FormEvent } from 'react';
import { useSession } from '@/app/session';
import { useI18n } from '@/i18n/I18n';
import type { MessageKey } from '@/i18n/it';
import { payErrorKey } from '@/payroll/format';
import { Button } from '@/ui/Button';
import { TextField } from '@/ui/Field';
import { Notice } from '@/ui/Page';

type Auth = { password: string; totpCode?: string };
type Done = { onSuccess: () => void; onError: (e: unknown) => void };
interface Mutation<V> {
  mutate: (v: V, o: Done) => void;
  isPending: boolean;
}

export interface ModuleTexts {
  enabled: MessageKey;
  intro: MessageKey;
  disableHint: MessageKey;
  enable: MessageKey;
  disable: MessageKey;
}

/**
 * Включването на модул с лични данни на работниците (Presenze — инв. 91, отсъствията — инв. 92): само OWNER, с
 * приемане на версията на договора, която ги описва (Приложение A), и с повторен вход. Изключването спира новите
 * записи; данните остават до срока си.
 */
export function ModuleSwitch({
  enabled,
  accepted,
  version,
  enable,
  disable,
  texts,
}: {
  enabled: boolean;
  accepted: string | null;
  version: string;
  enable: Mutation<Auth & { acceptContractVersion: string }>;
  disable: Mutation<Auth>;
  texts: ModuleTexts;
}) {
  const { t } = useI18n();
  const me = useSession();
  const owner = me.role === 'OWNER' && !me.support;
  const [accept, setAccept] = useState(false);
  const [password, setPassword] = useState('');
  const [totp, setTotp] = useState('');
  const [error, setError] = useState<MessageKey | null>(null);
  const busy = enable.isPending || disable.isPending;

  const done = () => {
    setPassword('');
    setTotp('');
    setAccept(false);
  };
  function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    const auth = { password, ...(totp.trim() ? { totpCode: totp.trim() } : {}) };
    const opts = { onSuccess: done, onError: (err: unknown) => setError(payErrorKey(err)) };
    if (enabled) disable.mutate(auth, opts);
    else enable.mutate({ acceptContractVersion: version, ...auth }, opts);
  }

  return (
    <div className="flex flex-col gap-3">
      {enabled ? (
        <Notice tone="ok">{t(texts.enabled, { v: accepted ?? version })}</Notice>
      ) : (
        <p className="text-ink-2">{t(texts.intro)}</p>
      )}
      {!owner ? (
        <p className="text-[13px] text-ink-3">{t('pay.set.onlyOwner')}</p>
      ) : (
        <form onSubmit={submit} className="grid max-w-xl grid-cols-1 gap-4 sm:grid-cols-2">
          {!enabled && (
            <div className="flex flex-col gap-2 sm:col-span-2">
              <label className="flex items-start gap-2 text-[14px]">
                <input
                  type="checkbox"
                  className="mt-1 h-4 w-4"
                  checked={accept}
                  onChange={(e) => setAccept(e.target.checked)}
                />
                <span>{t('pay.set.accept', { v: version })}</span>
              </label>
              <a
                href={`/legale/accordo-art28-${version}.pdf`}
                target="_blank"
                rel="noopener"
                className="ml-6 text-[13px] font-semibold text-sky-ink underline underline-offset-2"
              >
                {t('pay.set.readDpa')}
              </a>
              <a
                href={`/legale/condizioni-abbonamento-${version}.pdf`}
                target="_blank"
                rel="noopener"
                className="ml-6 text-[13px] font-semibold text-sky-ink underline underline-offset-2"
              >
                {t('pay.set.readConditions')}
              </a>
            </div>
          )}
          {enabled && (
            <p className="text-[13px] text-ink-3 sm:col-span-2">{t(texts.disableHint)}</p>
          )}
          <TextField
            label={t('pay.set.password')}
            type="password"
            autoComplete="current-password"
            required
            maxLength={256}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
          <TextField
            label={t('pay.set.totp')}
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={10}
            value={totp}
            onChange={(e) => setTotp(e.target.value)}
          />
          {error && (
            <div className="sm:col-span-2">
              <Notice tone="error">{t(error)}</Notice>
            </div>
          )}
          <div className="sm:col-span-2">
            {enabled ? (
              <Button type="submit" variant="danger" icon="Block" disabled={busy || !password}>
                {t(texts.disable)}
              </Button>
            ) : (
              <Button
                type="submit"
                variant="primary"
                icon="Check"
                disabled={busy || !password || !accept || !version}
              >
                {t(texts.enable)}
              </Button>
            )}
          </div>
        </form>
      )}
    </div>
  );
}
