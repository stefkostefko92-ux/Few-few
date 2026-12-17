import { useState, type FormEvent } from 'react';
import { useRemoveSdiKey, useSetSdiKey, type SdiAccount } from '@/api/sdi';
import { useI18n } from '@/i18n/I18n';
import type { MessageKey } from '@/i18n/it';
import { ReauthFields, emptyReauth, reauthBody } from '@/integrations/shared';
import { Button } from '@/ui/Button';
import { Confirm } from '@/ui/Confirm';
import { TextField } from '@/ui/Field';
import { Notice } from '@/ui/Page';
import { SDI_KEY_RE, instantDate, sdiErrorKey } from './shared';

/**
 * Ключът на Invoicetronic (SPEC инв. 106): записва го ADMIN+ с повторен вход при включен модул, сървърът го
 * проверява и пази шифрован — обратно идват само средата и последните 4 знака. Махането не иска парола.
 */
export function SdiKey({
  account,
  canSet,
  canRemove,
}: {
  account: SdiAccount | null;
  canSet: boolean;
  canRemove: boolean;
}) {
  const { t, tag } = useI18n();
  const set = useSetSdiKey();
  const remove = useRemoveSdiKey();
  const [key, setKey] = useState('');
  const [auth, setAuth] = useState(emptyReauth);
  const [error, setError] = useState<MessageKey | null>(null);
  const [saved, setSaved] = useState(false);
  const [confirm, setConfirm] = useState(false);

  function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setSaved(false);
    const value = key.trim();
    if (!SDI_KEY_RE.test(value)) return setError('sdi.err.SDI_KEY_FORMAT');
    set.mutate(
      { key: value, ...reauthBody(auth) },
      {
        onSuccess: () => {
          setKey('');
          setAuth(emptyReauth);
          setSaved(true);
        },
        onError: (err) => setError(sdiErrorKey(err)),
      },
    );
  }

  return (
    <div className="flex flex-col gap-3">
      <h3 className="font-bold">{t('sdi.key.title')}</h3>
      {account ? (
        <div className="flex flex-wrap items-center gap-3">
          <p className="min-w-0 flex-1 text-ink-2">
            {t('sdi.key.current', {
              mode: t(`sdi.mode.${account.mode}`),
              last4: account.last4,
              date: instantDate(account.setAt, tag),
            })}
          </p>
          {canRemove && (
            <Button
              small
              variant="ghost"
              icon="Delete"
              onClick={() => {
                remove.reset();
                setConfirm(true);
              }}
            >
              {t('sdi.key.remove')}
            </Button>
          )}
        </div>
      ) : (
        <p className="text-ink-2">{t('sdi.key.none')}</p>
      )}
      {account?.mode === 'TEST' && <Notice>{t('sdi.key.sandbox')}</Notice>}
      {saved && <Notice tone="ok">{t('sdi.key.saved')}</Notice>}
      {canSet && (
        <form onSubmit={submit} className="flex max-w-xl flex-col gap-4">
          <TextField
            label={t('sdi.key.label')}
            hint={t('sdi.key.hint')}
            type="password"
            autoComplete="off"
            spellCheck={false}
            required
            maxLength={256}
            value={key}
            onChange={(e) => setKey(e.target.value)}
          />
          <ReauthFields value={auth} onChange={setAuth} />
          {error && <Notice tone="error">{t(error)}</Notice>}
          <div>
            <Button
              type="submit"
              variant="primary"
              icon="Key"
              disabled={set.isPending || !key.trim() || !auth.password}
            >
              {t(account ? 'sdi.key.replace' : 'sdi.key.save')}
            </Button>
          </div>
        </form>
      )}
      <Confirm
        open={confirm}
        title={t('sdi.key.removeTitle')}
        text={t('sdi.key.removeText')}
        action={t('sdi.key.remove')}
        cancel={t('common.cancel')}
        close={t('common.close')}
        busy={remove.isPending}
        error={remove.error ? t(sdiErrorKey(remove.error)) : null}
        onConfirm={() => remove.mutate(undefined, { onSuccess: () => setConfirm(false) })}
        onClose={() => setConfirm(false)}
      />
    </div>
  );
}
