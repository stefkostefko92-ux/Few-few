import { errorKey } from '@/api/errors';
import { useI18n } from '@/i18n/I18n';
import { Notice } from './Page';

interface QueryLike {
  isPending: boolean;
  isError: boolean;
  error: unknown;
}

/**
 * „Зарежда…“ и грешката на заявка с думи (без връзка, не е намерено, без право). Празният списък се показва
 * само след успешен отговор: грешка никога не изглежда като „няма нищо“.
 */
export function QueryState({ query, className = '' }: { query: QueryLike; className?: string }) {
  const { t } = useI18n();
  if (query.isError) {
    return (
      <div className={className}>
        <Notice tone="error">{t(errorKey(query.error))}</Notice>
      </div>
    );
  }
  if (query.isPending) {
    return (
      <p role="status" className={`text-[14px] text-ink-3 ${className}`}>
        {t('common.loading')}
      </p>
    );
  }
  return null;
}
