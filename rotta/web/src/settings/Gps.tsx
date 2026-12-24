import { useState, type FormEvent } from 'react';
import { ApiError } from '@/api/client';
import { useModule } from '@/api/modules';
import { useSaveProfile, useUploadLegalDoc } from '@/api/office';
import type { Profile, Role } from '@/api/schemas';
import { useI18n } from '@/i18n/I18n';
import type { MessageKey } from '@/i18n/it';
import { Button } from '@/ui/Button';
import { SelectField, TextArea, TextField } from '@/ui/Field';
import { Notice } from '@/ui/Page';
import { GpsEtaFields, GpsEtaSummary, etaRulesBody, etaRulesOf } from './GpsEta';
import { GpsRouteFields, GpsRouteSummary, routeRulesBody, routeRulesOf } from './GpsRoute';
import {
  GpsTelematicsFields,
  GpsTelematicsSummary,
  teleRulesBody,
  teleRulesOf,
} from './GpsTelematics';

const LIVE_ROLES: Role[] = ['OWNER', 'ADMIN', 'MANAGER', 'DISPATCHER'];
const ERRORS: Record<string, MessageKey> = {
  LEGAL_BASIS_REQUIRED: 'gps.err.LEGAL_BASIS_REQUIRED',
  LEGAL_DOCUMENT_REQUIRED: 'gps.err.LEGAL_DOCUMENT_REQUIRED',
  SAMPLING_JUSTIFICATION_REQUIRED: 'gps.err.SAMPLING_JUSTIFICATION_REQUIRED',
  REAUTH_FAILED: 'gps.err.REAUTH_FAILED',
  ROUTE_CLAUSE_REQUIRED: 'gps.err.ROUTE_CLAUSE_REQUIRED',
  RECONSTRUCTION_NEEDS_ROUTE: 'gps.err.RECONSTRUCTION_NEEDS_ROUTE',
  PURPOSES_REQUIRED: 'gps.err.PURPOSES_REQUIRED',
  CCNL_FORBIDS_DISCIPLINARY: 'gps.err.CCNL_FORBIDS_DISCIPLINARY',
  POSITION_USE_CLAUSE_REQUIRED: 'eta.err.POSITION_USE_CLAUSE_REQUIRED',
  ARRIVAL_NEEDS_VIEWERS: 'eta.err.ARRIVAL_NEEDS_VIEWERS',
  MODULE_OFF: 'eta.err.MODULE_OFF',
  TELEMATICS_CLAUSE_REQUIRED: 'tele.err.TELEMATICS_CLAUSE_REQUIRED',
};

/** Какво се следи, кой го вижда, с каква цел и пътят — като го вижда и шофьорът (SPEC инв. 12–20, 83). */
export function GpsSummary({ p }: { p: Profile }) {
  const { t } = useI18n();
  return (
    <div className="flex flex-col gap-2 text-ink-2">
      <p>
        {p.active
          ? t('settings.gpsOn', {
              minutes: Math.round(p.samplingSeconds / 60),
              days: p.retentionDays,
            })
          : t('settings.gpsOff')}
      </p>
      {p.active && (
        <>
          <p>
            {t('settings.gpsWho', {
              roles: p.liveViewRoles.length
                ? p.liveViewRoles.map((r) => t(`role.${r as Role}`)).join(', ')
                : t('common.none'),
            })}
          </p>
          <GpsRouteSummary p={p} />
          <GpsEtaSummary p={p} />
          <GpsTelematicsSummary p={p} />
        </>
      )}
    </div>
  );
}

/**
 * Промяна на правилата: само OWNER, с повторна парола и TOTP; основанието и документът са задължителни за
 * включване; под 300 с — писмена обосновка. Сървърът проверява всичко пак.
 */
export function GpsEditor({ p, onDone }: { p: Profile; onDone: () => void }) {
  const { t } = useI18n();
  const save = useSaveProfile();
  const uploadDoc = useUploadLegalDoc();
  const [f, setF] = useState({
    active: p.active,
    legalBasis: p.legalBasis ?? 'INL_AUTHORIZATION',
    legalReference: p.legalReference ?? '',
    legalDate: p.legalDate ? p.legalDate.slice(0, 10) : '',
    samplingSeconds: String(p.samplingSeconds),
    samplingJustification: p.samplingJustification ?? '',
    retentionDays: String(p.retentionDays),
    maxSessionHours: String(p.maxSessionHours),
    liveViewRoles: p.liveViewRoles as Role[],
    password: '',
    totpCode: '',
  });
  const [route, setRoute] = useState(() => routeRulesOf(p));
  const [eta, setEta] = useState(() => etaRulesOf(p));
  const [tele, setTele] = useState(() => teleRulesOf(p));
  const teleOn = useModule('TELEMATICS').row?.enabled === true;
  const [file, setFile] = useState<File | null>(null);
  const [error, setError] = useState<MessageKey | null>(null);
  const [saved, setSaved] = useState(false);
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((x) => ({ ...x, [k]: v }));
  const sampling = Number(f.samplingSeconds);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setSaved(false);
    try {
      const docId = file
        ? (await uploadDoc.mutateAsync(file)).id
        : (p.legalDocumentId ?? undefined);
      await save.mutateAsync({
        active: f.active,
        legalBasis: f.legalBasis,
        ...(f.legalReference.trim() ? { legalReference: f.legalReference.trim() } : {}),
        ...(f.legalDate ? { legalDate: f.legalDate } : {}),
        ...(docId ? { legalDocumentId: docId } : {}),
        samplingSeconds: sampling,
        ...(sampling < 300 && f.samplingJustification.trim()
          ? { samplingJustification: f.samplingJustification.trim() }
          : {}),
        retentionDays: Number(f.retentionDays),
        maxSessionHours: Number(f.maxSessionHours),
        liveViewRoles: f.liveViewRoles,
        ...routeRulesBody(route),
        ...etaRulesBody(eta),
        ...teleRulesBody(tele),
        password: f.password,
        totpCode: f.totpCode.trim(),
      });
      setF((x) => ({ ...x, password: '', totpCode: '' }));
      save.reset();
      setFile(null);
      setSaved(true);
      onDone();
    } catch (err) {
      // MODULE_OFF идва и от двата модула: телематиката, ако само нейният флаг е включен или модулът ѝ е изключен.
      const etaOn = eta.etaFromPositions || eta.arrivalDetection;
      const teleOff =
        err instanceof ApiError &&
        err.code === 'MODULE_OFF' &&
        tele.telematicsPositions &&
        (!etaOn || !teleOn);
      setError(
        !(err instanceof ApiError)
          ? 'error.generic'
          : teleOff
            ? 'tele.err.MODULE_OFF'
            : (ERRORS[err.code] ?? 'error.validation'),
      );
    }
  }

  return (
    <form onSubmit={submit} className="grid grid-cols-1 gap-4 md:grid-cols-3">
      <label className="flex items-center gap-3 md:col-span-3">
        <input
          type="checkbox"
          className="h-5 w-5 accent-[var(--sky-ink)]"
          checked={f.active}
          onChange={(e) => set('active', e.target.checked)}
        />
        <span className="font-semibold">{t('gps.active')}</span>
      </label>
      <SelectField
        label={t('gps.basis')}
        value={f.legalBasis}
        onChange={(e) => set('legalBasis', e.target.value as typeof f.legalBasis)}
      >
        <option value="INL_AUTHORIZATION">{t('gps.basis.INL_AUTHORIZATION')}</option>
        <option value="UNION_AGREEMENT">{t('gps.basis.UNION_AGREEMENT')}</option>
      </SelectField>
      <TextField
        label={t('gps.reference')}
        maxLength={120}
        value={f.legalReference}
        onChange={(e) => set('legalReference', e.target.value)}
      />
      <TextField
        label={t('gps.date')}
        type="date"
        value={f.legalDate}
        onChange={(e) => set('legalDate', e.target.value)}
      />
      <div className="md:col-span-3">
        <label className="mb-1 block text-[13px] font-semibold text-ink-2" htmlFor="gps-doc">
          {t('gps.document')}
        </label>
        <input
          id="gps-doc"
          type="file"
          accept="image/jpeg,image/png,image/webp"
          onChange={(e) => setFile(e.target.files?.[0] ?? null)}
        />
        {p.legalDocumentId && (
          <p className="mt-1 text-[13px] text-ink-3">{t('gps.documentKept')}</p>
        )}
      </div>
      <TextField
        label={t('gps.sampling')}
        type="number"
        min={120}
        max={900}
        step={30}
        value={f.samplingSeconds}
        onChange={(e) => set('samplingSeconds', e.target.value)}
      />
      <TextField
        label={t('gps.retention')}
        type="number"
        min={1}
        max={90}
        value={f.retentionDays}
        onChange={(e) => set('retentionDays', e.target.value)}
      />
      <TextField
        label={t('gps.maxHours')}
        type="number"
        min={1}
        max={24}
        value={f.maxSessionHours}
        onChange={(e) => set('maxSessionHours', e.target.value)}
      />
      {sampling < 300 && (
        <TextArea
          label={t('gps.justification')}
          className="md:col-span-3"
          value={f.samplingJustification}
          onChange={(e) => set('samplingJustification', e.target.value)}
        />
      )}
      <fieldset className="md:col-span-3">
        <legend className="mb-2 text-[13px] font-semibold text-ink-2">{t('gps.who')}</legend>
        <div className="flex flex-wrap gap-4">
          {LIVE_ROLES.map((r) => (
            <label key={r} className="flex items-center gap-2">
              <input
                type="checkbox"
                className="h-4 w-4"
                checked={f.liveViewRoles.includes(r)}
                onChange={(e) =>
                  set(
                    'liveViewRoles',
                    e.target.checked
                      ? [...f.liveViewRoles, r]
                      : f.liveViewRoles.filter((x) => x !== r),
                  )
                }
              />
              {t(`role.${r}`)}
            </label>
          ))}
        </div>
      </fieldset>
      <GpsRouteFields value={route} onChange={setRoute} />
      <GpsEtaFields value={eta} onChange={setEta} />
      <GpsTelematicsFields value={tele} onChange={setTele} />
      <p className="font-semibold md:col-span-3">{t('gps.reauth')}</p>
      <TextField
        label={t('settings.currentPassword')}
        type="password"
        autoComplete="current-password"
        required
        value={f.password}
        onChange={(e) => set('password', e.target.value)}
      />
      <TextField
        label={t('totp.code')}
        inputMode="numeric"
        autoComplete="one-time-code"
        maxLength={6}
        required
        className="num"
        value={f.totpCode}
        onChange={(e) => set('totpCode', e.target.value.replace(/\D/g, ''))}
      />
      {error && (
        <div className="md:col-span-3">
          <Notice tone="error">{t(error)}</Notice>
        </div>
      )}
      {saved && (
        <div className="md:col-span-3">
          <Notice tone="ok">{t('gps.saved')}</Notice>
        </div>
      )}
      <div className="md:col-span-3">
        <Button type="submit" variant="primary" disabled={save.isPending || uploadDoc.isPending}>
          {t('gps.save')}
        </Button>
      </div>
    </form>
  );
}
