import { useModule } from '@/api/modules';
import type { Profile } from '@/api/schemas';
import { useI18n } from '@/i18n/I18n';
import { TextField } from '@/ui/Field';

/**
 * Позициите от уреда на камиона в правилата за GPS (SPEC инв. 109): първо модулът „Telematica del veicolo“,
 * после флагът с клаузата, която го покрива. Сървърът проверява всичко пак.
 */
export interface TeleRules {
  telematicsPositions: boolean;
  telematicsClause: string;
}

export const teleRulesOf = (p: Profile): TeleRules => ({
  telematicsPositions: p.telematicsPositions,
  telematicsClause: p.telematicsClause ?? '',
});

/** Тялото за PUT: клаузата отива само при включен флаг. */
export function teleRulesBody(r: TeleRules) {
  const clause = r.telematicsClause.trim();
  return {
    telematicsPositions: r.telematicsPositions,
    ...(r.telematicsPositions && clause ? { telematicsClause: clause } : {}),
  };
}

export function GpsTelematicsSummary({ p }: { p: Profile }) {
  const { t } = useI18n();
  return (
    <p>
      {p.telematicsPositions
        ? t('tele.gps.summaryOn', { clause: p.telematicsClause ?? '' })
        : t('tele.gps.summaryOff')}
    </p>
  );
}

export function GpsTelematicsFields({
  value: r,
  onChange,
}: {
  value: TeleRules;
  onChange: (next: TeleRules) => void;
}) {
  const { t } = useI18n();
  const on = useModule('TELEMATICS').row?.enabled === true;
  const set = (patch: Partial<TeleRules>) => onChange({ ...r, ...patch });
  return (
    <fieldset className="flex flex-col gap-3 md:col-span-3">
      <legend className="mb-1 text-[13px] font-semibold text-ink-2">{t('tele.gps.legend')}</legend>
      <p className="text-[13px] text-ink-3">{t(on ? 'tele.gps.hint' : 'tele.gps.moduleOff')}</p>
      <label className={`flex items-center gap-2 ${on ? '' : 'text-ink-3'}`}>
        <input
          type="checkbox"
          className="h-4 w-4 accent-[var(--sky-ink)]"
          disabled={!on}
          checked={r.telematicsPositions}
          onChange={(e) => set({ telematicsPositions: e.target.checked })}
        />
        {t('tele.gps.flag')}
      </label>
      {r.telematicsPositions && (
        <TextField
          label={t('tele.gps.clause')}
          maxLength={120}
          className="max-w-xl"
          value={r.telematicsClause}
          onChange={(e) => set({ telematicsClause: e.target.value })}
        />
      )}
    </fieldset>
  );
}
