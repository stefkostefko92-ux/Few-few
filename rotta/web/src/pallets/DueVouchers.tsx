import { Link } from 'react-router';
import { useVouchersDue } from '@/api/pallets';
import { useI18n } from '@/i18n/I18n';
import { dayLabel } from '@/lib/format';
import { Panel } from '@/ui/Page';
import { QueryState } from '@/ui/QueryState';
import { palletTypeText } from './labels';
import { VoucherStage } from './VoucherRow';

/**
 * Ваучерите за палети в „Scadenze“ (SPEC инв. 100): отворените до 30 дни преди срока или след него.
 * Действията са на страницата „Pallet“; без такива ваучери панелът не се показва.
 */
export function DueVouchers() {
  const { t, tag } = useI18n();
  const due = useVouchersDue();
  const rows = due.data ?? [];
  if (due.isPending || (due.isSuccess && rows.length === 0)) return null;
  const day = (iso: string) => dayLabel(iso, tag, { weekday: undefined, year: 'numeric' });
  return (
    <Panel className="mt-6 p-6">
      <h2 className="mb-1 text-lg font-bold">
        <Link to="/pallet" className="hover:underline">
          {t('pal.due.title')}
        </Link>
      </h2>
      <QueryState query={due} />
      <ul className="divide-y divide-line">
        {rows.map((v) => {
          const party = v.direction === 'ISSUED' ? v.beneficiaryName : v.obligorName;
          return (
            <li key={v.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
              <div className="min-w-0">
                <p className="font-semibold [overflow-wrap:anywhere]">
                  <span className="num">{v.number ?? t('pal.noNumber')}</span>
                  <span className="font-normal text-ink-2">
                    {' · '}
                    {t(`pal.dir.${v.direction}`)}
                    {party ? ` · ${party}` : ''}
                  </span>
                </p>
                <p className="num text-[13px] text-ink-3">
                  {t('pal.line', {
                    n: v.quantity - v.returnedQty,
                    type: palletTypeText(t, v.palletType, v.palletTypeName),
                  })}
                  {' · '}
                  {t('pal.dueOn', { date: day(v.dueOn) })}
                </p>
              </div>
              <VoucherStage v={v} />
            </li>
          );
        })}
      </ul>
    </Panel>
  );
}
