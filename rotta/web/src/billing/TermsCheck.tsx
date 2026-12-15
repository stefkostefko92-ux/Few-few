import type { Terms } from '@/api/billing';
import { useI18n } from '@/i18n/I18n';
import { Icon } from '@/ui/Icon';

/**
 * Отметката за условията и договора по чл. 28 GDPR (Дир. 2000/31, чл. 10, ал. 3; Data Act, чл. 25): двата
 * документа се отварят в нов прозорец, за да се прочетат и запазят; без отметка не се продължава.
 */
export function TermsCheck({
  terms,
  checked,
  onChange,
}: {
  terms: Terms;
  checked: boolean;
  onChange: (v: boolean) => void;
}) {
  const { t } = useI18n();
  const link =
    'inline-flex items-center gap-1 font-semibold text-sky-ink underline underline-offset-2';
  return (
    <div className="flex flex-col gap-2 text-[14px]">
      <label className="flex items-start gap-2">
        <input
          type="checkbox"
          className="mt-1"
          required
          checked={checked}
          onChange={(e) => onChange(e.target.checked)}
        />
        <span>{t('bill.terms', { version: terms.version })}</span>
      </label>
      <p className="flex flex-wrap gap-x-4 gap-y-1 pl-6">
        <a href={terms.conditionsUrl} target="_blank" rel="noopener noreferrer" className={link}>
          {t('bill.termsConditions')}
          <Icon name="OpenInNew" size={14} />
        </a>
        <a href={terms.dpaUrl} target="_blank" rel="noopener noreferrer" className={link}>
          {t('bill.termsDpa')}
          <Icon name="OpenInNew" size={14} />
        </a>
      </p>
    </div>
  );
}
