import { useEffect, useState, type FormEvent } from 'react';
import type { Reauth } from '@/api/master';
import { useI18n } from '@/i18n/I18n';
import { Button } from '@/ui/Button';
import { Dialog } from '@/ui/Dialog';
import { TextField } from '@/ui/Field';
import { Notice } from '@/ui/Page';

/** Паролата и кодът от приложението преди всяка промяна в мастър панела (SPEC инв. 63). */
export function ReauthDialog({
  open,
  busy,
  error,
  onConfirm,
  onClose,
}: {
  open: boolean;
  busy: boolean;
  error: string | null;
  onConfirm: (r: Reauth) => void;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const [password, setPassword] = useState('');
  const [totpCode, setCode] = useState('');
  // The password does not stay in memory after the dialog closes (success or cancel).
  useEffect(() => {
    if (!open) {
      setPassword('');
      setCode('');
    }
  }, [open]);
  function submit(e: FormEvent) {
    e.preventDefault();
    onConfirm({ password, totpCode: totpCode.trim() });
    setCode('');
  }
  return (
    <Dialog open={open} title={t('master.reauth')} onClose={onClose} closeLabel={t('common.close')}>
      <form onSubmit={submit} className="flex flex-col gap-4">
        <p className="text-[14px] text-ink-2">{t('master.reauthText')}</p>
        <TextField
          label={t('settings.currentPassword')}
          type="password"
          autoComplete="current-password"
          required
          maxLength={256}
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
        <TextField
          label={t('totp.code')}
          inputMode="numeric"
          autoComplete="one-time-code"
          maxLength={6}
          required
          className="num"
          value={totpCode}
          onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
        />
        {error && <Notice tone="error">{error}</Notice>}
        <Button type="submit" variant="primary" icon="Lock" disabled={busy}>
          {t('master.confirm')}
        </Button>
      </form>
    </Dialog>
  );
}
