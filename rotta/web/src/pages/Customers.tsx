import { useMemo, useState } from 'react';
import { useCustomers } from '@/api/queries';
import type { Customer } from '@/api/schemas';
import { can, useSession } from '@/app/session';
import { CustomerDialog } from '@/customers/CustomerDialog';
import { PortalLink } from '@/customers/PortalLink';
import { TransportContracts } from '@/customers/TransportContracts';
import { useI18n } from '@/i18n/I18n';
import { ImportRegistry } from '@/import/ImportRegistry';
import { matches } from '@/lib/search';
import { Button } from '@/ui/Button';
import { Empty, PageHeader, Panel } from '@/ui/Page';
import { QueryState } from '@/ui/QueryState';
import { SearchField } from '@/ui/SearchField';

/** Клиентите: адрес и телефон за спирките; имейлът не отива на телефона на шофьора (SPEC инв. 38). */
export function Customers() {
  const { t } = useI18n();
  const me = useSession();
  const editable = can(me, 'DISPATCHER');
  // The contract decides the fuel share on the invoice: MANAGER+, like the invoices (SPEC inv. 90).
  const contracts = can(me, 'MANAGER');
  const customers = useCustomers();
  const [query, setQuery] = useState('');
  const [importing, setImporting] = useState(false);
  const [editing, setEditing] = useState<{ customer?: Customer } | null>(null);
  const [portal, setPortal] = useState<{ id: string; name: string } | null>(null);
  const [contractOf, setContractOf] = useState<{ id: string; name: string } | null>(null);

  const all = customers.data ?? [];
  const shown = useMemo(
    () => all.filter((c) => matches(query, c.name, c.address, c.vatNumber, c.city)),
    [all, query],
  );

  return (
    <>
      <PageHeader title={t('customers.title')}>
        <SearchField label={t('customers.search')} value={query} onChange={setQuery} />
        {editable && (
          <Button icon="Upload" onClick={() => setImporting(true)}>
            {t('reg.action')}
          </Button>
        )}
        {editable && (
          <Button variant="primary" icon="Add" onClick={() => setEditing({})}>
            {t('customers.new')}
          </Button>
        )}
      </PageHeader>
      {importing && <ImportRegistry kind="customers" onClose={() => setImporting(false)} />}
      <QueryState query={customers} className="mb-4" />
      {customers.data && shown.length === 0 && (
        <Panel>
          {all.length > 0 ? (
            <Empty icon="Search" text={t('common.noMatches', { q: query.trim() })} />
          ) : (
            <Empty icon="Storefront" text={t('customers.empty')} />
          )}
        </Panel>
      )}
      {shown.length > 0 && (
        <Panel>
          <ul className="divide-y divide-line">
            {shown.map((c) => (
              <li key={c.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-5 py-3">
                <div className="min-w-0 flex-1 basis-60">
                  <div className="font-bold">{c.name}</div>
                  <div className="text-[13px] text-ink-2">{c.address ?? ''}</div>
                </div>
                <div className="num text-[13px] text-ink-2 sm:w-44">{c.phone ?? ''}</div>
                <div className="num text-[13px] text-ink-3 sm:w-36">{c.vatNumber ?? ''}</div>
                {editable && (
                  <div className="flex flex-wrap gap-2">
                    <Button
                      small
                      variant="ghost"
                      icon="Link"
                      onClick={() => setPortal({ id: c.id, name: c.name })}
                    >
                      {t('portal.action')}
                    </Button>
                    {contracts && (
                      <Button
                        small
                        variant="ghost"
                        icon="Description"
                        onClick={() => setContractOf({ id: c.id, name: c.name })}
                      >
                        {t('contracts.action')}
                      </Button>
                    )}
                    <Button
                      small
                      variant="ghost"
                      icon="Edit"
                      onClick={() => setEditing({ customer: c })}
                    >
                      {t('common.edit')}
                    </Button>
                  </div>
                )}
              </li>
            ))}
          </ul>
        </Panel>
      )}
      {portal && <PortalLink customer={portal} onClose={() => setPortal(null)} />}
      {contractOf && (
        <TransportContracts customer={contractOf} onClose={() => setContractOf(null)} />
      )}
      {editing && (
        <CustomerDialog
          key={editing.customer?.id ?? 'new'}
          customer={editing.customer}
          onClose={() => setEditing(null)}
        />
      )}
    </>
  );
}
