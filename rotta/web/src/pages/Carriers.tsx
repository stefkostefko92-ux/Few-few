import { useState } from 'react';
import { ApiError } from '@/api/client';
import { useCarriers, useDeleteCarrier, type Carrier } from '@/api/carriers';
import { errorKey } from '@/api/errors';
import { CarrierDialog } from '@/carriers/CarrierDialog';
import { CarrierInvoices } from '@/carriers/CarrierInvoices';
import { useI18n } from '@/i18n/I18n';
import { dayLabel, todayIso } from '@/lib/format';
import { Button } from '@/ui/Button';
import { Confirm } from '@/ui/Confirm';
import { Chip, Empty, PageHeader, Panel } from '@/ui/Page';
import { QueryState } from '@/ui/QueryState';

/** Удостоверението за изрядност: липсва, валидно до датата или изтекло (сметнато на сървъра, +3 месеца). */
function Regularity({ c }: { c: Carrier }) {
  const { t, tag } = useI18n();
  const until = c.regularityValidUntil;
  if (!c.regularityCheckedOn || !until) {
    return <Chip tone="live">{t('car.regularity.missing')}</Chip>;
  }
  const date = dayLabel(until, tag, { weekday: undefined, year: 'numeric' });
  return until < todayIso() ? (
    <Chip tone="live">{t('car.regularity.stale', { date })}</Chip>
  ) : (
    <Chip tone="ok">{t('car.regularity.valid', { date })}</Chip>
  );
}

/**
 * Подизпълнителите (SPEC инв. 95; чл. 83-bis, ал. 4-bis DL 112/2008): номерът в Albo и проверката за изрядност
 * като ориентировъчни сигнали, фактурите им за „Da pagare“. Само MANAGER+ (менюто и сървърът).
 */
export function Carriers() {
  const { t } = useI18n();
  const carriers = useCarriers();
  const [editing, setEditing] = useState<{ carrier?: Carrier } | null>(null);
  const [invoicesOf, setInvoicesOf] = useState<Carrier | null>(null);
  const [deleting, setDeleting] = useState<Carrier | null>(null);
  const remove = useDeleteCarrier();
  const all = carriers.data ?? [];
  const removeError = remove.error
    ? t(
        remove.error instanceof ApiError && remove.error.code === 'CARRIER_IN_USE'
          ? 'car.err.IN_USE'
          : errorKey(remove.error),
      )
    : null;

  return (
    <>
      <PageHeader title={t('car.title')}>
        <Button variant="primary" icon="Add" onClick={() => setEditing({})}>
          {t('car.new')}
        </Button>
      </PageHeader>
      <p className="mb-6 max-w-3xl text-[14px] text-ink-2">{t('car.lead')}</p>
      <QueryState query={carriers} className="mb-4" />
      {carriers.data && all.length === 0 && (
        <Panel>
          <Empty icon="LocalShipping" text={t('car.empty')} />
        </Panel>
      )}
      {all.length > 0 && (
        <Panel>
          <ul className="divide-y divide-line">
            {all.map((c) => (
              <li key={c.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-5 py-3">
                <div className="min-w-0 flex-1 basis-60">
                  <div className="font-bold">{c.name}</div>
                  <div className="num text-[13px] text-ink-3">{c.vatNumber ?? ''}</div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {c.alboNumber ? (
                    <Chip tone="muted">{t('car.alboShort', { n: c.alboNumber })}</Chip>
                  ) : (
                    <Chip tone="live">{t('car.noAlbo')}</Chip>
                  )}
                  <Regularity c={c} />
                  {!c.active && <Chip tone="muted">{t('car.inactive')}</Chip>}
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button small variant="ghost" icon="ReceiptLong" onClick={() => setInvoicesOf(c)}>
                    {t('car.invoices')}
                  </Button>
                  <Button
                    small
                    variant="ghost"
                    icon="Edit"
                    onClick={() => setEditing({ carrier: c })}
                  >
                    {t('common.edit')}
                  </Button>
                  <Button small variant="ghost" icon="Delete" onClick={() => setDeleting(c)}>
                    {t('car.delete')}
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        </Panel>
      )}
      {editing && (
        <CarrierDialog
          key={editing.carrier?.id ?? 'new'}
          carrier={editing.carrier}
          onClose={() => setEditing(null)}
        />
      )}
      {invoicesOf && <CarrierInvoices carrier={invoicesOf} onClose={() => setInvoicesOf(null)} />}
      <Confirm
        open={deleting !== null}
        title={t('car.delete')}
        text={t('car.deleteConfirm', { name: deleting?.name ?? '' })}
        action={t('car.delete')}
        cancel={t('common.cancel')}
        close={t('common.close')}
        busy={remove.isPending}
        error={removeError}
        onClose={() => {
          setDeleting(null);
          remove.reset();
        }}
        onConfirm={() =>
          deleting && remove.mutate(deleting.id, { onSuccess: () => setDeleting(null) })
        }
      />
    </>
  );
}
