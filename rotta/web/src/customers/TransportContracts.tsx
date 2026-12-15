import { useState, type FormEvent } from 'react';
import { ApiError } from '@/api/client';
import {
  CONTRACT_ELEMENTS,
  missingElements,
  useAddContract,
  useContracts,
  useDeleteContract,
  type ContractElement,
  type TransportContract,
} from '@/api/contracts';
import { errorKey } from '@/api/errors';
import { useI18n } from '@/i18n/I18n';
import type { MessageKey } from '@/i18n/it';
import { todayIso } from '@/lib/format';
import { Button } from '@/ui/Button';
import { Confirm } from '@/ui/Confirm';
import { Dialog } from '@/ui/Dialog';
import { TextField } from '@/ui/Field';
import { Chip, Notice } from '@/ui/Page';
import { QueryState } from '@/ui/QueryState';
import { PaymentTerms } from './PaymentTerms';

const short = (tag: string, iso: string) =>
  new Date(`${iso}T00:00:00Z`).toLocaleDateString(tag, { timeZone: 'UTC' });

/**
 * Договорите за превоз с един клиент (SPEC инв. 90): писмен ли е и кои букви от чл. 6, ал. 3 D.Lgs. 286/2005 има,
 * съгласието за subvezione (чл. 6-ter) и условията на плащане (инв. 95). Rotta записва избора на потребителя;
 * липсваща буква само се казва (ал. 6), без да се решава вместо него.
 */
export function TransportContracts({
  customer,
  onClose,
}: {
  customer: { id: string; name: string; paymentDays?: number | null; paymentEndOfMonth?: boolean };
  onClose: () => void;
}) {
  const { t, tag } = useI18n();
  const list = useContracts(customer.id);
  const add = useAddContract(customer.id);
  const remove = useDeleteContract(customer.id);
  const [validFrom, setValidFrom] = useState(todayIso());
  const [written, setWritten] = useState(false);
  const [elements, setElements] = useState<ContractElement[]>([]);
  const [note, setNote] = useState('');
  const [consent, setConsent] = useState(false);
  const [error, setError] = useState<MessageKey | null>(null);
  const [deleting, setDeleting] = useState<TransportContract | null>(null);
  const missing = written ? missingElements(elements) : [];

  const toggle = (e: ContractElement) =>
    setElements((xs) => (xs.includes(e) ? xs.filter((x) => x !== e) : [...xs, e]));

  async function submit(ev: FormEvent) {
    ev.preventDefault();
    setError(null);
    try {
      await add.mutateAsync({
        validFrom,
        written,
        elements: CONTRACT_ELEMENTS.filter((e) => elements.includes(e)),
        note: note.trim() || null,
        subcontractConsent: consent,
      });
      setWritten(false);
      setElements([]);
      setNote('');
      setConsent(false);
    } catch (e) {
      setError(
        e instanceof ApiError && e.code === 'CONTRACT_EXISTS'
          ? 'contracts.err.CONTRACT_EXISTS'
          : errorKey(e),
      );
    }
  }

  return (
    <Dialog
      open
      wide
      title={t('contracts.title', { name: customer.name })}
      onClose={onClose}
      closeLabel={t('common.close')}
    >
      <div className="flex flex-col gap-5">
        <p className="text-[14px] text-ink-2">{t('contracts.lead')}</p>
        <QueryState query={list} />
        {list.data && list.data.length === 0 && <Notice>{t('contracts.empty')}</Notice>}
        {list.data && list.data.length > 0 && (
          <ul className="divide-y divide-line rounded-2xl border border-line">
            {list.data.map((c) => (
              <li key={c.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-3">
                <span className="num w-28 font-semibold">{short(tag, c.validFrom)}</span>
                <Chip tone={c.written ? 'ok' : 'live'}>
                  {c.written ? t('contracts.written') : t('contracts.notWritten')}
                </Chip>
                {c.subcontractConsent && <Chip tone="sky">{t('contracts.consentChip')}</Chip>}
                <span className="min-w-0 flex-1 text-[13px] text-ink-2">
                  {c.elements.length
                    ? t('contracts.letters', { list: c.elements.join(', ') })
                    : t('contracts.noLetters')}
                  {c.note && <span className="block text-ink-3">{c.note}</span>}
                </span>
                <Button small variant="ghost" icon="Delete" onClick={() => setDeleting(c)}>
                  {t('contracts.delete')}
                </Button>
              </li>
            ))}
          </ul>
        )}
        <form onSubmit={submit} noValidate className="flex flex-col gap-4 rounded-2xl bg-road p-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <TextField
              label={t('contracts.validFrom')}
              type="date"
              required
              className="num"
              value={validFrom}
              onChange={(e) => setValidFrom(e.target.value)}
            />
            <label className="flex items-center gap-3 sm:pt-6">
              <input
                type="checkbox"
                className="h-5 w-5 accent-[var(--sky-ink)]"
                checked={written}
                onChange={(e) => setWritten(e.target.checked)}
              />
              <span className="font-semibold">{t('contracts.written')}</span>
            </label>
          </div>
          <fieldset>
            <legend className="mb-2 text-[13px] font-semibold text-ink-2">
              {t('contracts.elements')}
            </legend>
            <div className="flex flex-wrap gap-x-5 gap-y-2">
              {CONTRACT_ELEMENTS.map((e) => (
                <label key={e} className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    className="h-5 w-5 accent-[var(--sky-ink)]"
                    checked={elements.includes(e)}
                    onChange={() => toggle(e)}
                  />
                  <span>{t('contracts.letter', { l: e })}</span>
                </label>
              ))}
            </div>
          </fieldset>
          {missing.length > 0 && (
            <div className="flex flex-wrap items-center gap-3 rounded-2xl bg-amber-soft px-4 py-3 text-[14px] text-amber">
              <span role="status" className="min-w-0 flex-1 font-semibold">
                {t('contracts.missing', { list: missing.join(', ') })}
              </span>
              <Button small onClick={() => setWritten(false)}>
                {t('contracts.markNotWritten')}
              </Button>
            </div>
          )}
          <label className="flex items-start gap-3">
            <input
              type="checkbox"
              className="mt-0.5 h-5 w-5 accent-[var(--sky-ink)]"
              checked={consent}
              onChange={(e) => setConsent(e.target.checked)}
            />
            <span>{t('contracts.consent')}</span>
          </label>
          <TextField
            label={t('contracts.note')}
            maxLength={500}
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
          <p className="text-[13px] text-ink-3">{t('contracts.hint')}</p>
          {error && <Notice tone="error">{t(error)}</Notice>}
          <div className="flex justify-end">
            <Button
              type="submit"
              variant="primary"
              icon="Add"
              disabled={add.isPending || !validFrom}
            >
              {t('contracts.add')}
            </Button>
          </div>
        </form>
        <PaymentTerms customer={customer} />
      </div>
      <Confirm
        open={deleting !== null}
        title={t('contracts.delete')}
        text={t('contracts.deleteConfirm')}
        action={t('contracts.delete')}
        cancel={t('common.cancel')}
        close={t('common.close')}
        busy={remove.isPending}
        error={remove.error ? t(errorKey(remove.error)) : null}
        onClose={() => {
          setDeleting(null);
          remove.reset();
        }}
        onConfirm={() =>
          deleting && remove.mutate(deleting.id, { onSuccess: () => setDeleting(null) })
        }
      />
    </Dialog>
  );
}
