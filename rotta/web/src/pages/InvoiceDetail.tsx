import { useIdParam } from '@/app/params';
import { errorKey } from '@/api/errors';
import { useInvoice } from '@/api/invoices';
import { useI18n } from '@/i18n/I18n';
import { DraftForm } from '@/invoices/DraftForm';
import { Issued } from '@/invoices/Issued';
import { Chip, Notice, PageHeader } from '@/ui/Page';
import { invoiceState } from './Invoices';

/** Една фактура (SPEC инв. 71): черновата се редактира; издадената е само за четене. */
export function InvoiceDetail() {
  const { t } = useI18n();
  const { id, invalid } = useIdParam('id');
  const inv = useInvoice(id ?? '', id !== null);
  if (invalid) return <Notice tone="error">{t('error.notFound')}</Notice>;
  if (inv.isError) return <Notice tone="error">{t(errorKey(inv.error))}</Notice>;
  if (!inv.data) {
    return (
      <p role="status" className="text-ink-3">
        {t('common.loading')}
      </p>
    );
  }
  const x = inv.data;
  const st = invoiceState(x);
  return (
    <>
      <PageHeader
        title={x.number ? t('invoice.title', { number: x.number }) : t('invoice.draftTitle')}
      >
        <span className="font-semibold">{x.customer.name}</span>
        <Chip tone={st === 'PAID' ? 'ok' : st === 'DRAFT' ? 'muted' : 'sky'}>
          {t(`invoices.status.${st}`)}
        </Chip>
      </PageHeader>
      {x.status === 'DRAFT' ? <DraftForm key={x.id} inv={x} /> : <Issued inv={x} />}
    </>
  );
}
