import { useState } from 'react';
import { useCommesse, type Commessa } from '@/api/commesse';
import { useI18n } from '@/i18n/I18n';
import { dayLabel, money } from '@/lib/format';
import { matches } from '@/lib/search';
import { Button } from '@/ui/Button';
import { Dialog } from '@/ui/Dialog';
import { Empty, Notice } from '@/ui/Page';
import { SearchField } from '@/ui/SearchField';
import { routeOf } from './view';

/** Изборът на свободни commesse за курса (SPEC инв. 84): търсене, отметки, добавяне в реда на товарене. */
export function PickCommesse({
  exclude,
  busy,
  onAdd,
  onClose,
}: {
  exclude: ReadonlySet<string>;
  busy: boolean;
  onAdd: (picked: Commessa[]) => void;
  onClose: () => void;
}) {
  const { t, tag } = useI18n();
  const free = useCommesse({ state: 'DA_PIANIFICARE' });
  const [query, setQuery] = useState('');
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const rows = (free.data ?? [])
    .filter((c) => !exclude.has(c.id))
    .sort((a, b) => a.loadDate.localeCompare(b.loadDate) || a.number - b.number);
  const shown = rows.filter((c) =>
    matches(query, c.code, c.reference, c.customer.name, routeOf(c.stops)),
  );
  const toggle = (id: string) =>
    setPicked((s) => {
      const next = new Set(s);
      if (!next.delete(id)) next.add(id);
      return next;
    });

  return (
    <Dialog open wide title={t('cm.pick.title')} onClose={onClose} closeLabel={t('common.close')}>
      <div className="flex flex-col gap-4">
        <SearchField label={t('common.search')} value={query} onChange={setQuery} />
        {free.isError && <Notice tone="error">{t('error.generic')}</Notice>}
        {free.data && rows.length === 0 && <Empty icon="Inventory2" text={t('cm.pick.empty')} />}
        {shown.length > 0 && (
          <ul className="max-h-[50vh] divide-y divide-line overflow-y-auto rounded-xl border border-line">
            {shown.map((c) => (
              <li key={c.id}>
                <label className="flex cursor-pointer flex-wrap items-center gap-3 px-3 py-2 hover:bg-panel-2">
                  <input
                    type="checkbox"
                    className="h-5 w-5 accent-[var(--sky)]"
                    checked={picked.has(c.id)}
                    onChange={() => toggle(c.id)}
                  />
                  <span className="num w-20 font-semibold">{c.code}</span>
                  <span className="num w-28 text-ink-2 first-letter:uppercase">
                    {dayLabel(c.loadDate.slice(0, 10), tag, { weekday: 'short', month: 'short' })}
                  </span>
                  <span className="min-w-0 flex-1">
                    {c.customer.name}
                    <span className="block text-[13px] text-ink-3">{routeOf(c.stops)}</span>
                  </span>
                  <span className="num">
                    {c.priceCents === null ? '—' : money(c.priceCents, tag)}
                  </span>
                </label>
              </li>
            ))}
          </ul>
        )}
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button
            variant="primary"
            icon="Add"
            disabled={picked.size === 0 || busy}
            onClick={() => onAdd(rows.filter((c) => picked.has(c.id)))}
          >
            {t('cm.pick.add', { n: picked.size })}
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
