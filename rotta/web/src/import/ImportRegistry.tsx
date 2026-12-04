import { useRef, useState } from 'react';
import { ApiError } from '@/api/client';
import { errorKey } from '@/api/errors';
import {
  checkRegistryImport,
  useRegistryImport,
  type RegistryDryRun,
  type RegistryImportError,
  type RegistryResult,
} from '@/api/registryImport';
import { useI18n } from '@/i18n/I18n';
import type { MessageKey } from '@/i18n/it';
import { readCsvFile } from '@/lib/csvFile';
import { Button } from '@/ui/Button';
import { Dialog } from '@/ui/Dialog';
import { Chip, Notice } from '@/ui/Page';
import { REGISTRY_FIELDS, REGISTRY_TEMPLATES, type RegistryKind } from './templates';

/**
 * Пренасянето от друг софтуер (SPEC инв. 82): файл → колоните, познати по заглавието, с избор на полето за
 * всяка → проверка → внос. Всяка промяна на съответствието пита сървъра наново: проверката е само там. Важи само
 * отговорът на последната заявка — закъснял отговор за по-стар избор не описва избраните колони.
 */
const fileInput =
  'block text-[14px] text-ink-2 file:mr-3 file:h-10 file:cursor-pointer file:rounded-full file:border file:border-line-strong file:bg-panel file:px-4 file:font-semibold file:text-ink hover:file:bg-road';
const CODES = [
  'REQUIRED',
  'INVALID',
  'DUPLICATE_IN_FILE',
  'MISSING_COLUMN',
  'EMPTY',
  'TOO_MANY_ROWS',
  'TOO_MANY_COLUMNS',
  'DRIVER_LIMIT',
] as const;
const isCode = (c: string): c is (typeof CODES)[number] => (CODES as readonly string[]).includes(c);

/** What the server can refuse a whole file for; a row's problems come back as a list instead. */
const FAILURE: Record<string, MessageKey> = {
  TOO_LARGE: 'reg.tooLarge',
  DRIVER_LIMIT: 'reg.code.DRIVER_LIMIT',
  EMPTY_BODY: 'reg.code.EMPTY',
  BAD_COLUMNS: 'reg.badColumns',
};

export function ImportRegistry({ kind, onClose }: { kind: RegistryKind; onClose: () => void }) {
  const { t } = useI18n();
  const importRun = useRegistryImport(kind);
  const [text, setText] = useState<string | null>(null);
  const [check, setCheck] = useState<RegistryDryRun | null>(null);
  const [columns, setColumns] = useState<(string | null)[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<RegistryResult | null>(null);
  const [checking, setChecking] = useState(false);
  const latest = useRef(0);
  const fields: readonly string[] = REGISTRY_FIELDS[kind];
  const fieldLabel = (f: string) =>
    fields.includes(f) ? t(`reg.field.${f}` as MessageKey) : f || t('reg.file.whole');
  const failure = (e: unknown) =>
    setError(t((e instanceof ApiError ? FAILURE[e.code] : undefined) ?? errorKey(e)));

  async function verify(body: string, cols: (string | null)[] | null) {
    const id = ++latest.current;
    setError(null);
    setDone(null);
    setChecking(true);
    try {
      const result = await checkRegistryImport(kind, body, cols);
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
      setError(t('reg.unreadable'));
      return;
    }
    setText(body);
    await verify(body, null);
  }

  /** Едно поле — една колона: избраното се маха от колоната, която го е имала. Основата е последният избор. */
  function choose(index: number, field: string | null) {
    if (!check || text === null) return;
    const base = columns ?? check.columns.map((c) => c.field);
    const next = base.map((f, i) =>
      i === index ? field : field !== null && f === field ? null : f,
    );
    setColumns(next);
    void verify(text, next);
  }

  /** Сървърът намери грешки или нови записи при самия внос: файлът се проверява наново. */
  async function run() {
    if (text === null) return;
    try {
      setDone(await importRun.mutateAsync({ text, columns }));
    } catch (e) {
      if (!(e instanceof ApiError) || (e.code !== 'IMPORT_ERRORS' && e.code !== 'CONFLICT')) {
        failure(e);
        return;
      }
      await verify(text, columns);
      if (e.code === 'CONFLICT') setError(t('reg.conflict'));
    }
  }

  const describe = (e: RegistryImportError) => {
    const code = isCode(e.code) ? t(`reg.code.${e.code}`) : e.code;
    return e.line === 0
      ? t('reg.errorFile', { field: fieldLabel(e.field), code })
      : t('reg.errorLine', { line: e.line, field: fieldLabel(e.field), code });
  };

  return (
    <Dialog
      open
      title={t(`reg.title.${kind}`)}
      onClose={onClose}
      closeLabel={t('common.close')}
      wide
    >
      <div className="flex flex-col gap-4">
        <p className="text-[14px] text-ink-2">{t('reg.lead')}</p>
        {kind === 'drivers' && <p className="text-[14px] text-ink-2">{t('reg.lead.drivers')}</p>}
        <a
          href={`data:text/csv;charset=utf-8,${encodeURIComponent(REGISTRY_TEMPLATES[kind])}`}
          download={`rotta-${kind}.csv`}
          className="font-semibold text-sky-ink hover:underline"
        >
          {t('reg.template')}
        </a>
        <div>
          <label
            htmlFor="registry-file"
            className="mb-1 block text-[13px] font-semibold text-ink-2"
          >
            {t('reg.file')}
          </label>
          <input
            id="registry-file"
            type="file"
            accept=".csv,text/csv"
            className={fileInput}
            onChange={(e) => void pick(e.target.files?.[0])}
          />
        </div>
        {error && <Notice tone="error">{error}</Notice>}
        {check && check.columns.length > 0 && (
          <section aria-labelledby="registry-columns">
            <h3 id="registry-columns" className="mb-2 text-[14px] font-semibold">
              {t('reg.columns')}
            </h3>
            <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] gap-x-3 gap-y-2 text-[14px]">
              <span className="text-[13px] text-ink-3">{t('reg.column.header')}</span>
              <span className="text-[13px] text-ink-3">{t('reg.column.field')}</span>
              {check.columns.map((c, i) => (
                <div key={i} className="contents">
                  <span className="truncate self-center font-semibold">{c.header || '—'}</span>
                  <select
                    aria-label={`${t('reg.column.field')}: ${c.header}`}
                    className="h-9 min-w-0 rounded-xl border border-line-strong bg-panel px-2"
                    value={(columns ? columns[i] : c.field) ?? ''}
                    onChange={(e) => choose(i, e.target.value || null)}
                  >
                    <option value="">{t('reg.column.skip')}</option>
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
            <p className="font-semibold">{t('reg.errors', { n: check.errors.length })}</p>
            <ul className="mt-1 max-h-48 list-disc overflow-y-auto pl-5">
              {check.errors.map((e) => (
                <li key={`${e.line}-${e.field}-${e.code}`}>{describe(e)}</li>
              ))}
            </ul>
          </div>
        )}
        {check && check.errors.length === 0 && !done && (
          <Notice tone="ok">
            {t('reg.ready', { create: check.create, existing: check.existing })}
          </Notice>
        )}
        {check && check.preview.length > 0 && (
          <section aria-label={t('reg.preview')}>
            <ul className="divide-y divide-line rounded-xl border border-line text-[14px]">
              {check.preview.map((p) => (
                <li key={p.line} className="flex flex-wrap items-center gap-3 px-3 py-2">
                  <span className="num w-10 text-ink-3">{p.line}</span>
                  <span className="min-w-0 flex-1 truncate">
                    {fields
                      .map((f) => p.values[f])
                      .filter(Boolean)
                      .join(' · ')}
                  </span>
                  {p.existing && <Chip tone="muted">{t('reg.existing')}</Chip>}
                </li>
              ))}
            </ul>
          </section>
        )}
        {done && (
          <Notice tone="ok">
            {t('reg.done', { created: done.created, existing: done.existing })}
          </Notice>
        )}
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
              check.create === 0 ||
              !text ||
              importRun.isPending ||
              Boolean(done)
            }
            onClick={() => void run()}
          >
            {t('reg.run')}
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
