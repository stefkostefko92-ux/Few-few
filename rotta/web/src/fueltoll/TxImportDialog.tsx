import { useRef, useState } from 'react';
import { ApiError } from '@/api/client';
import { errorKey } from '@/api/errors';
import {
  TX_FIELDS,
  TX_KINDS,
  checkTxImport,
  useTxImport,
  type TxDryRun,
  type TxImportError,
  type TxKind,
  type TxResult,
} from '@/api/fuelToll';
import { useI18n } from '@/i18n/I18n';
import type { MessageKey } from '@/i18n/it';
import { money } from '@/lib/format';
import { readCsvFile } from '@/lib/csvFile';
import { Button } from '@/ui/Button';
import { Dialog } from '@/ui/Dialog';
import { Segmented } from '@/ui/Field';
import { Notice } from '@/ui/Page';
import { litersOf } from './format';

/**
 * Вносът от файла на издателя на картите или на пътните такси (SPEC инв. 103): файл → колоните, познати по
 * заглавието, с избор на полето за всяка → проверка на сървъра → внос. Важи само отговорът на последната заявка.
 */
const fileInput =
  'block text-[14px] text-ink-2 file:mr-3 file:h-10 file:cursor-pointer file:rounded-full file:border file:border-line-strong file:bg-panel file:px-4 file:font-semibold file:text-ink hover:file:bg-road';
const CODES = [
  'REQUIRED',
  'INVALID',
  'UNKNOWN_VEHICLE',
  'DUPLICATE_IN_FILE',
  'MISSING_COLUMN',
  'EMPTY',
  'TOO_MANY_ROWS',
  'TOO_MANY_COLUMNS',
] as const;
const isCode = (c: string): c is (typeof CODES)[number] => (CODES as readonly string[]).includes(c);
/** Отказ за целия файл; грешките по ред идват като списък. */
const FAILURE: Record<string, MessageKey> = {
  TOO_LARGE: 'ftx.err.tooLarge',
  EMPTY_BODY: 'ftx.code.EMPTY',
  BAD_COLUMNS: 'ftx.err.badColumns',
  NOTHING_NEW: 'ftx.err.nothingNew',
};

export function TxImportDialog({ onClose }: { onClose: () => void }) {
  const { t, tag } = useI18n();
  const run = useTxImport();
  const [kind, setKind] = useState<TxKind>('FUEL');
  const [text, setText] = useState<string | null>(null);
  const [check, setCheck] = useState<TxDryRun | null>(null);
  const [columns, setColumns] = useState<(string | null)[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<TxResult | null>(null);
  const [checking, setChecking] = useState(false);
  const latest = useRef(0);
  const fields = TX_FIELDS[kind];
  const fieldLabel = (f: string) => (f ? t(`ftx.field.${f}` as MessageKey) : t('ftx.file.whole'));
  const failure = (e: unknown) =>
    setError(t((e instanceof ApiError ? FAILURE[e.code] : undefined) ?? errorKey(e)));

  async function verify(k: TxKind, body: string, cols: (string | null)[] | null) {
    const id = ++latest.current;
    setError(null);
    setDone(null);
    setChecking(true);
    try {
      const result = await checkTxImport(k, body, cols);
      if (id === latest.current) setCheck(result);
    } catch (e) {
      if (id !== latest.current) return;
      setCheck(null);
      failure(e);
    } finally {
      if (id === latest.current) setChecking(false);
    }
  }

  async function pick(file: File | undefined) {
    latest.current++;
    setCheck(null);
    setColumns(null);
    setText(null);
    if (!file) return;
    let body: string;
    try {
      body = await readCsvFile(file);
    } catch {
      setError(t('ftx.err.unreadable'));
      return;
    }
    setText(body);
    await verify(kind, body, null);
  }

  /** Другият вид има други полета: колоните се познават наново. */
  function switchKind(k: TxKind) {
    setKind(k);
    setColumns(null);
    if (text !== null) void verify(k, text, null);
  }

  function choose(index: number, field: string | null) {
    if (!check || text === null) return;
    const base = columns ?? check.columns.map((c) => c.field);
    const next = base.map((f, i) =>
      i === index ? field : field !== null && f === field ? null : f,
    );
    setColumns(next);
    void verify(kind, text, next);
  }

  async function submit() {
    if (text === null) return;
    try {
      setDone(await run.mutateAsync({ kind, text, columns }));
    } catch (e) {
      if (e instanceof ApiError && e.code === 'IMPORT_ERRORS') {
        await verify(kind, text, columns);
        return;
      }
      failure(e);
    }
  }

  const describe = (e: TxImportError) => {
    const code = isCode(e.code) ? t(`ftx.code.${e.code}`) : e.code;
    return e.line === 0
      ? t('ftx.errorFile', { field: fieldLabel(e.field), code })
      : t('ftx.errorLine', { line: e.line, field: fieldLabel(e.field), code });
  };

  return (
    <Dialog
      open
      title={t('ftx.import.title')}
      onClose={onClose}
      closeLabel={t('common.close')}
      wide
    >
      <div className="flex flex-col gap-4">
        <p className="text-[14px] text-ink-2">{t('ftx.import.lead')}</p>
        <Segmented<TxKind>
          label={t('ftx.import.kind')}
          value={kind}
          onChange={switchKind}
          options={TX_KINDS.map((k) => ({ value: k, label: t(`ftx.kind.${k}`) }))}
        />
        <div>
          <label htmlFor="tx-file" className="mb-1 block text-[13px] font-semibold text-ink-2">
            {t('ftx.import.file')}
          </label>
          <input
            id="tx-file"
            type="file"
            accept=".csv,text/csv"
            className={fileInput}
            onChange={(e) => void pick(e.target.files?.[0])}
          />
        </div>
        {error && <Notice tone="error">{error}</Notice>}
        {check && check.columns.length > 0 && (
          <section aria-labelledby="tx-columns">
            <h3 id="tx-columns" className="mb-2 text-[14px] font-semibold">
              {t('ftx.import.columns')}
            </h3>
            <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] gap-x-3 gap-y-2 text-[14px]">
              <span className="text-[13px] text-ink-3">{t('ftx.import.header')}</span>
              <span className="text-[13px] text-ink-3">{t('ftx.import.field')}</span>
              {check.columns.map((c, i) => (
                <div key={i} className="contents">
                  <span className="truncate self-center font-semibold">{c.header || '—'}</span>
                  <select
                    aria-label={`${t('ftx.import.field')}: ${c.header}`}
                    className="h-9 min-w-0 rounded-xl border border-line-strong bg-panel px-2"
                    value={(columns ? columns[i] : c.field) ?? ''}
                    onChange={(e) => choose(i, e.target.value || null)}
                  >
                    <option value="">{t('ftx.import.skip')}</option>
                    {fields.map((f) => (
                      <option key={f} value={f}>
                        {fieldLabel(f)}
                      </option>
                    ))}
                  </select>
                </div>
              ))}
            </div>
          </section>
        )}
        {check && check.errors.length > 0 && (
          <div
            role="alert"
            className="rounded-2xl bg-danger-soft px-4 py-3 text-[14px] text-danger"
          >
            <p className="font-semibold">{t('ftx.import.errors', { n: check.errors.length })}</p>
            <ul className="mt-1 max-h-48 list-disc overflow-y-auto pl-5">
              {check.errors.map((e) => (
                <li key={`${e.line}-${e.field}-${e.code}`}>{describe(e)}</li>
              ))}
            </ul>
          </div>
        )}
        {check && check.errors.length === 0 && !done && (
          <Notice tone="ok">
            {/* Литрите за гориво: грешно прочетен десетичен знак се вижда, преди да се внесе. */}
            {t(kind === 'FUEL' ? 'ftx.import.readyFuel' : 'ftx.import.ready', {
              n: check.records,
              sum: money(check.netCents, tag),
              l: litersOf(check.ml, tag),
              dup: check.duplicates,
            })}
          </Notice>
        )}
        {done && (
          <Notice tone="ok">
            {t('ftx.import.done', { n: done.imported, dup: done.duplicates })}
          </Notice>
        )}
        <p className="text-[13px] text-ink-3">{t('ftx.import.privacy')}</p>
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>
            {t('common.close')}
          </Button>
          <Button
            variant="primary"
            icon="Upload"
            disabled={
              !check ||
              checking ||
              check.errors.length > 0 ||
              check.records === 0 ||
              !text ||
              run.isPending ||
              Boolean(done)
            }
            onClick={() => void submit()}
          >
            {t('ftx.import.run')}
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
