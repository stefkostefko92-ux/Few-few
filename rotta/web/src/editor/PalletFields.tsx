import { PALLET_TERMS, PALLET_TYPES } from '@/api/cargo-schemas';
import { useI18n } from '@/i18n/I18n';
import { Icon } from '@/ui/Icon';
import { SelectField, TextField } from '@/ui/Field';
import { countOf, type PalletDraft } from './pallets';

/** Палетите за размяна на спирката (SPEC инв. 100): вид, брой, клас и условие. */
export function PalletFields({
  value,
  invalid,
  onChange,
}: {
  value: PalletDraft;
  invalid: boolean;
  onChange: (v: PalletDraft) => void;
}) {
  const { t } = useI18n();
  const set = <K extends keyof PalletDraft>(k: K, v: PalletDraft[K]) =>
    onChange({ ...value, [k]: v });
  return (
    <details className="group mt-3" open={value.type !== '' || invalid || undefined}>
      <summary className="flex cursor-pointer list-none items-center gap-1 text-[14px] font-semibold text-sky-ink">
        <Icon name="ExpandMore" size={18} className="transition-transform group-open:rotate-180" />
        {t('pal.section')}
      </summary>
      <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-6">
        <SelectField
          label={t('pal.type')}
          className="md:col-span-2"
          value={value.type}
          onChange={(e) => set('type', e.target.value as PalletDraft['type'])}
        >
          <option value="">{t('pal.none')}</option>
          {PALLET_TYPES.map((p) => (
            <option key={p} value={p}>
              {t(`pal.type.${p}`)}
            </option>
          ))}
        </SelectField>
        {value.type === 'OTHER' && (
          <TextField
            label={t('pal.typeName')}
            className="md:col-span-2"
            maxLength={40}
            value={value.name}
            error={invalid && !value.name.trim() ? t('error.validation') : null}
            onChange={(e) => set('name', e.target.value)}
          />
        )}
        {value.type !== '' && (
          <>
            <TextField
              label={t('pal.count')}
              className="num md:col-span-1"
              inputMode="numeric"
              value={value.count}
              error={invalid && countOf(value.count) === null ? t('error.validation') : null}
              onChange={(e) => set('count', e.target.value)}
            />
            <TextField
              label={t('pal.quality')}
              className="md:col-span-1"
              maxLength={40}
              value={value.quality}
              onChange={(e) => set('quality', e.target.value)}
            />
            <SelectField
              label={t('pal.terms')}
              className="md:col-span-2"
              value={value.terms}
              onChange={(e) => set('terms', e.target.value as PalletDraft['terms'])}
            >
              {PALLET_TERMS.map((p) => (
                <option key={p} value={p}>
                  {t(`pal.terms.${p}`)}
                </option>
              ))}
            </SelectField>
            <p className="text-[13px] text-ink-3 md:col-span-6">{t('pal.hint')}</p>
          </>
        )}
      </div>
    </details>
  );
}
