import { Link } from 'react-router';
import { useToSettle, type SettleStop } from '@/api/pallets';
import { useI18n } from '@/i18n/I18n';
import { dayLabel, money } from '@/lib/format';
import { Button } from '@/ui/Button';
import { Panel } from '@/ui/Page';
import { QueryState } from '@/ui/QueryState';
import { palletTypeText } from './labels';
import type { VoucherPrefill } from './VoucherDialog';

/**
 * „Pallet da regolare“ (SPEC инв. 100, ал. 6): приключени спирки с размяна, невърнати палети и без ваучер.
 * При разтоварване палетите ги дължи мястото — ваучерът е получен; при товарене ги дължим ние — издаден.
 */
export const prefillOf = (s: SettleStop): VoucherPrefill | null =>
  s.palletType
    ? {
        direction: s.kind === 'PICKUP' ? 'ISSUED' : 'RECEIVED',
        stopId: s.id,
        customerId: s.customer?.id ?? null,
        palletType: s.palletType,
        palletTypeName: s.palletTypeName,
        quantity: s.missing,
      }
    : null;

export function ToSettle({
  canWrite,
  onIssue,
}: {
  canWrite: boolean;
  onIssue: (p: VoucherPrefill) => void;
}) {
  const { t, tag } = useI18n();
  const list = useToSettle();
  const rows = list.data ?? [];
  const day = (iso: string) => dayLabel(iso, tag, { weekday: undefined, year: 'numeric' });
  return (
    <Panel className="p-6">
      <h2 className="text-lg font-bold">{t('pal.settle.title')}</h2>
      <p className="mt-1 mb-3 max-w-3xl text-[13px] text-ink-2">{t('pal.settle.hint')}</p>
      <QueryState query={list} className="mb-3" />
      {list.data && rows.length === 0 && (
        <p className="py-2 text-[14px] text-ink-3">{t('pal.settle.empty')}</p>
      )}
      {rows.length > 0 && (
        <ul className="divide-y divide-line">
          {rows.map((s) => {
            const prefill = prefillOf(s);
            return (
              <li key={s.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                <div className="min-w-0">
                  <p className="font-semibold [overflow-wrap:anywhere]">
                    <Link to={`/viaggi/${s.tripId}`} className="text-sky-ink hover:underline">
                      {s.name}
                    </Link>
                    <span className="font-normal text-ink-2">
                      {' · '}
                      {day(s.tripDate)}
                      {s.tripReference ? ` · ${s.tripReference}` : ''}
                      {s.customer ? ` · ${s.customer.name}` : ''}
                    </span>
                  </p>
                  <p className="num text-[13px] text-ink-2">
                    {t('pal.settle.row', { n: s.missing })}
                    {s.palletType ? ` · ${palletTypeText(t, s.palletType, s.palletTypeName)}` : ''}
                    {s.indicative
                      ? ` · ${t('pal.indicative', {
                          amount: money(s.indicative.cents, tag),
                          value: money(s.indicative.valueCents, tag),
                          date: day(s.indicative.publishedOn),
                        })}`
                      : ''}
                  </p>
                </div>
                {canWrite && prefill && (
                  <Button small icon="Add" onClick={() => onIssue(prefill)}>
                    {t(prefill.direction === 'ISSUED' ? 'pal.act.issue' : 'pal.new')}
                  </Button>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </Panel>
  );
}
