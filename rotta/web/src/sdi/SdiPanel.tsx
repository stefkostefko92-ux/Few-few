import { useState } from 'react';
import { invoicePdfUrl, type Invoice } from '@/api/invoices';
import { useModule } from '@/api/modules';
import { RESENDABLE, useInvoiceSdi, useSdi, useSendSdi } from '@/api/sdi';
import { can, useSession } from '@/app/session';
import { useI18n } from '@/i18n/I18n';
import { addDays, todayIso } from '@/lib/format';
import { Button } from '@/ui/Button';
import { Dialog } from '@/ui/Dialog';
import { Notice } from '@/ui/Page';
import { Attempt } from './Attempt';
import { sdiErrorKey } from './shared';

/**
 * Изпращането на издадена фактура към SdI през Invoicetronic (SPEC инв. 106). Без модула остава ръчният път.
 * Потвърждението казва средата на ключа; ръчно отметната фактура тръгва само с изричното „не е пратена по друг
 * канал“; след 12 дни от датата уеб-ът предупреждава, без да спира — преценката е на фирмата.
 */
export function SdiPanel({ inv }: { inv: Invoice }) {
  const { t } = useI18n();
  const me = useSession();
  const mod = useModule('SDI');
  const on = mod.row?.enabled === true;
  const subs = useInvoiceSdi(inv.id, true);
  const sdi = useSdi();
  const send = useSendSdi();
  const [open, setOpen] = useState(false);
  const [notElsewhere, setNotElsewhere] = useState(false);
  const list = subs.data ?? [];
  const last = list.at(-1);
  const account = sdi.data?.account ?? null;
  const marked = Boolean(inv.sentAt);
  const late = todayIso() > addDays(inv.issueDate, 12);
  const canSend =
    on && can(me, 'MANAGER') && account !== null && (!last || RESENDABLE.includes(last.status));

  if (!on && list.length === 0)
    return <p className="text-[13px] text-ink-2">{t('invoice.sdiHelp')}</p>;

  const close = () => {
    setOpen(false);
    setNotElsewhere(false);
  };
  const confirm = () =>
    send.mutate(
      { invoiceId: inv.id, ...(marked ? { confirmNotAtSdi: true as const } : {}) },
      { onSuccess: close },
    );

  return (
    <div className="flex flex-col gap-3">
      <h2 className="font-bold">{t('sdi.send.title')}</h2>
      {on && sdi.data && !account && <Notice>{t('sdi.err.SDI_NO_KEY')}</Notice>}
      {list.length > 0 && (
        <ul className="divide-y divide-line">
          {[...list].reverse().map((s) => (
            <Attempt key={s.id} s={s} pdfUrl={invoicePdfUrl(inv.id)} />
          ))}
        </ul>
      )}
      {canSend && (
        <div>
          <Button
            variant="primary"
            icon="Send"
            onClick={() => {
              send.reset();
              setOpen(true);
            }}
          >
            {t(last ? 'sdi.send.again' : 'sdi.send.button')}
          </Button>
        </div>
      )}
      <Dialog
        open={open}
        title={t('sdi.send.confirmTitle')}
        onClose={close}
        closeLabel={t('common.close')}
      >
        <div className="flex flex-col gap-4">
          <p className="text-ink-2">
            {t('sdi.send.confirmText', {
              mode: account ? t(`sdi.mode.${account.mode}`) : '',
            })}
          </p>
          {late && <Notice>{t('sdi.send.late')}</Notice>}
          {marked && (
            <>
              <Notice>{t('sdi.send.markedText')}</Notice>
              <label className="flex items-start gap-2 text-[14px]">
                <input
                  type="checkbox"
                  className="mt-1 h-4 w-4"
                  checked={notElsewhere}
                  onChange={(e) => setNotElsewhere(e.target.checked)}
                />
                <span>{t('sdi.send.markedConfirm')}</span>
              </label>
            </>
          )}
          {send.error && <Notice tone="error">{t(sdiErrorKey(send.error))}</Notice>}
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={close}>
              {t('common.cancel')}
            </Button>
            <Button
              variant="primary"
              icon="Send"
              onClick={confirm}
              disabled={send.isPending || (marked && !notElsewhere)}
            >
              {t('sdi.send.button')}
            </Button>
          </div>
        </div>
      </Dialog>
    </div>
  );
}
