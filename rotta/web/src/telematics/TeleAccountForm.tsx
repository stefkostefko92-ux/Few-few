import { useState, type FormEvent } from 'react';
import { PROVIDERS, useSetTeleAccount, type AccountInput, type Provider } from '@/api/telematics';
import { useI18n } from '@/i18n/I18n';
import type { MessageKey } from '@/i18n/it';
import { ReauthFields, emptyReauth, reauthBody, type ReauthState } from '@/integrations/shared';
import { Button } from '@/ui/Button';
import { SelectField, TextField } from '@/ui/Field';
import { Notice } from '@/ui/Page';
import { PROVIDER_NAME, teleErrorKey } from './shared';

/**
 * Данните за вход при доставчика (SPEC инв. 109): записва ги само OWNER с повторен вход; сървърът ги проверява с
 * едно четене на уредите и ги пази шифровани — обратно идват само доставчикът, акаунтът и потребителят.
 * Паролата при доставчика и паролата за повторния вход са отделни полета.
 */
const EMPTY = { account: '', database: '', username: '', password: '', apiKey: '' };

function bodyOf(provider: Provider, f: typeof EMPTY, auth: ReauthState): AccountInput {
  const username = f.username.trim();
  const reauth = reauthBody(auth);
  return provider === 'WEBFLEET'
    ? {
        provider,
        login: {
          account: f.account.trim(),
          username,
          password: f.password,
          apiKey: f.apiKey.trim(),
        },
        ...reauth,
      }
    : {
        provider,
        login: { database: f.database.trim(), username, password: f.password },
        ...reauth,
      };
}

export function TeleAccountForm({ replace, onSaved }: { replace: boolean; onSaved: () => void }) {
  const { t } = useI18n();
  const save = useSetTeleAccount();
  const [provider, setProvider] = useState<Provider>('WEBFLEET');
  const [f, setF] = useState(EMPTY);
  const [auth, setAuth] = useState(emptyReauth);
  const [error, setError] = useState<MessageKey | null>(null);
  const set = (k: keyof typeof EMPTY, v: string) => setF((x) => ({ ...x, [k]: v }));
  const webfleet = provider === 'WEBFLEET';

  function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    save.mutate(bodyOf(provider, f, auth), {
      onSuccess: () => {
        setF(EMPTY);
        setAuth(emptyReauth);
        onSaved();
      },
      onError: (err) => setError(teleErrorKey(err)),
    });
  }

  const field = (k: keyof typeof EMPTY, label: MessageKey, secret = false) => (
    <TextField
      label={t(label)}
      required
      maxLength={secret ? 256 : 120}
      type={secret ? 'password' : 'text'}
      autoComplete="off"
      spellCheck={false}
      value={f[k]}
      onChange={(e) => set(k, e.target.value)}
    />
  );

  return (
    <form
      onSubmit={submit}
      aria-label={t('tele.account.title')}
      className="flex max-w-xl flex-col gap-4"
    >
      <SelectField
        label={t('tele.provider')}
        value={provider}
        onChange={(e) => setProvider(e.target.value as Provider)}
      >
        {PROVIDERS.map((p) => (
          <option key={p} value={p}>
            {PROVIDER_NAME[p]}
          </option>
        ))}
      </SelectField>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        {webfleet ? field('account', 'tele.f.account') : field('database', 'tele.f.database')}
        {field('username', 'tele.f.username')}
        {field('password', 'tele.f.password', true)}
        {webfleet && field('apiKey', 'tele.f.apiKey', true)}
      </div>
      <p className="text-[13px] text-ink-3">{t('tele.f.hint')}</p>
      <ReauthFields value={auth} onChange={setAuth} />
      {error && <Notice tone="error">{t(error)}</Notice>}
      <div>
        <Button
          type="submit"
          variant="primary"
          icon="Key"
          disabled={save.isPending || !f.password || !auth.password}
        >
          {t(replace ? 'tele.account.replace' : 'tele.account.save')}
        </Button>
      </div>
    </form>
  );
}
