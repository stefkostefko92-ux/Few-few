import type { Invoice } from '@/api/invoices';
import { useI18n } from '@/i18n/I18n';
import { money } from '@/lib/format';

/** Сумите на фактурата, както ги е сметнал сървърът (цели центове). */
export function Totals({ inv }: { inv: Invoice }) {
  const { t, tag } = useI18n();
  return (
    <dl className="num mt-6 grid grid-cols-[1fr_auto] gap-x-6 gap-y-1 text-right text-[14px]">
      <dt className="text-ink-3">{t('invoice.taxable')}</dt>
      <dd>{money(inv.taxableCents, tag)}</dd>
      <dt className="text-ink-3">{t('invoice.vat')}</dt>
      <dd>{money(inv.vatCents, tag)}</dd>
      <dt className="font-bold">{t('invoice.total')}</dt>
      <dd className="font-bold">{money(inv.totalCents, tag)}</dd>
    </dl>
  );
}
