import { useId, useState } from 'react';
import { Link } from 'react-router';
import type { Commessa } from '@/api/commesse';
import { routeOf } from '@/commesse/view';
import { useI18n } from '@/i18n/I18n';
import { dayLabel, money } from '@/lib/format';
import { matches } from '@/lib/search';
import { Button } from '@/ui/Button';
import { Icon } from '@/ui/Icon';
import { SearchField } from '@/ui/SearchField';
import { COMMESSA_TYPE } from './usePlanner';

const loadDay = (c: Commessa) => c.loadDate.slice(0, 10);

/**
 * Свободните commesse вдясно от плана (SPEC инв. 85): първо тези с товарене в избрания ден, после по дата.
 * Влачат се върху шофьор и час; „Pianifica“ е пътят без влачене (клавиатура, тъчскрийн).
 */
export function CommessePanel({
  list,
  loading = false,
  day,
  editable,
  onPlan,
}: {
  list: readonly Commessa[];
  /** Still on its way: "nothing to plan" only after the answer. */
  loading?: boolean;
  day: string;
  editable: boolean;
  onPlan: (c: Commessa) => void;
}) {
  const { t, tag } = useI18n();
  const headingId = useId();
  const [query, setQuery] = useState('');
  const first = (c: Commessa) => (loadDay(c) === day ? 0 : 1);
  const rows = [...list]
    .sort(
      (a, b) =>
        first(a) - first(b) ||
        a.loadDate.localeCompare(b.loadDate) ||
        a.year - b.year ||
        a.number - b.number,
    )
    .filter((c) => matches(query, c.code, c.reference, c.customer.name, routeOf(c.stops), c.notes));

  return (
    <aside
      aria-labelledby={headingId}
      className="rounded-3xl border border-line bg-panel p-4 shadow-panel xl:sticky xl:top-4 xl:max-h-[calc(100vh-2rem)] xl:overflow-y-auto"
    >
      <h2 id={headingId} className="text-lg font-bold">
        {t('plan.cm.title')}
      </h2>
      {editable && <p className="mb-3 text-[13px] text-ink-3">{t('plan.cm.hint')}</p>}
      {list.length > 3 && (
        <div className="mb-3">
          <SearchField label={t('common.search')} value={query} onChange={setQuery} />
        </div>
      )}
      {loading ? (
        <p role="status" className="text-[14px] text-ink-3">
          {t('common.loading')}
        </p>
      ) : list.length === 0 ? (
        <p className="text-[14px] text-ink-3">{t('plan.cm.none')}</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {rows.map((c) => (
            <li
              key={c.id}
              draggable={editable}
              onDragStart={(e) => {
                e.dataTransfer.setData(COMMESSA_TYPE, c.id);
                e.dataTransfer.effectAllowed = 'move';
              }}
              className={`rounded-2xl border bg-panel-2 px-3 py-2.5 text-[14px] ${
                loadDay(c) === day ? 'border-amber' : 'border-line'
              } ${editable ? 'cursor-grab active:cursor-grabbing hover:border-ink-3' : ''}`}
            >
              <div className="flex items-baseline justify-between gap-2">
                <span className="flex items-center gap-1">
                  {editable && <Icon name="DragIndicator" size={16} className="text-ink-3" />}
                  <Link to={`/commesse/${c.id}`} className="num font-semibold hover:underline">
                    {c.code}
                  </Link>
                </span>
                <span className="num text-[13px]">
                  {c.priceCents === null ? '' : money(c.priceCents, tag)}
                </span>
              </div>
              <p className="truncate font-semibold">{c.customer.name}</p>
              <p className="truncate text-[13px] text-ink-2">{routeOf(c.stops)}</p>
              <div className="flex items-center justify-between gap-2">
                <p className="min-w-0 truncate text-[12px] text-ink-3 first-letter:uppercase">
                  {t('plan.cm.load', {
                    date: dayLabel(loadDay(c), tag, { weekday: 'short', month: 'short' }),
                  })}
                  {c.reference ? ` · ${c.reference}` : ''}
                </p>
                {editable && (
                  <Button
                    small
                    variant="ghost"
                    icon="Schedule"
                    className="shrink-0"
                    aria-label={t('plan.scheduleCode', { code: c.code })}
                    onClick={() => onPlan(c)}
                  >
                    {t('plan.schedule')}
                  </Button>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </aside>
  );
}
