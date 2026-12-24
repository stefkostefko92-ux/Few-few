import { invoicePdfUrl, invoiceXmlUrl, useInvoiceStatus, type Invoice } from '@/api/invoices';
import { locksManualMark, useInvoiceSdi } from '@/api/sdi';
import { useI18n } from '@/i18n/I18n';
import { money } from '@/lib/format';
import { Icon } from '@/ui/Icon';
import { SdiPanel } from '@/sdi/SdiPanel';
import { sdiErrorKey } from '@/sdi/shared';
import { Chip, Notice, Panel } from '@/ui/Page';
import { useFuelText } from './FuelLine';
import { Payments } from './Payments';
import { Totals } from './Totals';

/**
 * Издадената фактура: само за четене, файловете, изпращането към SdI (инв. 106), отметката „изпратена“ — заключена,
 * докато SdI движи състоянието — и плащанията (SPEC инв. 95).
 */
export function Issued({ inv }: { inv: Invoice }) {
  const { t, tag } = useI18n();
  const status = useInvoiceStatus();
  const fuelText = useFuelText();
  const sdi = useInvoiceSdi(inv.id, true);
  const locked = sdi.data?.some(locksManualMark) ?? false;
  const link = 'inline-flex items-center gap-2 font-semibold text-sky-ink hover:underline';
  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1fr_320px]">
      <Panel className="p-6">
        {inv.fuelPending && (
          <div className="mb-4">
            <Notice>{t('invoice.fuel.issuedPending')}</Notice>
          </div>
        )}
        {inv.warnings.includes('DUE_OVER_60') && (
          <div className="mb-4">
            <Notice>{t('pay.warn.DUE_OVER_60')}</Notice>
          </div>
        )}
        <ul className="divide-y divide-line">
          {inv.lines.map((l) => (
            <li key={l.id} className="flex flex-wrap justify-between gap-3 py-2">
              <span className="min-w-0 flex-1">
                {l.description}
                {l.fuel?.status === 'OK' && (
                  <span className="block text-[13px] text-ink-2">{fuelText(l.fuel)}</span>
                )}
                {l.fuel && l.fuel.status !== 'OK' && l.fuel.status !== 'NOT_REQUIRED' && (
                  <span className="mt-1 block">
                    <Chip tone="live">{t('invoice.fuel.pendingLine')}</Chip>
                  </span>
                )}
              </span>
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
        </Panel>
        <Panel className="p-5">
          <SdiPanel inv={inv} />
        </Panel>
        <Panel className="flex flex-col gap-3 p-5">
          <label className="flex items-center gap-3">
            <input
              type="checkbox"
              className="h-5 w-5 accent-[var(--sky-ink)]"
              checked={Boolean(inv.sentAt)}
              disabled={status.isPending || locked}
              onChange={(e) => status.mutate({ id: inv.id, sent: e.target.checked })}
            />
            <span className="font-semibold">{t('invoice.sent')}</span>
          </label>
          {locked && <p className="text-[13px] text-ink-3">{t('sdi.managed')}</p>}
          {status.error && <Notice tone="error">{t(sdiErrorKey(status.error))}</Notice>}
        </Panel>
        <Payments key={inv.id} inv={inv} />
      </div>
    </div>
  );
}
