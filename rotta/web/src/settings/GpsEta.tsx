import { useDisableModule, useEnableModule, useModule } from '@/api/modules';
import type { Profile } from '@/api/schemas';
import { useI18n } from '@/i18n/I18n';
import { TextField } from '@/ui/Field';
import { ModuleSwitch } from './ModuleSwitch';

/**
 * ETA от позициите и пристигането в зоната в правилата за GPS (SPEC инв. 107): първо модулът „Arrivi stimati“,
 * после двата флага с клаузата, която ги покрива, и радиуса. Сървърът проверява всичко пак.
 */
export interface EtaRules {
  etaFromPositions: boolean;
  arrivalDetection: boolean;
  arrivalRadiusM: string;
  positionUseClause: string;
}

export const etaRulesOf = (p: Profile): EtaRules => ({
  etaFromPositions: p.etaFromPositions,
  arrivalDetection: p.arrivalDetection,
  arrivalRadiusM: String(p.arrivalRadiusM),
  positionUseClause: p.positionUseClause ?? '',
});

/** Тялото за PUT: клаузата отива само при включен флаг; радиусът — както е въведен. */
export function etaRulesBody(r: EtaRules) {
  const on = r.etaFromPositions || r.arrivalDetection;
  return {
    etaFromPositions: r.etaFromPositions,
    arrivalDetection: r.arrivalDetection,
    // Както е въведен: грешен радиус връща 400 от сървъра, не тихо 300 m.
    arrivalRadiusM: Number(r.arrivalRadiusM),
    ...(on && r.positionUseClause.trim() ? { positionUseClause: r.positionUseClause.trim() } : {}),
  };
}

export function GpsEtaSummary({ p }: { p: Profile }) {
  const { t } = useI18n();
  return (
    <>
      <p>
        {p.etaFromPositions
          ? t('eta.summaryOn', { clause: p.positionUseClause ?? '' })
          : t('eta.summaryOff')}
      </p>
      <p>
        {p.arrivalDetection
          ? t('eta.arrivalOn', { radius: p.arrivalRadiusM })
          : t('eta.arrivalOff')}
      </p>
    </>
  );
}

export function GpsEtaFields({
  value: r,
  onChange,
}: {
  value: EtaRules;
  onChange: (next: EtaRules) => void;
}) {
  const { t } = useI18n();
  const mod = useModule('GPS_ETA');
  const on = mod.row?.enabled === true;
  const set = (patch: Partial<EtaRules>) => onChange({ ...r, ...patch });
  const box = 'h-4 w-4 accent-[var(--sky-ink)]';
  return (
    <fieldset className="flex flex-col gap-3 md:col-span-3">
      <legend className="mb-1 text-[13px] font-semibold text-ink-2">{t('eta.legend')}</legend>
      <p className="text-[13px] text-ink-3">{t(on ? 'eta.hint' : 'eta.moduleOff')}</p>
      <label className={`flex items-center gap-2 ${on ? '' : 'text-ink-3'}`}>
        <input
          type="checkbox"
          className={box}
          disabled={!on}
          checked={r.etaFromPositions}
          onChange={(e) => set({ etaFromPositions: e.target.checked })}
        />
        {t('eta.fromPositions')}
      </label>
      <label className={`flex items-center gap-2 ${on ? '' : 'text-ink-3'}`}>
        <input
          type="checkbox"
          className={box}
          disabled={!on}
          checked={r.arrivalDetection}
          onChange={(e) => set({ arrivalDetection: e.target.checked })}
        />
        {t('eta.arrival')}
      </label>
      {r.arrivalDetection && (
        <TextField
          label={t('eta.radius')}
          type="number"
          min={100}
          max={1000}
          step={50}
          className="max-w-[16rem]"
          value={r.arrivalRadiusM}
          onChange={(e) => set({ arrivalRadiusM: e.target.value })}
        />
      )}
      {(r.etaFromPositions || r.arrivalDetection) && (
        <TextField
          label={t('eta.clause')}
          maxLength={120}
          className="max-w-xl"
          value={r.positionUseClause}
          onChange={(e) => set({ positionUseClause: e.target.value })}
        />
      )}
    </fieldset>
  );
}

/** „Arrivi stimati“ (инв. 102, 107): включва го OWNER с договора, който описва двете употреби на позициите. */
export function EtaSwitch() {
  const { t } = useI18n();
  const mod = useModule('GPS_ETA');
  const enable = useEnableModule('GPS_ETA');
  const disable = useDisableModule('GPS_ETA');
  if (!mod.row) return null;
  return (
    <div className="mt-6 border-t border-line pt-4">
      <h3 className="mb-2 font-bold">{t('eta.mod.title')}</h3>
      <ModuleSwitch
        enabled={mod.row.enabled}
        accepted={mod.row.contractVersion}
        version={mod.version}
        enable={enable}
        disable={disable}
        texts={{
          enabled: 'eta.mod.enabled',
          intro: 'eta.mod.intro',
          disableHint: 'eta.mod.disableHint',
          enable: 'eta.mod.enable',
          disable: 'eta.mod.disable',
        }}
      />
    </div>
  );
}
