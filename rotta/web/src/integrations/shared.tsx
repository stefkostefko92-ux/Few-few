import { useState } from 'react';
import { ApiError } from '@/api/client';
import { errorKey } from '@/api/errors';
import { useCustomers } from '@/api/queries';
import { useI18n } from '@/i18n/I18n';
import type { MessageKey } from '@/i18n/it';
import { Button } from '@/ui/Button';
import { Dialog } from '@/ui/Dialog';
import { SelectField, TextField } from '@/ui/Field';
import { Notice } from '@/ui/Page';

/** Помощниците на „Integrazioni“ (SPEC инв. 104–105): грешките, повторният вход и тайната, показана веднъж. */

const CODES: Record<string, MessageKey> = {
  KEY_LIMIT: 'int.err.KEY_LIMIT',
  KEY_EXPIRY: 'int.err.KEY_EXPIRY',
  REVOKED: 'int.err.REVOKED',
  REAUTH_FAILED: 'int.err.REAUTH_FAILED',
  MODULE_OFF: 'int.err.MODULE_OFF',
  WEBHOOK_LIMIT: 'int.err.WEBHOOK_LIMIT',
  URL_HTTPS: 'int.err.URL_HTTPS',
  URL_CREDENTIALS: 'int.err.URL_CREDENTIALS',
  URL_PRIVATE: 'int.err.URL_PRIVATE',
  URL_INVALID: 'int.err.URL_INVALID',
  URL_TOO_LONG: 'int.err.URL_TOO_LONG',
  WEBHOOK_INACTIVE: 'int.err.WEBHOOK_INACTIVE',
  ALREADY_PENDING: 'int.err.ALREADY_PENDING',
};

export const intErrorKey = (e: unknown): MessageKey =>
  e instanceof ApiError ? (CODES[e.code] ?? errorKey(e)) : errorKey(e);

/** Хостът на адреса: в заглавия и потвърждения — заявката може да носи тайна на получателя. */
export function hostOf(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}

/** Адресът в списъка: без query и фрагмент — там често стои токен на получателя (виждат се при промяната). */
export function shownUrl(url: string): string {
  try {
    const u = new URL(url);
    return `${u.origin}${u.pathname}${u.search || u.hash ? '?…' : ''}`;
  } catch {
    return url;
  }
}

export interface ReauthState {
  password: string;
  totp: string;
}
export const emptyReauth: ReauthState = { password: '', totp: '' };
export const reauthBody = (r: ReauthState) => ({
  password: r.password,
  ...(r.totp.trim() ? { totpCode: r.totp.trim() } : {}),
});

/** Паролата и кодът от приложението за действие, което пренасочва данните. */
export function ReauthFields({
  value,
  onChange,
}: {
  value: ReauthState;
  onChange: (v: ReauthState) => void;
}) {
  const { t } = useI18n();
  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
      <TextField
        label={t('pay.set.password')}
        type="password"
        autoComplete="current-password"
        required
        maxLength={256}
        value={value.password}
        onChange={(e) => onChange({ ...value, password: e.target.value })}
      />
      <TextField
        label={t('pay.set.totp')}
        inputMode="numeric"
        autoComplete="one-time-code"
        maxLength={10}
        value={value.totp}
        onChange={(e) => onChange({ ...value, totp: e.target.value })}
      />
    </div>
  );
}

/**
 * Тайната (токенът на ключа или тайната за подписа) — само тук и само веднъж: при затваряне изчезва от
 * паметта на страницата, сървърът пази само хеша или шифъра.
 */
export function SecretOnce({
  secret,
  title,
  lead,
  onClose,
}: {
  secret: string | null;
  title: string;
  lead: string;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const [copied, setCopied] = useState<'ok' | 'failed' | null>(null);
  const close = () => {
    setCopied(null);
    onClose();
  };
  const copy = (text: string) => {
    const write = navigator.clipboard?.writeText(text);
    if (!write) return setCopied('failed');
    void write.then(
      () => setCopied('ok'),
      () => setCopied('failed'),
    );
  };
  return (
    <Dialog open={secret !== null} title={title} onClose={close} closeLabel={t('common.close')}>
      {secret && (
        <div className="flex flex-col gap-4">
          <p className="text-ink-2">{lead}</p>
          <div className="flex flex-wrap items-center gap-3 rounded-2xl bg-road p-4">
            <code
              className="num min-w-0 flex-1 text-[14px] font-semibold break-all select-all"
              data-testid="secret-once"
            >
              {secret}
            </code>
            <Button small icon="ContentCopy" onClick={() => copy(secret)}>
              {copied === 'ok' ? t('common.copied') : t('common.copy')}
            </Button>
          </div>
          {copied === 'failed' && <Notice tone="error">{t('common.copyFailed')}</Notice>}
          <div>
            <Button variant="primary" icon="Check" onClick={close}>
              {t('common.done')}
            </Button>
          </div>
        </div>
      )}
    </Dialog>
  );
}

/** Клиентът на нов ключ или адрес (инв. 104–105): празно — цялата фирма. Задава се само при създаване. */
export function CustomerScopeField({
  value,
  onChange,
}: {
  value: string;
  onChange: (id: string) => void;
}) {
  const { t } = useI18n();
  const customers = useCustomers();
  return (
    <SelectField
      label={t('int.customer')}
      hint={t('int.customer.hint')}
      value={value}
      onChange={(e) => onChange(e.target.value)}
    >
      <option value="">{t('int.customer.all')}</option>
      {(customers.data ?? []).map((c) => (
        <option key={c.id} value={c.id}>
          {c.name}
        </option>
      ))}
    </SelectField>
  );
}
