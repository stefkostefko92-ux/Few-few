import { useState } from 'react';
import { useDeliveries, useRetryDelivery, type Delivery, type Webhook } from '@/api/integrations';
import { useI18n } from '@/i18n/I18n';
import type { MessageKey } from '@/i18n/it';
import { COMPANY_TZ } from '@/lib/format';
import { Button } from '@/ui/Button';
import { Dialog } from '@/ui/Dialog';
import { Chip, Empty, Notice } from '@/ui/Page';
import { QueryState } from '@/ui/QueryState';
import { hostOf, intErrorKey } from './shared';

/**
 * Доставките на един адрес (SPEC инв. 105): последните 50 — вид на събитието, състояние, опити, грешката като
 * вид. Съдържанието не се показва и не идва от сървъра.
 */

const TONE = {
  PENDING: 'live',
  DELIVERED: 'ok',
  FAILED: 'danger',
  CANCELLED: 'muted',
} as const;

const EVENT_KEYS: Record<string, MessageKey> = {
  'trip.created': 'int.event.trip.created',
  'trip.status_changed': 'int.event.trip.status_changed',
  'stop.status_changed': 'int.event.stop.status_changed',
  'stop.delayed': 'int.event.stop.delayed',
  ping: 'int.event.ping',
};

const ERROR_KEYS: Record<string, MessageKey> = {
  TIMEOUT: 'int.del.err.TIMEOUT',
  DNS: 'int.del.err.DNS',
  BLOCKED_ADDRESS: 'int.del.err.BLOCKED_ADDRESS',
  TLS: 'int.del.err.TLS',
  CONNECTION: 'int.del.err.CONNECTION',
  SECRET: 'int.del.err.SECRET',
};

export function Deliveries({ hook, onClose }: { hook: Webhook | null; onClose: () => void }) {
  const { t, tag } = useI18n();
  const list = useDeliveries(hook?.id ?? null);
  const retry = useRetryDelivery(hook?.id ?? '');
  const [error, setError] = useState<string | null>(null);
  const when = (iso: string) =>
    new Date(iso).toLocaleString(tag, {
      dateStyle: 'short',
      timeStyle: 'short',
      timeZone: COMPANY_TZ,
    });
  const problem = (d: Delivery): string | null => {
    if (!d.lastError) return null;
    const http = /^HTTP_(\d{3})$/.exec(d.lastError);
    if (http) return t('int.del.err.HTTP', { code: http[1] ?? '' });
    const key = ERROR_KEYS[d.lastError];
    return key ? t(key) : d.lastError;
  };

  return (
    <Dialog
      open={hook !== null}
      wide
      title={hook ? t('int.del.title', { host: hostOf(hook.url) }) : ''}
      onClose={() => {
        setError(null);
        onClose();
      }}
      closeLabel={t('common.close')}
    >
      <p className="mb-4 text-[14px] text-ink-2">{t('int.del.lead')}</p>
      <QueryState query={list} />
      {error && <Notice tone="error">{error}</Notice>}
      {list.data?.length === 0 && <Empty icon="Send" text={t('int.del.empty')} />}
      {list.data && list.data.length > 0 && (
        <ul className="divide-y divide-line">
          {list.data.map((d) => {
            const event = EVENT_KEYS[d.eventType];
            const why = problem(d);
            return (
              <li key={d.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 py-2.5">
                <span className="num w-36 shrink-0 text-[13px] text-ink-2">
                  {when(d.createdAt)}
                </span>
                <span className="min-w-[160px] flex-1 text-[14px]">
                  <span className="font-semibold">{event ? t(event) : d.eventType}</span>
                  <span className="text-ink-3">
                    {' '}
                    · {t('int.del.attempts', { n: d.attempts })}
                    {why && ` · ${why}`}
                    {d.status === 'PENDING' &&
                      d.attempts > 0 &&
                      ` · ${t('int.del.next', { d: when(d.nextAttemptAt) })}`}
                  </span>
                </span>
                <Chip tone={TONE[d.status]}>{t(`int.del.status.${d.status}`)}</Chip>
                {(d.status === 'FAILED' || d.status === 'CANCELLED') && hook?.active && (
                  <Button
                    small
                    variant="ghost"
                    icon="Sync"
                    disabled={retry.isPending}
                    onClick={() => {
                      setError(null);
                      retry.mutate(d.id, { onError: (e) => setError(t(intErrorKey(e))) });
                    }}
                  >
                    {t('int.del.retry')}
                  </Button>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </Dialog>
  );
}
