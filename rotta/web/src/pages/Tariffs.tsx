import { useState } from 'react';
import { errorKey } from '@/api/errors';
import { useCustomers } from '@/api/queries';
import { useDeleteTariff, useTariffs, type Tariff } from '@/api/tariffs';
import { can, useSession } from '@/app/session';
import { useI18n } from '@/i18n/I18n';
import { dayLabel, money, todayIso } from '@/lib/format';
import { Button } from '@/ui/Button';
import { Confirm } from '@/ui/Confirm';
import { Chip, Empty, PageHeader, Panel } from '@/ui/Page';
import { QueryState } from '@/ui/QueryState';
import { TariffDialog } from '@/tariffs/TariffDialog';

/**
 * Ценовите листи на фирмата (SPEC инв. 98): общата и по клиент, с периода на валидност. DISPATCHER вижда,
 * MANAGER+ пише (менюто, бутоните и сървърът). Rotta само предлага цената — не сравнява и не съветва.
 */
export function Tariffs() {
  const { t, tag } = useI18n();
  const me = useSession();
  const write = can(me, 'MANAGER');
  const tariffs = useTariffs();
  const customers = useCustomers();
  const remove = useDeleteTariff();
  const [editing, setEditing] = useState<{ tariff?: Tariff } | null>(null);
  const [deleting, setDeleting] = useState<Tariff | null>(null);
  const names = new Map((customers.data ?? []).map((c) => [c.id, c.name]));
  const all = tariffs.data ?? [];
  const today = todayIso();
  const day = (iso: string) => dayLabel(iso, tag, { weekday: undefined, year: 'numeric' });

  return (
    <>
      <PageHeader title={t('tar.title')}>
        {write && (
          <Button variant="primary" icon="Add" onClick={() => setEditing({})}>
            {t('tar.new')}
          </Button>
        )}
      </PageHeader>
      <p className="mb-6 max-w-3xl text-[14px] text-ink-2">{t('tar.lead')}</p>
      <QueryState query={tariffs} className="mb-4" />
      {tariffs.data && all.length === 0 && (
        <Panel>
          <Empty icon="Description" text={t('tar.empty')} />
        </Panel>
      )}
      {all.length > 0 && (
        <Panel>
          <ul className="divide-y divide-line">
            {all.map((x) => {
              const current = x.validFrom <= today && (x.validTo === null || today <= x.validTo);
              return (
                <li key={x.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-5 py-3">
                  <div className="min-w-0 flex-1 basis-60">
                    <div className="font-bold [overflow-wrap:anywhere]">{x.name}</div>
                    <div className="text-[13px] text-ink-3">
                      {x.customerId ? (names.get(x.customerId) ?? '—') : t('tar.general')}
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <Chip tone={current ? 'ok' : 'muted'}>
                      {x.validTo
                        ? t('tar.validity', { from: day(x.validFrom), to: day(x.validTo) })
                        : t('tar.validityOpen', { from: day(x.validFrom) })}
                    </Chip>
                    <Chip tone="muted">{t('tar.rulesCount', { n: x.rules.length })}</Chip>
                    {x.minCents !== null && (
                      <Chip tone="muted">
                        {t('tar.minShort', { amount: money(x.minCents, tag) })}
                      </Chip>
                    )}
                  </div>
                  {write && (
                    <div className="flex flex-wrap gap-2">
                      <Button
                        small
                        variant="ghost"
                        icon="Edit"
                        onClick={() => setEditing({ tariff: x })}
                      >
                        {t('common.edit')}
                      </Button>
                      <Button small variant="ghost" icon="Delete" onClick={() => setDeleting(x)}>
                        {t('tar.delete')}
                      </Button>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        </Panel>
      )}
      {editing && (
        <TariffDialog
          key={editing.tariff?.id ?? 'new'}
          tariff={editing.tariff}
          onClose={() => setEditing(null)}
        />
      )}
      <Confirm
        open={deleting !== null}
        title={t('tar.delete')}
        text={t('tar.deleteConfirm', { name: deleting?.name ?? '' })}
        action={t('tar.delete')}
        cancel={t('common.cancel')}
        close={t('common.close')}
        busy={remove.isPending}
        error={remove.error ? t(errorKey(remove.error)) : null}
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
