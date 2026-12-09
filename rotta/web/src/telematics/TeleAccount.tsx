import { useState } from 'react';
import { useRemoveTeleAccount, type TeleAccount as Account } from '@/api/telematics';
import { useI18n } from '@/i18n/I18n';
import { instantDate } from '@/sdi/shared';
import { Button } from '@/ui/Button';
import { Confirm } from '@/ui/Confirm';
import { Notice } from '@/ui/Page';
import { TeleAccountForm } from './TeleAccountForm';
import { PROVIDER_NAME, teleErrorKey } from './shared';

/**
 * Акаунтът при доставчика (SPEC инв. 109): състоянието се вижда от ADMIN+, данните за вход записва и маха само
 * OWNER. Спряно четене (отказани данни) казва защо; махането не иска парола — посоката е на сигурността.
 */
export function TeleAccount({ account, owner }: { account: Account | null; owner: boolean }) {
  const { t, tag } = useI18n();
  const remove = useRemoveTeleAccount();
  const [saved, setSaved] = useState(false);
  const [confirm, setConfirm] = useState(false);

  return (
    <div className="flex flex-col gap-3">
      <h3 className="font-bold">{t('tele.account.title')}</h3>
      {account ? (
        <div className="flex flex-wrap items-center gap-3">
          <div className="min-w-0 flex-1 text-ink-2">
            <p>
              {t('tele.account.current', {
                provider: PROVIDER_NAME[account.provider],
                label: account.label,
                username: account.username,
                date: instantDate(account.setAt, tag),
              })}
            </p>
            {account.lastOkAt && (
              <p className="text-[13px] text-ink-3">
                {t('tele.account.lastOk', { date: instantDate(account.lastOkAt, tag) })}
              </p>
            )}
          </div>
          {owner && (
            <Button
              small
              variant="ghost"
              icon="Delete"
              onClick={() => {
                remove.reset();
                setConfirm(true);
              }}
            >
              {t('tele.account.remove')}
            </Button>
          )}
        </div>
      ) : (
        <p className="text-ink-2">{t('tele.account.none')}</p>
      )}
      {account?.pausedAt ? (
        <Notice tone="error">{t('tele.account.paused')}</Notice>
      ) : (
        account?.lastError && (
          <Notice tone="error">{t(`tele.account.err.${account.lastError}`)}</Notice>
        )
      )}
      {saved && <Notice tone="ok">{t('tele.account.saved')}</Notice>}
      {owner ? (
        <TeleAccountForm replace={account !== null} onSaved={() => setSaved(true)} />
      ) : (
        <Notice>{t('tele.account.ownerOnly')}</Notice>
      )}
      <Confirm
        open={confirm}
        title={t('tele.account.removeTitle')}
        text={t('tele.account.removeText')}
        action={t('tele.account.remove')}
        cancel={t('common.cancel')}
        close={t('common.close')}
        busy={remove.isPending}
        error={remove.error ? t(teleErrorKey(remove.error)) : null}
        onConfirm={() =>
          remove.mutate(undefined, {
            onSuccess: () => {
              setSaved(false);
              setConfirm(false);
            },
          })
        }
        onClose={() => setConfirm(false)}
      />
    </div>
  );
}
