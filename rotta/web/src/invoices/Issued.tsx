import { invoicePdfUrl, invoiceXmlUrl, useInvoiceStatus, type Invoice } from '@/api/invoices';
import { errorKey } from '@/api/errors';
import { useI18n } from '@/i18n/I18n';
import { money } from '@/lib/format';
import { Icon } from '@/ui/Icon';
import { Notice, Panel } from '@/ui/Page';
import { Totals } from './Totals';

/** Издадената фактура: само за четене, файловете и отметките „изпратена“ и „платена“. */
export function Issued({ inv }: { inv: Invoice }) {
  const { t, tag } = useI18n();
  const status = useInvoiceStatus();
  const link = 'inline-flex items-center gap-2 font-semibold text-sky-ink hover:underline';
  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1fr_320px]">
      <Panel className="p-6">
        <ul className="divide-y divide-line">
          {inv.lines.map((l) => (
            <li key={l.id} className="flex flex-wrap justify-between gap-3 py-2">
              <span className="min-w-0 flex-1">{l.description}</span>
              <span className="num text-ink-2">
                {l.quantity} × {money(l.unitPriceCents, tag)} ·{' '}
                {l.regime ? t(`invoice.regime.${l.regime}`) : l.natura}
              </span>
            </li>
          ))}
        </ul>
        <Totals inv={inv} />
      </Panel>
      <div className="flex flex-col gap-4">
        <Panel className="flex flex-col gap-3 p-5">
          <a href={invoiceXmlUrl(inv.id)} className={link}>
            <Icon name="Download" size={18} />
            {t('invoice.xml')}
          </a>
          <a href={invoicePdfUrl(inv.id)} target="_blank" rel="noopener" className={link}>
            <Icon name="PictureAsPdf" size={18} />
            {t('invoice.pdf')}
          </a>
          <p className="text-[13px] text-ink-2">{t('invoice.sdiHelp')}</p>
        </Panel>
        <Panel className="flex flex-col gap-3 p-5">
          {(['sent', 'paid'] as const).map((k) => {
            const on = Boolean(k === 'sent' ? inv.sentAt : inv.paidAt);
            return (
              <label key={k} className="flex items-center gap-3">
                <input
                  type="checkbox"
                  className="h-5 w-5 accent-[var(--sky-ink)]"
                  checked={on}
                  disabled={status.isPending}
                  onChange={(e) => status.mutate({ id: inv.id, [k]: e.target.checked })}
                />
                <span className="font-semibold">{t(`invoice.${k}`)}</span>
              </label>
            );
          })}
          {status.error && <Notice tone="error">{t(errorKey(status.error))}</Notice>}
        </Panel>
      </div>
    </div>
  );
}
