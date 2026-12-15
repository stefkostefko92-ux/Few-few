import { useEffect, useState, type FormEvent } from 'react';
import { ApiError } from '@/api/client';
import { useReadReceipts, useSaveReadReceipts, type ReadReceiptsView } from '@/api/read-receipts';
import { useSession } from '@/app/session';
import { useI18n } from '@/i18n/I18n';
import type { MessageKey } from '@/i18n/it';
import { todayIso } from '@/lib/format';
import { Button } from '@/ui/Button';
import { TextField } from '@/ui/Field';
import { Notice } from '@/ui/Page';

/**
 * „Letta“ на фирмата (SPEC инв. 86): изключена по подразбиране. OWNER я включва с датата, на която шофьорите са
 * получили информацията, и с повторна парола и код; изключването трие всички прочитания.
 */
const ERRORS: Record<string, MessageKey> = {
  NOTICE_DATE_FUTURE: 'reads.err.NOTICE_DATE_FUTURE',
  NOTICE_DATE_REQUIRED: 'reads.err.NOTICE_DATE_REQUIRED',
  REAUTH_FAILED: 'reads.err.REAUTH_FAILED',
};

function State({ view }: { view: ReadReceiptsView }) {
  const { t, tag } = useI18n();
  if (!view.enabled || !view.noticeDate) return <p className="font-semibold">{t('reads.off')}</p>;
  const date = new Date(`${view.noticeDate}T12:00:00Z`).toLocaleDateString(tag);
  return <p className="font-semibold">{t('reads.on', { date })}</p>;
}

function Editor({ view }: { view: ReadReceiptsView }) {
  const { t } = useI18n();
  const save = useSaveReadReceipts();
  const [enabled, setEnabled] = useState(view.enabled);
  const [noticeDate, setNoticeDate] = useState(view.noticeDate ?? '');
  const [password, setPassword] = useState('');
  const [totpCode, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    setEnabled(view.enabled);
    setNoticeDate(view.noticeDate ?? '');
  }, [view]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      await save.mutateAsync({
        enabled,
        ...(enabled ? { noticeDate } : {}),
        password,
        totpCode: totpCode.trim(),
      });
      setPassword('');
      setCode('');
    } catch (err) {
      const key = err instanceof ApiError ? ERRORS[err.code] : undefined;
      setError(t(key ?? 'error.generic'));
    }
  }

  return (
    <form onSubmit={submit} className="mt-4 flex flex-col gap-4">
      <label className="flex min-h-11 items-center gap-2 text-[14px] font-semibold">
        <input
          type="checkbox"
          className="h-5 w-5 accent-[var(--sky-ink)]"
          checked={enabled}
          onChange={(e) => setEnabled(e.target.checked)}
        />
        {t('reads.enable')}
      </label>
      {enabled ? (
        <div className="max-w-xs">
          <TextField
            label={t('reads.noticeDate')}
            type="date"
            required
            max={todayIso()}
            value={noticeDate}
            onChange={(e) => setNoticeDate(e.target.value)}
          />
          <p className="mt-1 text-[13px] text-ink-3">{t('reads.noticeHint')}</p>
        </div>
      ) : (
        view.enabled && <Notice tone="info">{t('reads.offNote')}</Notice>
      )}
      <div className="grid max-w-xl gap-4 sm:grid-cols-2">
        <TextField
          label={t('settings.currentPassword')}
          type="password"
          autoComplete="current-password"
          required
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
      </div>
      {error && <Notice tone="error">{error}</Notice>}
      <div>
        <Button
          type="submit"
          icon="Check"
          disabled={save.isPending || (enabled === view.enabled && !enabled)}
        >
          {t('reads.save')}
        </Button>
      </div>
    </form>
  );
}

export function ReadReceipts() {
  const { t } = useI18n();
  const me = useSession();
  const view = useReadReceipts();
  const owner = me.role === 'OWNER' && !me.support;
  if (!view.data) return null;
  return (
    <div>
      <p className="max-w-3xl text-ink-2">{t('reads.about')}</p>
      <div className="mt-3">
        <State view={view.data} />
      </div>
      {owner ? (
        <Editor view={view.data} />
      ) : (
        <p className="mt-2 text-[13px] text-ink-3">{t('reads.ownerOnly')}</p>
      )}
    </div>
  );
}
