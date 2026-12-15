import { useState, type ReactNode } from 'react';
import { useModule } from '@/api/modules';
import { useVouchers } from '@/api/pallets';
import { can, useSession } from '@/app/session';
import { useI18n } from '@/i18n/I18n';
import { matches } from '@/lib/search';
import { PalletValues } from '@/pallets/PalletValues';
import { PalletsSwitch } from '@/pallets/PalletsSwitch';
import { ToSettle } from '@/pallets/ToSettle';
import { VoucherDialog, type VoucherPrefill } from '@/pallets/VoucherDialog';
import { VoucherRow } from '@/pallets/VoucherRow';
import { Button } from '@/ui/Button';
import { Segmented } from '@/ui/Field';
import { Empty, PageHeader, Panel } from '@/ui/Page';
import { QueryState } from '@/ui/QueryState';
import { SearchField } from '@/ui/SearchField';
import { Settle } from '@/ui/Settle';

type Tab = 'OPEN' | 'CLOSED';

/**
 * Палетите за размяна (SPEC инв. 100, чл. 17-bis и 17-ter DL 21/2022): ваучерите и сроковете им, спирките за
 * уреждане и пазарните стойности. DISPATCHER+ чете и издава; плащане, анулиране и стойности — MANAGER+.
 * Страницата е модулът „Buoni pallet“ (инв. 102): изключен — само картата за включване.
 */
export function Pallets() {
  const { t } = useI18n();
  const me = useSession();
  const mod = useModule('PALLET_VOUCHERS');
  if (!mod.row) {
    return (
      <>
        <PageHeader title={t('pal.title')} />
        <QueryState query={mod.query} />
      </>
    );
  }
  const owner = me.role === 'OWNER' && !me.support;
  const toggle = (
    <PalletsSwitch
      enabled={mod.row.enabled}
      accepted={mod.row.contractVersion}
      version={mod.version}
    />
  );
  if (!mod.row.enabled) {
    return (
      <>
        <PageHeader title={t('pal.title')} />
        <p className="mb-6 max-w-3xl text-[14px] text-ink-2">{t('pal.legal')}</p>
        {toggle}
      </>
    );
  }
  return <PalletsOn toggle={owner ? toggle : null} />;
}

function PalletsOn({ toggle }: { toggle: ReactNode }) {
  const { t } = useI18n();
  const me = useSession();
  const canWrite = can(me, 'DISPATCHER');
  const canManage = can(me, 'MANAGER');
  const canAnonymize = can(me, 'ADMIN');
  const [tab, setTab] = useState<Tab>('OPEN');
  const [query, setQuery] = useState('');
  const [creating, setCreating] = useState<{ prefill?: VoucherPrefill } | null>(null);
  const list = useVouchers(tab);
  const all = list.data ?? [];
  const items = all.filter((v) =>
    matches(query, v.number, v.obligorName, v.beneficiaryName, v.palletTypeName, v.issuedOn),
  );
  return (
    <>
      <PageHeader title={t('pal.title')}>
        <SearchField label={t('common.search')} value={query} onChange={setQuery} />
        <Segmented<Tab>
          label={t('pal.title')}
          value={tab}
          onChange={setTab}
          options={(['OPEN', 'CLOSED'] as const).map((v) => ({
            value: v,
            label: t(`pal.tab.${v}`),
          }))}
        />
        {canWrite && (
          <Button variant="primary" icon="Add" onClick={() => setCreating({})}>
            {t('pal.new')}
          </Button>
        )}
      </PageHeader>
      <p className="mb-6 max-w-3xl text-[14px] text-ink-2">{t('pal.legal')}</p>
      <Settle>
        <div className="flex flex-col gap-6">
          <QueryState query={list} />
          {list.data && items.length === 0 ? (
            <Panel>
              {all.length > 0 ? (
                <Empty icon="Search" text={t('common.noMatches', { q: query.trim() })} />
              ) : (
                <Empty icon="Inventory2" text={t(`pal.empty.${tab}`)} />
              )}
            </Panel>
          ) : (
            items.length > 0 && (
              <Panel className="px-6">
                <ul className="divide-y divide-line">
                  {items.map((v) => (
                    <VoucherRow
                      key={v.id}
                      v={v}
                      canWrite={canWrite}
                      canManage={canManage}
                      canAnonymize={canAnonymize}
                    />
                  ))}
                </ul>
              </Panel>
            )
          )}
          <ToSettle canWrite={canWrite} onIssue={(prefill) => setCreating({ prefill })} />
          <PalletValues canManage={canManage} />
          {toggle}
        </div>
      </Settle>
      {creating && <VoucherDialog prefill={creating.prefill} onClose={() => setCreating(null)} />}
    </>
  );
}
