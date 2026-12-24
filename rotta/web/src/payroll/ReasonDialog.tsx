import { useState, type FormEvent } from 'react';
import { useI18n } from '@/i18n/I18n';
import { Button } from '@/ui/Button';
import { Dialog } from '@/ui/Dialog';
import { TextArea } from '@/ui/Field';
import { Notice } from '@/ui/Page';

/** Действие с причина (анулиране, повторно отваряне): причината остава в записа и шофьорът я вижда — 3–300 знака. */
export function ReasonDialog({
  open,
  title,
  text,
  action,
  busy,
  error,
  onConfirm,
  onClose,
}: {
  open: boolean;
  title: string;
  text?: string;
  action: string;
  busy: boolean;
  error: string | null;
  onConfirm: (reason: string) => void;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const [reason, setReason] = useState('');
  const ok = reason.trim().length >= 3;
  const close = () => {
    setReason('');
    onClose();
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (ok) onConfirm(reason.trim());
  };
  return (
    <Dialog open={open} title={title} onClose={close} closeLabel={t('common.close')}>
      <form onSubmit={submit} className="flex flex-col gap-4">
        {text && <p className="text-ink-2">{text}</p>}
        <TextArea
          label={t('pay.reason')}
          hint={t('pay.reasonHint')}
          required
          minLength={3}
          maxLength={300}
          value={reason}
          onChange={(e) => setReason(e.target.value)}
        />
        {error && <Notice tone="error">{error}</Notice>}
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={close}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" variant="danger" disabled={!ok || busy}>
            {action}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
