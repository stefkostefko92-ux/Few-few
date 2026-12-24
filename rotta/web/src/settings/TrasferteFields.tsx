import type { ReactNode } from 'react';
import { TRASFERTA_ITEMS } from '@/api/trasferte';
import { useI18n } from '@/i18n/I18n';
import { TextField } from '@/ui/Field';
import { rateCentsOf, type CodeKey, type Draft } from './payrollDraft';

const BANDS = [0, 1, 2] as const;
const PLACES = ['it', 'abroad'] as const;

/**
 * Командировките в „Paghe“ (SPEC инв. 93): кодовете на перата по лента и ставките на фирмата. При CCNL Logistica
 * важи по-голямата от ставката по чл. 62 и тази на фирмата; при „Altro CCNL“ — само тази на фирмата.
 */
export function TrasferteFields({
  draft: d,
  editable,
  onChange,
  codeField,
}: {
  draft: Draft;
  editable: boolean;
  onChange: (d: Draft) => void;
  codeField: (key: CodeKey, label: string) => ReactNode;
}) {
  const { t } = useI18n();
  const setRate = (place: (typeof PLACES)[number], i: number, v: string) => {
    const band = [...d.rates[place]] as [string, string, string];
    band[i] = v;
    onChange({ ...d, rates: { ...d.rates, [place]: band } });
  };
  return (
    <fieldset className="sm:col-span-3">
      <legend className="mb-1 text-[13px] font-semibold text-ink-2">{t('trf.set.codes')}</legend>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-6">
        {TRASFERTA_ITEMS.map((i) => codeField(i, t(`trf.item.${i}`)))}
      </div>
      <label className="mt-4 flex items-center gap-2 text-[14px]">
        <input
          type="checkbox"
          className="h-4 w-4"
          disabled={!editable}
          checked={d.ratesOn}
          onChange={(e) => onChange({ ...d, ratesOn: e.target.checked })}
        />
        {t('trf.set.ownRates')}
      </label>
      <p className="mt-1 mb-2 text-[13px] text-ink-3">
        {t(d.ccnl === 'CUSTOM' ? 'trf.set.ratesCustom' : 'trf.set.ratesHint')}
      </p>
      {d.ratesOn && (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-6">
          {PLACES.flatMap((place) =>
            BANDS.map((i) => {
              const v = d.rates[place][i];
              return (
                <TextField
                  key={`${place}${i}`}
                  label={t(`trf.rate.${place}.${i}`)}
                  inputMode="decimal"
                  disabled={!editable}
                  required
                  value={v}
                  error={v && rateCentsOf(v) === null ? t('error.validation') : null}
                  onChange={(e) => setRate(place, i, e.target.value)}
                />
              );
            }),
          )}
        </div>
      )}
    </fieldset>
  );
}
