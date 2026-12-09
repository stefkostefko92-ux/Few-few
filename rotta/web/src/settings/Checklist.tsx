import { useEffect, useState, type FormEvent } from 'react';
import { useChecklist, useSaveChecklist } from '@/api/checklist';
import { can, useSession } from '@/app/session';
import { useI18n } from '@/i18n/I18n';
import { Button } from '@/ui/Button';
import { Icon } from '@/ui/Icon';
import { Notice } from '@/ui/Page';

type Row = { key: number; text: string; critical: boolean };
const MAX = 40;

/** Чеклистът преди тръгване (SPEC инв. 58): MANAGER+ го пише, останалите го виждат. */
export function ChecklistEditor() {
  const { t } = useI18n();
  const me = useSession();
  const editable = can(me, 'MANAGER');
  const current = useChecklist();
  const save = useSaveChecklist();
  const [rows, setRows] = useState<Row[]>([]);
  const [required, setRequired] = useState(false);
  const [nextKey, setNextKey] = useState(1);

  useEffect(() => {
    if (current.data === undefined) return;
    const items = current.data?.items ?? [];
    setRows(items.map((i, n) => ({ key: n + 1, text: i.text, critical: i.critical })));
    setRequired(current.data?.required ?? false);
    setNextKey(items.length + 1);
  }, [current.data]);

  const edit = (key: number, patch: Partial<Row>) =>
    setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  async function submit(e: FormEvent) {
    e.preventDefault();
    save.reset();
    try {
      await save.mutateAsync({
        required,
        items: rows
          .map((r) => ({ text: r.text.trim(), critical: r.critical }))
          .filter((r) => r.text),
      });
    } catch {
      // The notice below shows it (save.isError).
    }
  }

  if (current.isPending) return <p className="text-ink-3">{t('common.loading')}</p>;
  if (!editable) {
    const items = current.data?.items ?? [];
    return items.length ? (
      <ol className="list-decimal pl-5 text-[14px]">
        {items.map((i) => (
          <li key={i.id}>
            {i.text}
            {i.critical && <span className="ml-2 text-danger">{t('checklist.critical')}</span>}
          </li>
        ))}
      </ol>
    ) : (
      <p className="text-ink-2">{t('checklist.empty')}</p>
    );
  }
  return (
    <form onSubmit={submit} className="flex max-w-3xl flex-col gap-4">
      <p className="text-[14px] text-ink-2">{t('checklist.lead')}</p>
      <ol className="flex flex-col gap-2">
        {rows.map((r, n) => (
          <li key={r.key} className="flex flex-wrap items-center gap-3">
            <span className="num w-6 text-right text-ink-3">{n + 1}.</span>
            <input
              aria-label={t('checklist.question', { n: n + 1 })}
              value={r.text}
              maxLength={200}
              onChange={(e) => edit(r.key, { text: e.target.value })}
              className="h-10 min-w-0 flex-1 rounded-xl border border-line-strong bg-panel-2 px-3"
            />
            <label className="flex items-center gap-2 text-[14px]">
              <input
                type="checkbox"
                className="h-5 w-5 accent-[var(--sky-ink)]"
                checked={r.critical}
                onChange={(e) => edit(r.key, { critical: e.target.checked })}
              />
              {t('checklist.critical')}
            </label>
            <button
              type="button"
              onClick={() => setRows((rs) => rs.filter((x) => x.key !== r.key))}
              aria-label={t('checklist.remove', { n: n + 1 })}
              className="grid h-9 w-9 place-items-center rounded-full text-ink-3 hover:bg-road"
            >
              <Icon name="Delete" size={18} />
            </button>
          </li>
        ))}
      </ol>
      {rows.length < MAX && (
        <div>
          <Button
            icon="Add"
            onClick={() => {
              setRows((rs) => [...rs, { key: nextKey, text: '', critical: false }]);
              setNextKey((k) => k + 1);
            }}
          >
            {t('checklist.add')}
          </Button>
        </div>
      )}
      <label className="flex items-center gap-3">
        <input
          type="checkbox"
          className="h-5 w-5 accent-[var(--sky-ink)]"
          checked={required}
          onChange={(e) => setRequired(e.target.checked)}
        />
        <span className="font-semibold">{t('checklist.required')}</span>
      </label>
      {save.isSuccess && <Notice tone="ok">{t('checklist.saved')}</Notice>}
      {save.isError && <Notice tone="error">{t('error.validation')}</Notice>}
      <div>
        <Button type="submit" variant="primary" disabled={save.isPending}>
          {t('common.save')}
        </Button>
      </div>
    </form>
  );
}
