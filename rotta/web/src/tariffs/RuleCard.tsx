import { useId } from 'react';
import { useI18n } from '@/i18n/I18n';
import { IconButton } from '@/ui/Button';
import { TextField } from '@/ui/Field';
import type { RuleDraft, RuleField } from './form';

/**
 * Едно правило на листата: откъде и докъде, горните граници и цената. Редът на картите е редът на правилата —
 * важи първото отгоре, което съвпада.
 */
export function RuleCard({
  index,
  count,
  rule,
  errors,
  onChange,
  onMove,
  onRemove,
}: {
  index: number;
  count: number;
  rule: RuleDraft;
  errors: Partial<Record<RuleField, true>>;
  onChange: (r: RuleDraft) => void;
  onMove: (dir: -1 | 1) => void;
  onRemove: () => void;
}) {
  const { t } = useI18n();
  const n = index + 1;
  const titleId = useId();
  const bad = (f: RuleField) => (errors[f] ? t('error.validation') : null);
  const field = (
    f: RuleField,
    label: string,
    extra: { maxLength?: number; inputMode?: 'decimal' | 'numeric' },
  ) => (
    <TextField
      label={label}
      className="num"
      value={rule[f]}
      error={bad(f)}
      {...extra}
      onChange={(e) => onChange({ ...rule, [f]: e.target.value })}
    />
  );
  return (
    <section aria-labelledby={titleId} className="rounded-2xl border border-line p-4">
      <div className="mb-3 flex items-center justify-between gap-2">
        <h3 id={titleId} className="font-bold">
          {t('tar.rule', { n })}
        </h3>
        <div className="flex gap-1">
          <IconButton
            icon="ChevronLeft"
            label={t('tar.up', { n })}
            disabled={index === 0}
            onClick={() => onMove(-1)}
          />
          <IconButton
            icon="ChevronRight"
            label={t('tar.down', { n })}
            disabled={index === count - 1}
            onClick={() => onMove(1)}
          />
          <IconButton
            icon="Delete"
            label={t('tar.removeRule', { n })}
            disabled={count === 1}
            onClick={onRemove}
          />
        </div>
      </div>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <p className="col-span-2 text-[13px] font-semibold text-ink-2 sm:col-span-4">
          {t('tar.from')} → {t('tar.to')} · {t('tar.anyPlace')}
        </p>
        {field('fromCountry', `${t('tar.from')}: ${t('tar.country')}`, { maxLength: 2 })}
        {field('fromProvince', `${t('tar.from')}: ${t('tar.province')}`, { maxLength: 2 })}
        {field('toCountry', `${t('tar.to')}: ${t('tar.country')}`, { maxLength: 2 })}
        {field('toProvince', `${t('tar.to')}: ${t('tar.province')}`, { maxLength: 2 })}
        {field('maxKm', t('tar.maxKm'), { maxLength: 6, inputMode: 'numeric' })}
        {field('maxKg', t('tar.maxKg'), { maxLength: 6, inputMode: 'numeric' })}
        {field('fixed', t('tar.fixed'), { maxLength: 12, inputMode: 'decimal' })}
        {field('perKm', t('tar.perKm'), { maxLength: 12, inputMode: 'decimal' })}
        {field('perQuintal', t('tar.perQuintal'), { maxLength: 12, inputMode: 'decimal' })}
        {field('perStop', t('tar.perStop'), { maxLength: 12, inputMode: 'decimal' })}
      </div>
    </section>
  );
}
