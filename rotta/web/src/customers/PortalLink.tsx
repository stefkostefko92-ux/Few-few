import { useState } from 'react';
import { useCreatePortalLink, usePortalLink, useRevokePortalLink } from '@/api/portal';
import { useI18n } from '@/i18n/I18n';
import { Button } from '@/ui/Button';
import { Dialog } from '@/ui/Dialog';
import { Notice } from '@/ui/Page';

/** Тайният линк на клиента към портала (SPEC инв. 73): адресът се вижда само веднъж, при създаването. */
export function PortalLink({
  customer,
  onClose,
}: {
  customer: { id: string; name: string };
  onClose: () => void;
}) {
  const { t, tag } = useI18n();
  const state = usePortalLink(customer.id);
  const create = useCreatePortalLink(customer.id);
  const revoke = useRevokePortalLink(customer.id);
  const [url, setUrl] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const day = (iso: string) => new Date(iso).toLocaleDateString(tag);

  return (
    <Dialog
      open
      title={t('portal.title', { name: customer.name })}
      onClose={onClose}
      closeLabel={t('common.close')}
    >
      <div className="flex flex-col gap-4">
        <p className="text-[14px] text-ink-2">{t('portal.lead')}</p>
        {state.data ? (
          <p className="text-[14px]">
            {t('portal.active', { until: day(state.data.expiresAt) })}
            {state.data.lastUsedAt &&
              ` ${t('portal.lastUsed', { at: day(state.data.lastUsedAt) })}`}
          </p>
        ) : (
          state.isSuccess && <p className="text-[14px] text-ink-3">{t('portal.none')}</p>
        )}
        {url && (
          <div className="flex flex-col gap-2">
            <Notice tone="ok">{t('portal.copyNow')}</Notice>
            <div className="flex items-center gap-2">
              <input
                readOnly
                value={url}
                aria-label={t('portal.url')}
                className="h-9 min-w-0 flex-1 rounded-xl border border-line-strong bg-panel-2 px-2 text-[13px]"
              />
              <Button
                small
                icon="ContentCopy"
                onClick={() => void navigator.clipboard?.writeText(url).then(() => setCopied(true))}
              >
                {copied ? t('common.copied') : t('common.copy')}
              </Button>
            </div>
          </div>
        )}
        {(create.isError || revoke.isError) && <Notice tone="error">{t('error.generic')}</Notice>}
        <div className="flex flex-wrap justify-end gap-2">
          {state.data && (
            <Button
              variant="danger"
              icon="Block"
              disabled={revoke.isPending}
              onClick={() => (setUrl(null), revoke.mutate())}
            >
              {t('portal.revoke')}
            </Button>
          )}
          <Button
            variant="primary"
            icon="Link"
            disabled={create.isPending}
            onClick={() => void create.mutateAsync().then((u) => (setUrl(u), setCopied(false)))}
          >
            {state.data ? t('portal.renew') : t('portal.create')}
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
