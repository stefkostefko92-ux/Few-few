import { useRef, useState, type KeyboardEvent } from 'react';
import { useI18n } from '@/i18n/I18n';
import type { MessageKey } from '@/i18n/it';
import { BillingConfig } from '@/master/BillingConfig';
import { Companies } from '@/master/Companies';
import { ExciseRates } from '@/master/ExciseRates';
import { FuelIncidence } from '@/master/FuelIncidence';
import { Integrations } from '@/master/Integrations';
import { Payments } from '@/master/Payments';
import { Plans } from '@/master/Plans';
import { TermsConfig } from '@/master/TermsConfig';
import { ContractNoticePanel } from '@/master/ContractNotice';
import { Releases } from '@/master/Releases';
import { PageHeader } from '@/ui/Page';

/** Мастър панелът на платформата (SPEC инв. 63–66) — само за платформения админ. */

const TABS: {
  id: 'companies' | 'payments' | 'fuel' | 'integrations' | 'releases';
  label: MessageKey;
}[] = [
  { id: 'companies', label: 'master.tab.companies' },
  { id: 'payments', label: 'master.tab.payments' },
  { id: 'fuel', label: 'master.tab.fuel' },
  { id: 'integrations', label: 'master.tab.integrations' },
  { id: 'releases', label: 'master.tab.releases' },
];

export function Master() {
  const { t } = useI18n();
  const [tab, setTab] = useState<(typeof TABS)[number]['id']>('companies');
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  // The tabs pattern (WAI-ARIA APG): arrows move between tabs, Tab goes into the panel.
  const onKey = (e: KeyboardEvent<HTMLButtonElement>, at: number) => {
    const step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
    if (!step) return;
    e.preventDefault();
    const to = (at + step + TABS.length) % TABS.length;
    setTab(TABS[to]!.id);
    refs.current[to]?.focus();
  };
  return (
    <>
      <PageHeader title={t('master.title')} />
      <div role="tablist" aria-label={t('master.title')} className="mb-6 flex flex-wrap gap-2">
        {TABS.map((x, i) => (
          <button
            key={x.id}
            ref={(el) => {
              refs.current[i] = el;
            }}
            type="button"
            role="tab"
            id={`master-tab-${x.id}`}
            aria-selected={tab === x.id}
            aria-controls="master-panel"
            tabIndex={tab === x.id ? 0 : -1}
            onKeyDown={(e) => onKey(e, i)}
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
      <div role="tabpanel" id="master-panel" aria-labelledby={`master-tab-${tab}`}>
        {tab === 'companies' ? (
          <Companies />
        ) : tab === 'payments' ? (
          <div className="flex flex-col gap-6">
            <Payments />
            <Plans />
            <BillingConfig />
            <TermsConfig />
            <ContractNoticePanel />
          </div>
        ) : tab === 'fuel' ? (
          <div className="flex flex-col gap-6">
            <FuelIncidence />
            <ExciseRates />
          </div>
        ) : tab === 'integrations' ? (
          <Integrations />
        ) : (
          <Releases />
        )}
      </div>
    </>
  );
}
