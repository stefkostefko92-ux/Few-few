import { useState } from 'react';
import { Link } from 'react-router';
import { useQueryClient } from '@tanstack/react-query';
import { downloadGet } from '@/api/client';
import { useModule } from '@/api/modules';
import { sdiInboxXmlPath, useSdiInbox, type Received } from '@/api/sdi';
import { useSession } from '@/app/session';
import { useI18n } from '@/i18n/I18n';
import type { MessageKey } from '@/i18n/it';
import { calendarDate, instantDate, sdiErrorKey } from '@/sdi/shared';
import { Button } from '@/ui/Button';
import { Dialog } from '@/ui/Dialog';
import { Chip, Empty, Notice, PageHeader, Panel } from '@/ui/Page';
import { QueryState } from '@/ui/QueryState';

/**
 * Получените фактури (SPEC инв. 106, пасивният цикъл): само данните от списъка; файлът се сваля от Invoicetronic
 * след потвърждение и не остава в Rotta. Поддръжката на платформата вижда списъка, но не сваля.
 */
export function SdiInbox() {
  const { t, tag } = useI18n();
  const me = useSession();
  const mod = useModule('SDI');
  const list = useSdiInbox(true);
  const qc = useQueryClient();
  const [pick, setPick] = useState<Received | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<MessageKey | null>(null);
  const support = Boolean(me.support);
  const canDownload = mod.row?.enabled === true && !support;

  async function download(r: Received) {
    setBusy(true);
    setError(null);
    try {
      const { blob, name } = await downloadGet(sdiInboxXmlPath(r.id));
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = name ?? r.fileName ?? 'fattura.xml';
      a.click();
      URL.revokeObjectURL(url);
      setPick(null);
      await qc.invalidateQueries({ queryKey: ['sdi', 'inbox'] });
    } catch (e) {
      setError(sdiErrorKey(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <PageHeader title={t('sdi.inbox.title')}>
        <Link to="/fatture" className="font-semibold text-sky-ink underline underline-offset-2">
          {t('invoices.title')}
        </Link>
      </PageHeader>
      <p className="mb-6 max-w-3xl text-[14px] text-ink-2">{t('sdi.inbox.lead')}</p>
      <div className="flex flex-col gap-4">
        {mod.row && !mod.row.enabled && <Notice>{t('sdi.off')}</Notice>}
        {support && <Notice>{t('sdi.inbox.supportNo')}</Notice>}
        {!list.data ? (
          <QueryState query={list} />
        ) : list.data.length === 0 ? (
          <Empty icon="ReceiptLong" text={t('sdi.inbox.empty')} />
        ) : (
          <Panel>
            <ul className="divide-y divide-line">
              {list.data.map((r) => (
                <li key={r.id} className="flex flex-wrap items-start gap-4 p-4">
                  <div className="flex min-w-0 flex-1 flex-col gap-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold">
                        {r.supplierName ?? r.supplierVat ?? '—'}
                      </span>
                      {r.carrierId && <Chip tone="sky">{t('sdi.inbox.carrier')}</Chip>}
                      {r.mode === 'TEST' && <Chip tone="muted">{t('sdi.inbox.test')}</Chip>}
                    </div>
                    {r.supplierVat && (
                      <span className="num text-[13px] text-ink-2">{r.supplierVat}</span>
                    )}
                    {r.documents.map((d, i) => (
                      <span key={i} className="text-[14px]">
                        {t('sdi.inbox.doc', {
                          number: d.number ?? '—',
                          date: d.date ? calendarDate(d.date, tag) : '—',
                        })}
                      </span>
                    ))}
                    {r.dateSent && (
                      <span className="text-[13px] text-ink-2">
                        {t('sdi.inbox.received', { date: instantDate(r.dateSent, tag) })}
                      </span>
                    )}
                    {r.fileName && (
                      <span className="num text-[13px] break-all text-ink-3">{r.fileName}</span>
                    )}
                  </div>
                  <div className="flex flex-col items-end gap-1">
                    {canDownload && (
                      <Button
                        small
                        icon="Download"
                        onClick={() => {
                          setError(null);
                          setPick(r);
                        }}
                      >
                        {t('sdi.inbox.download')}
                      </Button>
                    )}
                    {r.downloadedAt && (
                      <span className="text-[13px] text-ink-3">
                        {t('sdi.inbox.downloaded', { date: instantDate(r.downloadedAt, tag) })}
                      </span>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          </Panel>
        )}
      </div>
      <Dialog
        open={pick !== null}
        title={t('sdi.inbox.confirmTitle')}
        onClose={() => setPick(null)}
        closeLabel={t('common.close')}
      >
        <div className="flex flex-col gap-4">
          <p className="text-ink-2">{t('sdi.inbox.confirmText')}</p>
          {error && <Notice tone="error">{t(error)}</Notice>}
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setPick(null)}>
              {t('common.cancel')}
            </Button>
            <Button
              variant="primary"
              icon="Download"
              disabled={busy}
              onClick={() => pick && void download(pick)}
            >
              {t('sdi.inbox.download')}
            </Button>
          </div>
        </div>
      </Dialog>
    </>
  );
}
