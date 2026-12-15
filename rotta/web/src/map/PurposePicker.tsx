import type { AccessPurpose } from '@/api/schemas';
import { useI18n } from '@/i18n/I18n';
import { SelectField } from '@/ui/Field';

/**
 * Целта на справката (SPEC инв. 83): само позволените от OWNER, без избор по подразбиране — човекът я избира
 * преди първото четене. Живее само в състоянието на страницата; сървърът я пише в одита.
 */
export function PurposePicker({
  purposes,
  value,
  onChange,
  className = '',
}: {
  purposes: readonly AccessPurpose[];
  value: AccessPurpose | null;
  onChange: (p: AccessPurpose) => void;
  className?: string;
}) {
  const { t } = useI18n();
  if (!purposes.length) return <p className="text-[14px] text-ink-2">{t('purpose.none')}</p>;
  return (
    <SelectField
      label={t('purpose.label')}
      hint={t('purpose.lead')}
      className={className}
      value={value ?? ''}
      onChange={(e) => {
        const next = purposes.find((p) => p === e.target.value);
        if (next) onChange(next);
      }}
    >
      <option value="" disabled>
        {t('purpose.choose')}
      </option>
      {purposes.map((p) => (
        <option key={p} value={p}>
          {t(`purpose.${p}`)}
        </option>
      ))}
    </SelectField>
  );
}
