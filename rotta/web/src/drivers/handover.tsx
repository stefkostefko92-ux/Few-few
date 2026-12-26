import { useState } from 'react';
import type { TempAccount } from '@/api/schemas';
import { useI18n } from '@/i18n/I18n';
import { Button } from '@/ui/Button';
import { Dialog } from '@/ui/Dialog';
import { Notice } from '@/ui/Page';
import { QrCanvas } from '@/ui/QrCanvas';

/** Временната парола — показва се веднъж, никога по имейл (SPEC инв. 39). Затварянето я забравя. */
export function TempPasswordDialog({
  account,
  onClose,
}: {
  account: TempAccount | null;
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
    <Dialog
      open={account !== null}
      title={t('drivers.tempTitle')}
      onClose={close}
      closeLabel={t('common.close')}
    >
      {account && (
        <div className="flex flex-col gap-4">
          <p className="text-ink-2">{t('drivers.tempLead')}</p>
          <p className="text-[14px] text-ink-2">{account.email}</p>
          <div className="flex items-center gap-3 rounded-2xl bg-road p-4">
            <code
              className="num flex-1 text-[24px] font-bold tracking-wider select-all"
              data-testid="temp-password"
            >
              {account.tempPassword}
            </code>
            <Button small icon="ContentCopy" onClick={() => copy(account.tempPassword)}>
              {copied === 'ok' ? t('common.copied') : t('common.copy')}
            </Button>
          </div>
          {copied === 'failed' && <Notice tone="error">{t('drivers.copyFailed')}</Notice>}
          <div className="flex justify-end">
            <Button variant="primary" onClick={close}>
              {t('common.done')}
            </Button>
          </div>
        </div>
      )}
    </Dialog>
  );
}

/** QR за активиране на телефона: `rotta1:<id>.<secret>`, 15 мин, веднъж (SPEC инв. 8). */
export function QrDialog({
  code,
  name,
  onClose,
}: {
  code: string | null;
  name: string;
  onClose: () => void;
}) {
  const { t } = useI18n();
  return (
    <Dialog
      open={code !== null}
      title={t('drivers.qrTitle', { name })}
      onClose={onClose}
      closeLabel={t('common.close')}
    >
      {code && (
        <div className="flex flex-col items-center gap-4 text-center">
          <p className="text-ink-2">{t('drivers.qrLead')}</p>
          <div className="rounded-3xl bg-white p-3">
            <QrCanvas text={`rotta1:${code}`} label={t('drivers.qrTitle', { name })} size={260} />
          </div>
        </div>
      )}
    </Dialog>
  );
}
