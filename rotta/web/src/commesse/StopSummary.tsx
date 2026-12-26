import type { CommessaStop } from '@/api/commesse';
import { useI18n } from '@/i18n/I18n';
import { Panel } from '@/ui/Page';

/** Спирките на commessa-та само за четене: вид, име, адрес и стоката. */
export function StopSummary({ stops }: { stops: readonly CommessaStop[] }) {
  const { t } = useI18n();
  return (
    <Panel className="p-5">
      <ol className="divide-y divide-line">
        {stops.map((s, i) => (
          <li key={s.id} className="flex gap-3 py-3">
            <span className="num grid h-7 w-7 shrink-0 place-items-center rounded-full bg-road text-[13px] font-bold">
              {i + 1}
            </span>
            <div className="min-w-0">
              <p className="font-semibold">
                {t(`stop.kind.${s.kind}`)}: {s.name}
              </p>
              <p className="text-[14px] text-ink-2">
                {[s.address, s.city].filter(Boolean).join(', ')}
              </p>
              {s.goodsDescription && <p className="text-[13px] text-ink-3">{s.goodsDescription}</p>}
            </div>
          </li>
        ))}
      </ol>
    </Panel>
  );
}
