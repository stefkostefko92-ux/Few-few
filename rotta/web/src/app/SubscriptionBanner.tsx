import { Link } from 'react-router';
import { useI18n } from '@/i18n/I18n';
import { can, useSession } from './session';

/** Лентата за абонамента (SPEC инв. 65): проба, по-малко от 7 дни, изтекъл — само четене. */
const WEEK = 7 * 86_400_000;

export function SubscriptionBanner() {
  const { t, tag } = useI18n();
  const me = useSession();
  const s = me.company?.subscription;
  if (!s || s.kind === 'unlimited' || !s.until) return null;
  const until = new Date(s.until);
  const day = until.toLocaleDateString(tag);
  const soon = until.getTime() - Date.now() < WEEK;
  if (s.kind === 'active' && !soon) return null;
  const tone =
    s.kind === 'expired'
      ? 'border-danger bg-danger-soft text-danger'
      : soon
        ? 'border-amber bg-amber-soft text-ink'
        : 'border-line bg-road text-ink-2';
  const text =
    s.kind === 'expired'
      ? t('sub.expired', { at: day })
      : s.kind === 'trial'
        ? t('sub.trial', { at: day })
        : t('sub.soon', { at: day });
  return (
    <div
      role={s.kind === 'expired' ? 'alert' : 'status'}
      className={`flex flex-wrap items-center gap-x-4 gap-y-1 border-b px-6 py-2 text-[14px] ${tone}`}
    >
      <span>{text}</span>
      {can(me, 'ADMIN') && (
        <Link to="/abbonamento" className="font-semibold underline underline-offset-2">
          {t('sub.open')}
        </Link>
      )}
    </div>
  );
}
