import { Link } from 'react-router';
import {
  usePayables,
  useReceivables,
  type OpenItem,
  type OpenItems as List,
  type PaymentStage,
} from '@/api/payments';
import { useI18n } from '@/i18n/I18n';
import type { MessageKey } from '@/i18n/it';
import { dayLabel, money } from '@/lib/format';
import { Chip, Panel } from '@/ui/Page';
import { QueryState } from '@/ui/QueryState';

const TONE: Record<PaymentStage, 'muted' | 'live' | 'danger'> = {
  OPEN: 'muted',
  OVERDUE: 'live',
  INTEREST: 'live',
  SANCTION: 'danger',
};

function Stage({ item }: { item: OpenItem }) {
  const { t } = useI18n();
  return (
    <Chip tone={TONE[item.stage]}>{t(`pay.stage.${item.stage}`, { n: item.daysOverdue })}</Chip>
  );
}

function Items({
  title,
  empty,
  list: { items, truncated },
  linkTo,
}: {
  title: MessageKey;
  empty: MessageKey;
  list: List;
  linkTo?: (id: string) => string;
}) {
  const { t, tag } = useI18n();
  const day = (iso: string) => dayLabel(iso, tag, { weekday: undefined, year: 'numeric' });
  return (
    <Panel className="p-6">
      <h2 className="mb-1 text-lg font-bold">{t(title)}</h2>
      {items.length === 0 ? (
        <p className="py-3 text-[14px] text-ink-3">{t(empty)}</p>
      ) : (
        <ul className="divide-y divide-line">
          {items.map((i) => (
            <li key={i.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
              <div className="min-w-0">
                <p className="font-semibold">
                  {linkTo ? (
                    <Link to={linkTo(i.id)} className="text-sky-ink hover:underline">
                      {i.number}
                    </Link>
                  ) : (
                    <span>{i.number}</span>
                  )}
                  <span className="font-normal text-ink-2"> · {i.party}</span>
                </p>
                <p className="num text-[13px] text-ink-3">
                  {t('pay.issuedOn', { date: day(i.issueDate) })}
                  {i.dueDate ? ` · ${t('pay.dueOn', { date: day(i.dueDate) })}` : ''}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="num font-semibold">{money(i.outstandingCents, tag)}</span>
                <Stage item={i} />
              </div>
            </li>
          ))}
        </ul>
      )}
      {truncated && <p className="pt-3 text-[13px] text-ink-3">{t('pay.truncated')}</p>}
    </Panel>
  );
}

/**
 * „Da incassare“ и „Da pagare“ в Scadenze (SPEC инв. 95): отворените фактури по етап — в срок, просрочена,
 * лихва от 61-вия ден, риск от санкция от 91-вия (чл. 83-bis DL 112/2008). Само MANAGER+.
 */
export function OpenItems() {
  const { t } = useI18n();
  const receivables = useReceivables(true);
  const payables = usePayables(true);
  return (
    <div className="mt-6 flex flex-col gap-6">
      <QueryState query={receivables} />
      {receivables.data && (
        <Items
          title="pay.receivables"
          empty="pay.receivables.empty"
          list={receivables.data}
          linkTo={(id) => `/fatture/${id}`}
        />
      )}
      <QueryState query={payables} />
      {payables.data && (
        <Items title="pay.payables" empty="pay.payables.empty" list={payables.data} />
      )}
      <p className="text-[13px] text-ink-3">{t('pay.legalNote')}</p>
    </div>
  );
}
