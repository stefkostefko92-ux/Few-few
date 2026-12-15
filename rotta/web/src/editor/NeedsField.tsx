import { useI18n } from '@/i18n/I18n';
import { STOP_NEEDS, type StopNeed } from './needs';

/** Отметките „Caratteristiche“ — какво трябва да има на мястото (SPEC инв. 86). */
export function NeedsField({
  value,
  onChange,
  className = '',
}: {
  value: readonly StopNeed[];
  onChange: (next: StopNeed[]) => void;
  className?: string;
}) {
  const { t } = useI18n();
  const toggle = (n: StopNeed, on: boolean) =>
    onChange(STOP_NEEDS.filter((x) => (x === n ? on : value.includes(x))));
  return (
    <fieldset className={className}>
      <legend className="mb-2 text-[13px] font-semibold text-ink-2">{t('editor.needs')}</legend>
      <div className="flex flex-wrap gap-x-5 gap-y-2">
        {STOP_NEEDS.map((n) => (
          <label key={n} className="flex min-h-11 items-center gap-2 text-[14px]">
            <input
              type="checkbox"
              className="h-5 w-5 accent-[var(--sky-ink)]"
              checked={value.includes(n)}
              onChange={(e) => toggle(n, e.target.checked)}
            />
            {t(`needs.${n}`)}
          </label>
        ))}
      </div>
    </fieldset>
  );
}
