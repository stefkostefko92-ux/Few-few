import { useI18n } from '@/i18n/I18n';
import type { MessageKey } from '@/i18n/it';
import { timeOf } from '@/lib/format';
import { Icon } from '@/ui/Icon';

const REASONS = ['TRAFFIC', 'LOADING', 'VEHICLE', 'CUSTOMER', 'OTHER'];

/** Сигналът „закъснение“ от шофьора (SPEC инв. 57): кога, защо и кога очаква да пристигне. */
export function DelayNote({
  delay,
}: {
  delay: { reason: string; note: string | null; at: string; etaAt: string };
}) {
  const { t, tag } = useI18n();
  const reason = REASONS.includes(delay.reason)
    ? t(`delay.reason.${delay.reason}` as MessageKey)
    : delay.reason;
  return (
    <div role="note" className="flex gap-3 rounded-xl bg-danger-soft p-3 text-[14px] text-ink">
      <Icon name="Schedule" size={20} className="mt-0.5 text-danger" />
      <div>
        <p className="font-semibold">
          {t('delay.title', { time: timeOf(delay.at, tag) })} · {reason}
        </p>
        <p className="num">{t('delay.eta', { time: timeOf(delay.etaAt, tag) })}</p>
        {delay.note && <p className="mt-1 italic text-ink-2">„{delay.note}“</p>}
      </div>
    </div>
  );
}
