import { useEffect, useState } from 'react';
import { ApiError } from '@/api/client';
import { errorKey } from '@/api/errors';
import {
  KM_SOON,
  urgencyOf,
  useDeadlines,
  useDeleteDeadline,
  useDoneDeadline,
  useUpdateDeadline,
  type Deadline,
  type Subject,
} from '@/api/deadlines';
import { can, useSession } from '@/app/session';
import { DeadlineDialog } from '@/deadlines/DeadlineDialog';
import { OpenItems } from '@/payments/OpenItems';
import { DueVouchers } from '@/pallets/DueVouchers';
import { Settle } from '@/ui/Settle';
import { useI18n } from '@/i18n/I18n';
import type { MessageKey } from '@/i18n/it';
import { matches } from '@/lib/search';
import { Button } from '@/ui/Button';
import { Confirm } from '@/ui/Confirm';
import { Segmented } from '@/ui/Field';
import { SearchField } from '@/ui/SearchField';
import { Chip, Empty, Notice, PageHeader, Panel } from '@/ui/Page';
import { QueryState } from '@/ui/QueryState';

/** Сроковете (SPEC инв. 68): изтекли, до 30 дни, по-нататък; напомнянията тръгват по имейл сами. */
type Filter = 'all' | Subject;

function When({ d }: { d: Deadline }) {
  const { t } = useI18n();
  const n = d.daysLeft;
  if (n < 0) return <Chip tone="danger">{t('dl.days.overdue', { n: -n })}</Chip>;
  if (n === 0) return <Chip tone="danger">{t('dl.days.today')}</Chip>;
  return <Chip tone={n <= 30 ? 'live' : 'muted'}>{t('dl.days.left', { n })}</Chip>;
}

/** Километрите до прага по последното показание на камиона (инв. 94). */
function KmLeft({ d }: { d: Deadline }) {
  const { t, tag } = useI18n();
  const n = d.kmLeft;
  if (n == null) return null;
  const km = (v: number) => new Intl.NumberFormat(tag).format(v);
  if (n < 0) return <Chip tone="danger">{t('dl.km.over', { n: km(-n) })}</Chip>;
  if (n === 0) return <Chip tone="danger">{t('dl.km.reached')}</Chip>;
  return <Chip tone={n <= KM_SOON ? 'live' : 'muted'}>{t('dl.km.left', { n: km(n) })}</Chip>;
}

/** „Fatto“ без показание на камиона не може да премести прага по километри. */
const doneError = (e: unknown): MessageKey =>
  e instanceof ApiError && e.code === 'NO_ODOMETER' ? 'dl.err.NO_ODOMETER' : errorKey(e);

function Row({ d, editable }: { d: Deadline; editable: boolean }) {
  const { t, tag } = useI18n();
  const done = useDoneDeadline();
  const update = useUpdateDeadline();
  const remove = useDeleteDeadline();
  const [asking, setAsking] = useState(false);
  // The field shows what the server holds: a refused change goes back to the saved date and says why.
  const [due, setDue] = useState(d.dueOn);
  useEffect(() => setDue(d.dueOn), [d.dueOn]);
  const repeats = d.repeatDays !== null || d.repeatKm != null;
  const change = (dueOn: string) => {
    setDue(dueOn);
    if (!dueOn) return;
    update.mutate({ id: d.id, dueOn }, { onError: () => setDue(d.dueOn) });
  };
  return (
    <li className="flex flex-wrap items-center justify-between gap-3 py-3">
      <div className="min-w-0">
        <p className="font-semibold">
          {t(`dl.kind.${d.kind}` as MessageKey)}
          <span className="font-normal text-ink-2"> · {d.subject.label}</span>
          {!d.subject.active && (
            <span className="text-[12px] text-ink-3"> ({t('dl.inactive')})</span>
          )}
        </p>
        <p className="num text-[13px] text-ink-3">
          {new Date(`${d.dueOn}T12:00:00Z`).toLocaleDateString(tag)}
          {d.dueKm != null
            ? ` · ${t('dl.km.at', { km: new Intl.NumberFormat(tag).format(d.dueKm) })}`
            : ''}
          {d.label ? ` — ${d.label}` : ''}
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <When d={d} />
        <KmLeft d={d} />
        {editable && repeats && (
          <Button small icon="Check" disabled={done.isPending} onClick={() => done.mutate(d.id)}>
            {t('dl.done')}
          </Button>
        )}
        {editable && (
          <label className="inline-flex items-center gap-1 text-[13px] text-ink-2">
            <span className="sr-only">{t('dl.change')}</span>
            <input
              type="date"
              className="num h-8 rounded-full border border-line-strong bg-panel px-3"
              aria-label={t('dl.change')}
              value={due}
              onChange={(e) => change(e.target.value)}
              onBlur={() => !due && setDue(d.dueOn)}
            />
          </label>
        )}
        {editable && (
          <Button small variant="ghost" icon="Delete" onClick={() => setAsking(true)}>
            {t('dl.delete')}
          </Button>
        )}
      </div>
      {(update.error ?? done.error) && (
        <div className="w-full">
          <Notice tone="error">
            {t(update.error ? errorKey(update.error) : doneError(done.error))}
          </Notice>
        </div>
      )}
      <Confirm
        open={asking}
        title={t('dl.delete')}
        text={t('dl.deleteConfirm')}
        action={t('dl.delete')}
        cancel={t('common.cancel')}
        close={t('common.close')}
        busy={remove.isPending}
        error={remove.error ? t(errorKey(remove.error)) : null}
        onConfirm={() => remove.mutate(d.id, { onSuccess: () => setAsking(false) })}
        onClose={() => {
          setAsking(false);
          remove.reset();
        }}
      />
    </li>
  );
}

export function Deadlines() {
  const { t, tag } = useI18n();
  const me = useSession();
  const editable = can(me, 'MANAGER');
  const list = useDeadlines();
  const [filter, setFilter] = useState<Filter>('all');
  const [adding, setAdding] = useState(false);
  const [query, setQuery] = useState('');
  const ofType = (list.data ?? []).filter((d) => filter === 'all' || d.subject.type === filter);
  const items = ofType.filter((d) =>
    matches(
      query,
      t(`dl.kind.${d.kind}` as MessageKey),
      d.subject.label,
      d.label,
      new Date(`${d.dueOn}T12:00:00Z`).toLocaleDateString(tag),
    ),
  );
  const groups: [MessageKey, Deadline[]][] = [
    ['dl.group.overdue', items.filter((d) => urgencyOf(d) === 'overdue')],
    ['dl.group.soon', items.filter((d) => urgencyOf(d) === 'soon')],
    ['dl.group.later', items.filter((d) => urgencyOf(d) === 'later')],
  ];
  return (
    <>
      <PageHeader title={t('dl.title')}>
        <SearchField label={t('common.search')} value={query} onChange={setQuery} />
        <Segmented<Filter>
          label={t('dl.title')}
          value={filter}
          onChange={setFilter}
          options={(['all', 'VEHICLE', 'TRAILER', 'DRIVER'] as const).map((v) => ({
            value: v,
            label: t(`dl.filter.${v}`),
          }))}
        />
        {editable && (
          <Button variant="primary" icon="Add" onClick={() => setAdding(true)}>
            {t('dl.new')}
          </Button>
        )}
      </PageHeader>
      <Settle>
        <QueryState query={list} className="mb-4" />
        {list.data && items.length === 0 ? (
          <Panel>
            {ofType.length > 0 ? (
              <Empty icon="Search" text={t('common.noMatches', { q: query.trim() })} />
            ) : (
              <Empty icon="Schedule" text={t('dl.empty')} />
            )}
          </Panel>
        ) : (
          <div className="flex flex-col gap-6">
            {groups
              .filter(([, g]) => g.length > 0)
              .map(([title, g]) => (
                <Panel key={title} className="p-6">
                  <h2 className="mb-1 text-lg font-bold">{t(title)}</h2>
                  <ul className="divide-y divide-line">
                    {g.map((d) => (
                      <Row key={d.id} d={d} editable={editable} />
                    ))}
                  </ul>
                </Panel>
              ))}
          </div>
        )}
        <DueVouchers />
        {editable && <OpenItems />}
      </Settle>
      {adding && <DeadlineDialog onClose={() => setAdding(false)} />}
    </>
  );
}
