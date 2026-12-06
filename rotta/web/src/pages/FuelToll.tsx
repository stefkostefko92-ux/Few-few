import { useState, type ReactNode } from 'react';
import { useModule } from '@/api/modules';
import { useSession } from '@/app/session';
import { ExcisePanel } from '@/fueltoll/ExcisePanel';
import { FuelTollSwitch } from '@/fueltoll/FuelTollSwitch';
import { TxImportDialog } from '@/fueltoll/TxImportDialog';
import { TxImports } from '@/fueltoll/TxImports';
import { TxList } from '@/fueltoll/TxList';
import { useI18n } from '@/i18n/I18n';
import { Button } from '@/ui/Button';
import { Segmented } from '@/ui/Field';
import { PageHeader } from '@/ui/Page';
import { QueryState } from '@/ui/QueryState';
import { SearchField } from '@/ui/SearchField';
import { Settle } from '@/ui/Settle';

type Tab = 'TX' | 'EXCISE';

/**
 * „Carburante e pedaggi“ (SPEC инв. 103): вносът от картите за гориво и пътните такси, транзакциите по камион и
 * ориентировъчната справка за акциза. MANAGER+. Страницата е модулът „FUEL_TOLL“ (инв. 102): изключен — картата
 * за включване и вносовете отпреди, които още могат да се отменят.
 */
export function FuelToll() {
  const { t } = useI18n();
  const me = useSession();
  const mod = useModule('FUEL_TOLL');
  if (!mod.row) {
    return (
      <>
        <PageHeader title={t('ftx.title')} />
        <QueryState query={mod.query} />
      </>
    );
  }
  const owner = me.role === 'OWNER' && !me.support;
  const toggle = (
    <FuelTollSwitch
      enabled={mod.row.enabled}
      accepted={mod.row.contractVersion}
      version={mod.version}
    />
  );
  if (!mod.row.enabled) {
    // Изключен: нов внос няма, но внесеното преди се вижда и се отменя (изтриване без ново включване).
    return (
      <>
        <PageHeader title={t('ftx.title')} />
        <p className="mb-6 max-w-3xl text-[14px] text-ink-2">{t('ftx.lead')}</p>
        <div className="flex flex-col gap-6">
          {toggle}
          <TxImports onlyIfAny />
        </div>
      </>
    );
  }
  return <FuelTollOn toggle={owner ? toggle : null} />;
}

function FuelTollOn({ toggle }: { toggle: ReactNode }) {
  const { t } = useI18n();
  const [tab, setTab] = useState<Tab>('TX');
  const [query, setQuery] = useState('');
  const [importing, setImporting] = useState(false);
  return (
    <>
      <PageHeader title={t('ftx.title')}>
        {tab === 'TX' && (
          <SearchField label={t('common.search')} value={query} onChange={setQuery} />
        )}
        <Segmented<Tab>
          label={t('ftx.title')}
          value={tab}
          onChange={setTab}
          options={(['TX', 'EXCISE'] as const).map((v) => ({ value: v, label: t(`ftx.tab.${v}`) }))}
        />
        <Button variant="primary" icon="Upload" onClick={() => setImporting(true)}>
          {t('ftx.import.action')}
        </Button>
      </PageHeader>
      <p className="mb-6 max-w-3xl text-[14px] text-ink-2">{t('ftx.lead')}</p>
      <Settle>
        <div className="flex flex-col gap-6">
          {tab === 'TX' ? (
            <>
              <TxList query={query} />
              <TxImports />
            </>
          ) : (
            <ExcisePanel />
          )}
          {toggle}
        </div>
      </Settle>
      {importing && <TxImportDialog onClose={() => setImporting(false)} />}
    </>
  );
}
