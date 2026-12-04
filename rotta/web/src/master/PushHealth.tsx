import { useId } from 'react';
import { usePushHealth } from '@/api/master';
import { useI18n } from '@/i18n/I18n';
import type { MessageKey } from '@/i18n/it';
import { Button } from '@/ui/Button';
import { Notice } from '@/ui/Page';

/**
 * Дали сигналът стига до телефоните (SPEC инв. 63, 87): колко телефона са регистрирани, колко са получили
 * сигнал за 24 часа и защо е паднал последният. Без идентификатори — само броеве и кодът на FCM.
 */

/** Кодът на FCM → обяснение с думи. Непознат код се показва като е (само главни букви и „_“). */
function reasonOf(code: string): MessageKey {
  // INVALID_ARGUMENT може да е и грешка в съобщението: показва се с кода (сървър инв. 87).
  if (code === 'UNREGISTERED') return 'master.push.err.dead';
  if (code === 'SENDER_ID_MISMATCH') return 'master.push.err.sender';
  if (code === 'QUOTA_EXCEEDED') return 'master.push.err.quota';
  if (
    code === 'THIRD_PARTY_AUTH_ERROR' ||
    code === 'PERMISSION_DENIED' ||
    code === 'UNAUTHENTICATED' ||
    code.startsWith('OAUTH_')
  ) {
    return 'master.push.err.auth';
  }
  if (
    code === 'UNAVAILABLE' ||
    code === 'INTERNAL' ||
    code === 'NETWORK' ||
    code === 'SEND_FAILED' ||
    code.startsWith('HTTP_5')
  ) {
    return 'master.push.err.down';
  }
  return 'master.push.err.other';
}

function Stat({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded-2xl bg-road px-4 py-3">
      <dt className="text-[13px] text-ink-3">{label}</dt>
      <dd className="text-2xl font-bold tabular-nums">{value}</dd>
    </div>
  );
}

export function PushHealth() {
  const { t, tag } = useI18n();
  const health = usePushHealth();
  const titleId = useId();
  const h = health.data;
  return (
    <div role="region" aria-labelledby={titleId} className="mt-6 border-t border-line pt-5">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <h3 id={titleId} className="text-base font-bold">
          {t('master.push.title')}
        </h3>
        <Button icon="Sync" disabled={health.isFetching} onClick={() => void health.refetch()}>
          {t('master.push.refresh')}
        </Button>
      </div>
      {health.isError && <Notice>{t('master.push.unavailable')}</Notice>}
      {h && (
        <div className="flex flex-col gap-3">
          {!h.enabled && <Notice tone="error">{t('master.push.off')}</Notice>}
          {h.enabled && !h.appConfigured && <Notice tone="error">{t('master.push.noApp')}</Notice>}
          <dl className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <Stat label={t('master.push.active')} value={h.devices.active} />
            <Stat label={t('master.push.registered')} value={h.devices.withPush} />
            <Stat label={t('master.push.reached')} value={h.devices.okLast24h} />
          </dl>
          {h.lastError && (
            <Notice tone="error">
              {t('master.push.lastError', {
                reason: t(reasonOf(h.lastError.code)),
                code: h.lastError.code,
                at: new Date(h.lastError.at).toLocaleString(tag),
              })}
            </Notice>
          )}
        </div>
      )}
    </div>
  );
}
