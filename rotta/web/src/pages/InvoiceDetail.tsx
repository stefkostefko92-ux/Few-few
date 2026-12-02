import { useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import { ApiError } from '@/api/client';
import {
  invoicePdfUrl,
  invoiceXmlUrl,
  PAYMENT_METHODS,
  REGIMES,
  useDeleteInvoice,
  useInvoice,
  useInvoiceStatus,
  useIssueInvoice,
  useSaveInvoice,
  type DraftInput,
  type Invoice,
  type Regime,
} from '@/api/invoices';
import { useI18n } from '@/i18n/I18n';
import type { MessageKey } from '@/i18n/it';
import { centsToInput, money, parseEuroToCents } from '@/lib/format';
import { Button, IconButton } from '@/ui/Button';
import { Confirm } from '@/ui/Confirm';
import { SelectField, TextField } from '@/ui/Field';
import { Icon } from '@/ui/Icon';
import { Chip, Notice, PageHeader, Panel } from '@/ui/Page';
import { invoiceState } from './Invoices';

/** Една фактура (SPEC инв. 71): черновата се редактира; издадената е само за четене. */
interface LineDraft {
  key: string;
  tripId: string | null;
  description: string;
  quantity: string;
  price: string;
  regime: Regime;
}
let n = 0;
const lineOf = (l: Invoice['lines'][number]): LineDraft => ({
  key: `l${++n}`,
  tripId: l.tripId,
  description: l.description,
  quantity: String(l.quantity),
  price: centsToInput(l.unitPriceCents),
  regime: l.regime ?? 'IVA22',
});
const ERR: Record<string, MessageKey> = {
  DATE_ORDER: 'invoice.err.DATE_ORDER',
  FUTURE_DATE: 'invoice.err.FUTURE_DATE',
  INVOICE_DATA: 'invoice.err.INVOICE_DATA',
  NOT_DRAFT: 'invoice.err.NOT_DRAFT',
};

function toInput(
  f: {
    issueDate: string;
    dueDate: string;
    paymentMethod: string;
    bollo: boolean;
    splitPayment: boolean;
    causale: string;
  },
  lines: LineDraft[],
): DraftInput | null {
  const out = lines.map((l) => ({
    tripId: l.tripId,
    description: l.description.trim(),
    quantity: Number(l.quantity),
    unitPriceCents: parseEuroToCents(l.price),
    regime: l.regime,
  }));
  if (
    !out.length ||
    out.some(
      (l) =>
        !l.description ||
        !Number.isInteger(l.quantity) ||
        l.quantity < 1 ||
        l.unitPriceCents === null,
    )
  ) {
    return null;
  }
  return {
    issueDate: f.issueDate,
    dueDate: f.dueDate || null,
    paymentMethod: f.paymentMethod || null,
    bollo: f.bollo,
    splitPayment: f.splitPayment,
    causale: f.causale.trim() || null,
    lines: out.map((l) => ({ ...l, unitPriceCents: l.unitPriceCents ?? 0 })),
  };
}

function Draft({ inv }: { inv: Invoice }) {
  const { t, tag } = useI18n();
  const navigate = useNavigate();
  const save = useSaveInvoice();
  const issue = useIssueInvoice();
  const remove = useDeleteInvoice();
  const [f, setF] = useState({
    issueDate: inv.issueDate,
    dueDate: inv.dueDate ?? '',
    paymentMethod: inv.paymentMethod ?? '',
    bollo: inv.bollo,
    splitPayment: inv.splitPayment,
    causale: inv.causale ?? '',
  });
  const [lines, setLines] = useState<LineDraft[]>(() => inv.lines.map(lineOf));
  const [error, setError] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<'issue' | 'delete' | null>(null);
  const setLine = (key: string, patch: Partial<LineDraft>) =>
    setLines((all) => all.map((l) => (l.key === key ? { ...l, ...patch } : l)));

  async function run(action: () => Promise<unknown>) {
    setError(null);
    try {
      await action();
    } catch (e) {
      setError(t((e instanceof ApiError ? ERR[e.code] : undefined) ?? 'error.validation'));
    }
  }
  const saveDraft = async () => {
    const body = toInput(f, lines);
    if (!body) throw new ApiError(400, 'VALIDATION');
    await save.mutateAsync({ id: inv.id, ...body });
  };

  return (
    <div className="flex flex-col gap-6">
      {inv.problems.length > 0 && (
        <div role="alert" className="rounded-2xl bg-danger-soft px-4 py-3 text-[14px] text-danger">
          <p className="font-semibold">{t('invoice.problems')}</p>
          <ul className="mt-1 list-disc pl-5">
            {inv.problems.map((p) => (
              <li key={p}>{t(`invoice.problem.${p}` as MessageKey)}</li>
            ))}
          </ul>
        </div>
      )}
      <Panel className="grid gap-4 p-6 md:grid-cols-4">
        <TextField
          label={t('invoice.issueDate')}
          type="date"
          className="num"
          value={f.issueDate}
          onChange={(e) => setF({ ...f, issueDate: e.target.value })}
        />
        <TextField
          label={t('invoice.dueDate')}
          type="date"
          className="num"
          value={f.dueDate}
          onChange={(e) => setF({ ...f, dueDate: e.target.value })}
        />
        <SelectField
          label={t('invoice.payment')}
          value={f.paymentMethod}
          onChange={(e) => setF({ ...f, paymentMethod: e.target.value })}
        >
          <option value="">—</option>
          {PAYMENT_METHODS.map((m) => (
            <option key={m} value={m}>
              {t(`invoice.pay.${m}`)}
            </option>
          ))}
        </SelectField>
        <TextField
          label={t('invoice.causale')}
          maxLength={200}
          value={f.causale}
          onChange={(e) => setF({ ...f, causale: e.target.value })}
        />
        <label className="flex items-start gap-3 md:col-span-4">
          <input
            type="checkbox"
            className="mt-0.5 h-5 w-5 accent-[var(--sky-ink)]"
            checked={f.bollo}
            onChange={(e) => setF({ ...f, bollo: e.target.checked })}
          />
          <span>
            <span className="font-semibold">{t('invoice.bollo')}</span>
            {inv.bolloSuggested && (
              <span className="block text-[13px] text-ink-2">{t('invoice.bolloHint')}</span>
            )}
          </span>
        </label>
        <label className="flex items-start gap-3 md:col-span-4">
          <input
            type="checkbox"
            className="mt-0.5 h-5 w-5 accent-[var(--sky-ink)]"
            checked={f.splitPayment}
            onChange={(e) => setF({ ...f, splitPayment: e.target.checked })}
          />
          <span>
            <span className="font-semibold">{t('invoice.splitPayment')}</span>
            <span className="block text-[13px] text-ink-2">{t('invoice.splitPaymentHint')}</span>
          </span>
        </label>
      </Panel>
      <Panel className="p-6">
        <h2 className="mb-1 text-lg font-bold">{t('invoice.lines')}</h2>
        <p className="mb-4 text-[13px] text-ink-3">{t('invoice.regimeHint')}</p>
        <ul className="flex flex-col gap-3">
          {lines.map((l) => (
            <li
              key={l.key}
              className="grid grid-cols-1 items-end gap-3 md:grid-cols-[1fr_80px_140px_220px_40px]"
            >
              <TextField
                label={t('invoice.line.description')}
                maxLength={1000}
                value={l.description}
                onChange={(e) => setLine(l.key, { description: e.target.value })}
              />
              <TextField
                label={t('invoice.line.quantity')}
                inputMode="numeric"
                className="num"
                value={l.quantity}
                onChange={(e) => setLine(l.key, { quantity: e.target.value })}
              />
              <TextField
                label={t('invoice.line.price')}
                inputMode="decimal"
                className="num"
                value={l.price}
                onChange={(e) => setLine(l.key, { price: e.target.value })}
              />
              <SelectField
                label={t('invoice.line.regime')}
                value={l.regime}
                onChange={(e) => setLine(l.key, { regime: e.target.value as Regime })}
              >
                {REGIMES.map((r) => (
                  <option key={r} value={r}>
                    {t(`invoice.regime.${r}`)}
                  </option>
                ))}
              </SelectField>
              <IconButton
                icon="Delete"
                label={t('invoice.removeLine')}
                className={lines.length > 1 ? '' : 'invisible'}
                onClick={() => setLines((all) => all.filter((x) => x.key !== l.key))}
              />
            </li>
          ))}
        </ul>
        <Button
          className="mt-4"
          icon="Add"
          onClick={() =>
            setLines((all) => [
              ...all,
              {
                key: `l${++n}`,
                tripId: null,
                description: '',
                quantity: '1',
                price: '',
                regime: all[0]?.regime ?? 'IVA22',
              },
            ])
          }
        >
          {t('invoice.addLine')}
        </Button>
        <dl className="num mt-6 grid grid-cols-[1fr_auto] gap-x-6 gap-y-1 text-right text-[14px]">
          <dt className="text-ink-3">{t('invoice.taxable')}</dt>
          <dd>{money(inv.taxableCents, tag)}</dd>
          <dt className="text-ink-3">{t('invoice.vat')}</dt>
          <dd>{money(inv.vatCents, tag)}</dd>
          <dt className="font-bold">{t('invoice.total')}</dt>
          <dd className="font-bold">{money(inv.totalCents, tag)}</dd>
        </dl>
      </Panel>
      {error && <Notice tone="error">{error}</Notice>}
      {save.isSuccess && !error && <Notice tone="ok">{t('invoice.saved')}</Notice>}
      <div className="flex flex-wrap justify-end gap-2">
        <Button variant="danger" icon="Delete" onClick={() => setConfirm('delete')}>
          {t('invoice.delete')}
        </Button>
        <Button icon="Check" disabled={save.isPending} onClick={() => void run(saveDraft)}>
          {t('invoice.save')}
        </Button>
        <Button
          variant="primary"
          icon="Send"
          disabled={issue.isPending || inv.problems.length > 0}
          onClick={() => setConfirm('issue')}
        >
          {t('invoice.issue')}
        </Button>
      </div>
      <Confirm
        open={confirm === 'issue'}
        title={t('invoice.issue')}
        text={t('invoice.issueConfirm')}
        action={t('invoice.issue')}
        cancel={t('common.cancel')}
        close={t('common.close')}
        busy={issue.isPending || save.isPending}
        onClose={() => setConfirm(null)}
        onConfirm={() =>
          void run(async () => {
            await saveDraft();
            await issue.mutateAsync(inv.id);
          }).finally(() => setConfirm(null))
        }
      />
      <Confirm
        open={confirm === 'delete'}
        title={t('invoice.delete')}
        text={t('invoice.deleteConfirm')}
        action={t('invoice.delete')}
        cancel={t('common.cancel')}
        close={t('common.close')}
        busy={remove.isPending}
        onClose={() => setConfirm(null)}
        onConfirm={() =>
          void run(async () => {
            await remove.mutateAsync(inv.id);
            void navigate('/fatture');
          })
        }
      />
    </div>
  );
}

function Issued({ inv }: { inv: Invoice }) {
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
        <dl className="num mt-6 grid grid-cols-[1fr_auto] gap-x-6 gap-y-1 text-right text-[14px]">
          <dt className="text-ink-3">{t('invoice.taxable')}</dt>
          <dd>{money(inv.taxableCents, tag)}</dd>
          <dt className="text-ink-3">{t('invoice.vat')}</dt>
          <dd>{money(inv.vatCents, tag)}</dd>
          <dt className="font-bold">{t('invoice.total')}</dt>
          <dd className="font-bold">{money(inv.totalCents, tag)}</dd>
        </dl>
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
        </Panel>
      </div>
    </div>
  );
}

export function InvoiceDetail() {
  const { t } = useI18n();
  const { id = '' } = useParams();
  const inv = useInvoice(id);
  if (inv.isError) return <Notice tone="error">{t('error.notFound')}</Notice>;
  if (!inv.data) return <p className="text-ink-3">{t('common.loading')}</p>;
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
      {x.status === 'DRAFT' ? (
        // Нова версия от сървъра (записът сменя id-тата на редовете) → формата тръгва отначало от нея.
        <Draft key={x.lines.map((l) => l.id).join()} inv={x} />
      ) : (
        <Issued inv={x} />
      )}
    </>
  );
}
