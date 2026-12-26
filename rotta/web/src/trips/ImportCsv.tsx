import { useState } from 'react';
import { ApiError } from '@/api/client';
import { checkImport, IMPORT_TEMPLATE, useImportTrips, type ImportError } from '@/api/portal';
import { useI18n } from '@/i18n/I18n';
import type { MessageKey } from '@/i18n/it';
import { readCsvFile } from '@/lib/csvFile';
import { money } from '@/lib/format';
import { Button } from '@/ui/Button';
import { Dialog } from '@/ui/Dialog';
import { Notice } from '@/ui/Page';

/** Вносът от CSV (SPEC инв. 74 и 84): първо проверка, после всичко наведнъж. */
const fileInput =
  'block text-[14px] text-ink-2 file:mr-3 file:h-10 file:cursor-pointer file:rounded-full file:border file:border-line-strong file:bg-panel file:px-4 file:font-semibold file:text-ink hover:file:bg-road';

/** Проверката на файла, обща за курсовете и commesse: колко, грешките и първите редове. */
export interface CsvCheck {
  count: number;
  stops: number;
  errors: ImportError[];
  preview: {
    date: string;
    reference: string | null;
    customerName: string | null;
    priceCents: number | null;
    stops: number;
  }[];
}
export interface CsvDone {
  count: number;
  stops: number;
}

export interface CsvImportProps {
  onClose: () => void;
  texts: { title: MessageKey; lead: MessageKey; ready: MessageKey; done: MessageKey };
  check: (text: string) => Promise<CsvCheck>;
  run: { mutateAsync: (text: string) => Promise<CsvDone>; isPending: boolean };
  fileName: string;
}

/** Вносът на курсове от поръчки в CSV (SPEC инв. 74). */
export function ImportCsv({ onClose }: { onClose: () => void }) {
  const run = useImportTrips();
  return (
    <CsvImportDialog
      onClose={onClose}
      texts={{
        title: 'import.title',
        lead: 'import.lead',
        ready: 'import.ready',
        done: 'import.done',
      }}
      check={(text) =>
        checkImport(text).then((r) => ({ ...r, count: r.trips, preview: r.preview }))
      }
      run={{
        mutateAsync: (text) => run.mutateAsync(text).then((r) => ({ ...r, count: r.trips })),
        isPending: run.isPending,
      }}
      fileName="rotta-import.csv"
    />
  );
}

export function CsvImportDialog({
  onClose,
  texts,
  check: checkFile,
  run,
  fileName,
}: CsvImportProps) {
  const { t, tag } = useI18n();
  const [text, setText] = useState<string | null>(null);
  const [check, setCheck] = useState<CsvCheck | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<CsvDone | null>(null);
  const template = `data:text/csv;charset=utf-8,${encodeURIComponent(IMPORT_TEMPLATE)}`;

  async function pick(file: File | undefined) {
    setCheck(null);
    setError(null);
    setDone(null);
    if (!file) return;
    const body = await readCsvFile(file);
    setText(body);
    try {
      setCheck(await checkFile(body));
    } catch (e) {
      setError(
        e instanceof ApiError && e.code === 'TOO_LARGE' ? t('import.tooLarge') : t('error.generic'),
      );
    }
  }

  return (
    <Dialog open title={t(texts.title)} onClose={onClose} closeLabel={t('common.close')} wide>
      <div className="flex flex-col gap-4">
        <p className="text-[14px] text-ink-2">{t(texts.lead)}</p>
        <a
          href={template}
          download={fileName}
          className="font-semibold text-sky-ink hover:underline"
        >
          {t('import.template')}
        </a>
        <div>
          <label htmlFor="import-file" className="mb-1 block text-[13px] font-semibold text-ink-2">
            {t('import.file')}
          </label>
          <input
            id="import-file"
            type="file"
            accept=".csv,text/csv"
            className={fileInput}
            onChange={(e) => void pick(e.target.files?.[0])}
          />
        </div>
        {error && <Notice tone="error">{error}</Notice>}
        {check && check.errors.length > 0 && (
          <div
            role="alert"
            className="rounded-2xl bg-danger-soft px-4 py-3 text-[14px] text-danger"
          >
            <p className="font-semibold">{t('import.errors', { n: check.errors.length })}</p>
            <ul className="mt-1 max-h-48 list-disc overflow-y-auto pl-5">
              {check.errors.map((e) => (
                <li key={`${e.line}-${e.field}-${e.code}`}>
                  {t('import.errorLine', {
                    line: e.line,
                    field: e.field,
                    code: t(`import.code.${e.code}` as never),
                  })}
                </li>
              ))}
            </ul>
          </div>
        )}
        {check && check.errors.length === 0 && (
          <>
            <Notice tone="ok">
              {t(texts.ready, { count: check.count, trips: check.count, stops: check.stops })}
            </Notice>
            <ul className="divide-y divide-line rounded-xl border border-line text-[14px]">
              {check.preview.map((p, i) => (
                <li key={i} className="num flex flex-wrap gap-3 px-3 py-2">
                  <span className="w-24">
                    {new Date(p.date).toLocaleDateString(tag, { timeZone: 'UTC' })}
                  </span>
                  <span className="flex-1">
                    {[p.reference, p.customerName].filter(Boolean).join(' · ') || '—'}
                  </span>
                  <span>{t('import.stops', { n: p.stops })}</span>
                  <span className="w-24 text-right">
                    {p.priceCents === null ? '—' : money(p.priceCents, tag)}
                  </span>
                </li>
              ))}
            </ul>
          </>
        )}
        {done && (
          <Notice tone="ok">
            {t(texts.done, { count: done.count, trips: done.count, stops: done.stops })}
          </Notice>
        )}
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>
            {t('common.close')}
          </Button>
          <Button
            variant="primary"
            icon="Upload"
            disabled={!text || !check || check.errors.length > 0 || run.isPending || Boolean(done)}
            onClick={() =>
              void run
                .mutateAsync(text ?? '')
                .then(setDone)
                .catch(() => setError(t('error.generic')))
            }
          >
            {t('import.run')}
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
