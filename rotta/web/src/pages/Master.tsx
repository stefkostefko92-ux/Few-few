import { useState } from 'react';
import { useI18n } from '@/i18n/I18n';
import type { MessageKey } from '@/i18n/it';
import { Companies } from '@/master/Companies';
import { Integrations } from '@/master/Integrations';
import { Releases } from '@/master/Releases';
import { PageHeader } from '@/ui/Page';

/** Мастър панелът на платформата (SPEC инв. 63–64) — само за платформения админ. */

const TABS: { id: 'companies' | 'integrations' | 'releases'; label: MessageKey }[] = [
  { id: 'companies', label: 'master.tab.companies' },
  { id: 'integrations', label: 'master.tab.integrations' },
  { id: 'releases', label: 'master.tab.releases' },
];

export function Master() {
  const { t } = useI18n();
  const [tab, setTab] = useState<(typeof TABS)[number]['id']>('companies');
  return (
    <>
      <PageHeader title={t('master.title')} />
      <div role="tablist" aria-label={t('master.title')} className="mb-6 flex flex-wrap gap-2">
        {TABS.map((x) => (
          <button
            key={x.id}
            type="button"
            role="tab"
            aria-selected={tab === x.id}
            onClick={() => setTab(x.id)}
            className={`h-9 rounded-full px-4 text-[14px] font-semibold ${
              tab === x.id
                ? 'bg-sky text-on-sky'
                : 'border border-line-strong text-ink-2 hover:bg-road'
            }`}
          >
            {t(x.label)}
          </button>
        ))}
      </div>
      <div role="tabpanel">
        {tab === 'companies' ? (
          <Companies />
        ) : tab === 'integrations' ? (
          <Integrations />
        ) : (
          <Releases />
        )}
      </div>
    </>
  );
}
