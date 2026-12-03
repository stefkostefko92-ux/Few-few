import { ACCESS_PURPOSES, type AccessPurpose, type Profile } from '@/api/schemas';
import { useI18n } from '@/i18n/I18n';
import { TextField } from '@/ui/Field';

/**
 * Целите на справките и пътят на курсовете в правилата за GPS (SPEC инв. 83): кой чете позициите с каква цел, дали
 * офисът вижда пътя (с клаузата, която го покрива), дали се възстановява по улиците и дали информацията за
 * шофьорите предвижда дисциплинарна употреба. Сървърът проверява всичко пак.
 */
export interface RouteRules {
  accessPurposes: AccessPurpose[];
  routeView: boolean;
  routeClause: string;
  routeReconstruction: boolean;
  disciplinaryUse: boolean;
}

export const routeRulesOf = (p: Profile): RouteRules => ({
  accessPurposes: p.accessPurposes,
  routeView: p.routeView,
  routeClause: p.routeClause ?? '',
  routeReconstruction: p.routeReconstruction,
  disciplinaryUse: p.disciplinaryUse,
});

/** Тялото за PUT: клаузата отива само при включен път. */
export const routeRulesBody = (r: RouteRules) => ({
  accessPurposes: r.accessPurposes,
  routeView: r.routeView,
  ...(r.routeView && r.routeClause.trim() ? { routeClause: r.routeClause.trim() } : {}),
  routeReconstruction: r.routeView && r.routeReconstruction,
  disciplinaryUse: r.disciplinaryUse,
});

export function GpsRouteSummary({ p }: { p: Profile }) {
  const { t } = useI18n();
  return (
    <>
      <p>
        {p.accessPurposes.length
          ? t('settings.gpsPurposes', {
              list: p.accessPurposes.map((x) => t(`purpose.${x}`)).join(', '),
            })
          : t('settings.gpsNoPurposes')}
      </p>
      <p>
        {p.routeView
          ? t('settings.routeOn', { clause: p.routeClause ?? '' })
          : t('settings.routeOff')}
        {p.routeView && p.routeReconstruction && ` ${t('settings.routeRebuilt')}`}
      </p>
      <p>{t(p.disciplinaryUse ? 'settings.disciplinaryOn' : 'settings.disciplinaryOff')}</p>
    </>
  );
}

export function GpsRouteFields({
  value: r,
  onChange,
}: {
  value: RouteRules;
  onChange: (next: RouteRules) => void;
}) {
  const { t } = useI18n();
  const set = (patch: Partial<RouteRules>) => onChange({ ...r, ...patch });
  const box = 'h-4 w-4 accent-[var(--sky-ink)]';
  return (
    <>
      <fieldset className="md:col-span-3">
        <legend className="mb-1 text-[13px] font-semibold text-ink-2">{t('gps.purposes')}</legend>
        <p className="mb-2 text-[13px] text-ink-3">{t('gps.purposesHint')}</p>
        <div className="flex flex-wrap gap-x-5 gap-y-2">
          {ACCESS_PURPOSES.map((x) => (
            <label key={x} className="flex items-center gap-2">
              <input
                type="checkbox"
                className={box}
                checked={r.accessPurposes.includes(x)}
                onChange={(e) =>
                  set({
                    accessPurposes: e.target.checked
                      ? [...r.accessPurposes, x]
                      : r.accessPurposes.filter((y) => y !== x),
                  })
                }
              />
              {t(`purpose.${x}`)}
            </label>
          ))}
        </div>
      </fieldset>
      <fieldset className="flex flex-col gap-3 md:col-span-3">
        <legend className="mb-1 text-[13px] font-semibold text-ink-2">{t('gps.route')}</legend>
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            className={box}
            checked={r.routeView}
            onChange={(e) =>
              set({
                routeView: e.target.checked,
                // Без пътя няма и реконструкция (CHECK в базата).
                routeReconstruction: e.target.checked && r.routeReconstruction,
              })
            }
          />
          {t('gps.routeView')}
        </label>
        {r.routeView && (
          <TextField
            label={t('gps.routeClause')}
            maxLength={120}
            className="max-w-xl"
            value={r.routeClause}
            onChange={(e) => set({ routeClause: e.target.value })}
          />
        )}
        <label className={`flex items-center gap-2 ${r.routeView ? '' : 'text-ink-3'}`}>
          <input
            type="checkbox"
            className={box}
            disabled={!r.routeView}
            checked={r.routeView && r.routeReconstruction}
            onChange={(e) => set({ routeReconstruction: e.target.checked })}
          />
          {t('gps.routeReconstruction')}
        </label>
        <div>
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              className={box}
              checked={r.disciplinaryUse}
              onChange={(e) => set({ disciplinaryUse: e.target.checked })}
            />
            {t('gps.disciplinaryUse')}
          </label>
          <p className="mt-1 ml-6 text-[13px] text-ink-3">{t('gps.disciplinaryHint')}</p>
        </div>
      </fieldset>
    </>
  );
}
