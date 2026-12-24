import { useState } from 'react';
import { useNavigate } from 'react-router';
import { ApiError } from '@/api/client';
import { errorKey } from '@/api/errors';
import {
  PAYMENT_METHODS,
  useDeleteInvoice,
  useIssueInvoice,
  useSaveInvoice,
  type Invoice,
} from '@/api/invoices';
import { useI18n } from '@/i18n/I18n';
import type { MessageKey } from '@/i18n/it';
import { dayLabel } from '@/lib/format';
import { Button } from '@/ui/Button';
import { Confirm } from '@/ui/Confirm';
import { SelectField, TextField } from '@/ui/Field';
import { Notice, Panel } from '@/ui/Page';
import { ERR, headOf, lineOf, toInput, type LineDraft } from './draft-model';
import { LinesEditor } from './LinesEditor';
import { Totals } from './Totals';

/**
 * Черновата (SPEC инв. 71). Записът връща фактурата с нови id-та на редовете; формата приема нея на място, без
 * да се монтира отново, затова „Bozza salvata“ и грешката от издаването остават видими.
 */
export function DraftForm({ inv }: { inv: Invoice }) {
  const { t, tag } = useI18n();
  const navigate = useNavigate();
  const save = useSaveInvoice();
  const issue = useIssueInvoice();
  const remove = useDeleteInvoice();
  const [f, setF] = useState(() => headOf(inv));
  const [lines, setLines] = useState<LineDraft[]>(() => inv.lines.map(lineOf));
  const [tried, setTried] = useState(false);
  const [error, setError] = useState<MessageKey | null>(null);
  const [saved, setSaved] = useState(false);
  const [confirm, setConfirm] = useState<'issue' | 'delete' | null>(null);

  async function run(action: () => Promise<unknown>): Promise<boolean> {
    setError(null);
    setSaved(false);
    try {
      await action();
      return true;
    } catch (e) {
      setError((e instanceof ApiError ? ERR[e.code] : undefined) ?? errorKey(e));
      return false;
    }
  }
  const saveDraft = async () => {
    setTried(true);
    const body = toInput(f, lines);
    if (!body) throw new ApiError(400, 'LINES');
    const next = await save.mutateAsync({ id: inv.id, ...body });
    setF(headOf(next));
    setLines(next.lines.map(lineOf));
    setTried(false);
  };
  // Empty due date: the customer terms give it at issue; shown only while the dates are the saved ones.
  const unchangedDates = f.dueDate === (inv.dueDate ?? '') && f.issueDate === inv.issueDate;
  const dueHint =
    f.dueDate || !unchangedDates
      ? undefined
      : inv.termsDueDate
        ? t('invoice.dueAuto', {
            date: dayLabel(inv.termsDueDate, tag, { weekday: undefined, year: 'numeric' }),
          })
        : t('invoice.dueNone');
  const edit = (patch: Partial<typeof f>) => {
    setSaved(false);
    setF({ ...f, ...patch });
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
          required
          className="num"
          value={f.issueDate}
          onChange={(e) => edit({ issueDate: e.target.value })}
        />
        <TextField
          label={t('invoice.dueDate')}
          type="date"
          min={f.issueDate || undefined}
          className="num"
          hint={dueHint}
          value={f.dueDate}
          onChange={(e) => edit({ dueDate: e.target.value })}
        />
        <SelectField
          label={t('invoice.payment')}
          value={f.paymentMethod}
          onChange={(e) => edit({ paymentMethod: e.target.value })}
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
          onChange={(e) => edit({ causale: e.target.value })}
        />
        <label className="flex items-start gap-3 md:col-span-4">
          <input
            type="checkbox"
            className="mt-0.5 h-5 w-5 accent-[var(--sky-ink)]"
            checked={f.bollo}
            onChange={(e) => edit({ bollo: e.target.checked })}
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
            onChange={(e) => edit({ splitPayment: e.target.checked })}
          />
          <span>
            <span className="font-semibold">{t('invoice.splitPayment')}</span>
            <span className="block text-[13px] text-ink-2">{t('invoice.splitPaymentHint')}</span>
          </span>
        </label>
        {/* The server's warning is for the saved dates (SPEC inv. 95). */}
        {inv.warnings.includes('DUE_OVER_60') && unchangedDates && (
          <div className="md:col-span-4">
            <Notice>{t('pay.warn.DUE_OVER_60')}</Notice>
          </div>
        )}
      </Panel>
      <Panel className="p-6">
        <h2 className="mb-1 text-lg font-bold">{t('invoice.lines')}</h2>
        <p className="mb-4 text-[13px] text-ink-3">{t('invoice.regimeHint')}</p>
        <LinesEditor
          lines={lines}
          showProblems={tried}
          onChange={(next) => {
            setSaved(false);
            setLines(next);
          }}
        />
        <Totals inv={inv} />
      </Panel>
      {error && <Notice tone="error">{t(error)}</Notice>}
      {saved && !error && <Notice tone="ok">{t('invoice.saved')}</Notice>}
      <div className="flex flex-wrap justify-end gap-2">
        <Button variant="danger" icon="Delete" onClick={() => setConfirm('delete')}>
          {t('invoice.delete')}
        </Button>
        <Button
          icon="Check"
          disabled={save.isPending}
          onClick={() => void run(saveDraft).then(setSaved)}
        >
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
        error={remove.error ? t(errorKey(remove.error)) : null}
        onClose={() => {
          setConfirm(null);
          remove.reset();
        }}
        onConfirm={() => remove.mutate(inv.id, { onSuccess: () => void navigate('/fatture') })}
      />
    </div>
  );
}
