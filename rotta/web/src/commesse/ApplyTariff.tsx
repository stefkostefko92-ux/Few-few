import { errorKey } from '@/api/errors';
import { useApplyTariff, type PriceResult } from '@/api/tariffs';
import type { Commessa } from '@/api/commesse';
import { useI18n } from '@/i18n/I18n';
import type { MessageKey } from '@/i18n/it';
import { Button } from '@/ui/Button';
import { Notice } from '@/ui/Page';

const REASONS = new Set([
  'HAS_PRICE',
  'IN_TRIP',
  'CANCELLED',
  'NOT_FOUND',
  'CHANGED',
  'NO_TARIFF',
  'NO_RULE',
  'KM_UNKNOWN',
  'WEIGHT_UNKNOWN',
  'TOO_HIGH',
  'NO_DELIVERY',
  'PICKUP_AFTER_DELIVERY',
]);

/** Колкото приема сървърът в една заявка. */
const MAX_IDS = 200;

/**
 * „Applica tariffa“ (SPEC инв. 98): цената от тарифата на избраните свободни commesse без цена. Сложената
 * цена е като въведена на ръка; commessa с цена не се пипа.
 */
export function ApplyTariff({ chosen }: { chosen: readonly Commessa[] }) {
  const { t } = useI18n();
  const apply = useApplyTariff();
  const results: PriceResult[] = apply.data ?? [];
  const codeOf = new Map(chosen.map((c) => [c.id, c.code]));
  const done = results.filter((r) => 'priceCents' in r).length;
  const skipped = results.flatMap((r) => ('error' in r ? [r] : []));
  const reason = (code: string) =>
    t((REASONS.has(code) ? `apply.err.${code}` : 'error.generic') as MessageKey);
  const tooMany = chosen.length > MAX_IDS;

  return (
    <>
      <Button
        icon="Payments"
        disabled={chosen.length === 0 || tooMany || apply.isPending}
        title={t('apply.hint')}
        onClick={() => apply.mutate(chosen.map((c) => c.id))}
      >
        {t('apply.action')}
      </Button>
      {/* Регионът стои винаги в DOM-а: вмъкнат вече пълен, екранният четец често не го чете. */}
      <div className="basis-full empty:hidden" aria-live="polite">
        {tooMany && <Notice>{t('apply.max', { n: MAX_IDS })}</Notice>}
        {apply.error && <Notice tone="error">{t(errorKey(apply.error))}</Notice>}
        {apply.data && (
          <Notice tone={skipped.length ? 'info' : 'ok'}>
            {t('apply.done', { n: done })}
            {skipped.length > 0 && (
              <>
                {' '}
                {t('apply.skipped')}{' '}
                {skipped.map((r) => `${codeOf.get(r.id) ?? '—'} (${reason(r.error)})`).join(', ')}
              </>
            )}
          </Notice>
        )}
      </div>
    </>
  );
}
