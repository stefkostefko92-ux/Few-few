import { useState, type FormEvent } from 'react';
import { ApiError } from '@/api/client';
import { errorKey } from '@/api/errors';
import { useAudit, useChangePassword, usePrefs, useProfile } from '@/api/queries';
import type { Locale, Theme } from '@/api/schemas';
import { can, isPayroll, useSession } from '@/app/session';
import { useI18n } from '@/i18n/I18n';
import type { MessageKey } from '@/i18n/it';
import { COMPANY_TZ } from '@/lib/format';
import { Button } from '@/ui/Button';
import { Segmented, TextField } from '@/ui/Field';
import { Notice, PageHeader, Panel } from '@/ui/Page';
import { QueryState } from '@/ui/QueryState';
import { Settle } from '@/ui/Settle';
import { BrandSettings } from '@/settings/Brand';
import { ChecklistEditor } from '@/settings/Checklist';
import { Closure } from '@/settings/Closure';
import { CompanySettings } from '@/settings/Company';
import { DepotSettings } from '@/settings/Depot';
import { Export } from '@/settings/Export';
import { GpsEditor, GpsSummary } from '@/settings/Gps';
import { EtaSwitch } from '@/settings/GpsEta';
import { Members } from '@/settings/Members';
import { PayrollSettings } from '@/settings/Payroll';
import { ReadReceipts } from '@/settings/ReadReceipts';

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <Panel className="p-6">
      <h2 className="mb-4 text-lg font-bold">{title}</h2>
      {children}
    </Panel>
  );
}

function PasswordForm() {
  const { t } = useI18n();
  const change = useChangePassword();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [done, setDone] = useState(false);
  const [error, setError] = useState<MessageKey | null>(null);
  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setDone(false);
    try {
      await change.mutateAsync({ currentPassword: current, newPassword: next });
      setCurrent('');
      setNext('');
      change.reset();
      setDone(true);
    } catch (err) {
      setError(
        err instanceof ApiError && err.code === 'REAUTH_FAILED'
          ? 'settings.err.REAUTH_FAILED'
          : errorKey(err),
      );
    }
  }
  return (
    <form onSubmit={submit} className="grid max-w-xl grid-cols-1 gap-4 sm:grid-cols-2">
      <TextField
        label={t('settings.currentPassword')}
        type="password"
        autoComplete="current-password"
        required
        maxLength={256}
        value={current}
        onChange={(e) => setCurrent(e.target.value)}
      />
      <TextField
        label={t('settings.newPassword')}
        type="password"
        autoComplete="new-password"
        minLength={12}
        maxLength={256}
        required
        hint={t('settings.passwordHint')}
        value={next}
        onChange={(e) => setNext(e.target.value)}
      />
      {error && (
        <div className="sm:col-span-2">
          <Notice tone="error">{t(error)}</Notice>
        </div>
      )}
      {done && (
        <div className="sm:col-span-2">
          <Notice tone="ok">{t('settings.passwordChanged')}</Notice>
        </div>
      )}
      <div className="sm:col-span-2">
        <Button type="submit" icon="LockReset" disabled={change.isPending || next.length < 12}>
          {t('settings.changePassword')}
        </Button>
      </div>
    </form>
  );
}

/** Настройките: предпочитанията са в базата (SPEC инв. 50); правилата за GPS се виждат, сменя ги само OWNER. */
export function Settings() {
  const { t, tag } = useI18n();
  const me = useSession();
  const prefs = usePrefs();
  const admin = can(me, 'ADMIN');
  const owner = me.role === 'OWNER' && !me.support;
  // Консултантът по заплатите вижда само вида, езика и паролата си (SPEC инв. 91).
  const office = Boolean(me.company) && !isPayroll(me);
  const profile = useProfile(can(me, 'MANAGER'));
  const audit = useAudit(admin);
  const [editingGps, setEditingGps] = useState(false);

  return (
    <>
      <PageHeader title={t('settings.title')} />
      <Settle>
        <div className="flex flex-col gap-6">
          <Section title={t('settings.appearance')}>
            {prefs.error && (
              <div className="mb-4">
                <Notice tone="error">{t(errorKey(prefs.error))}</Notice>
              </div>
            )}
            <div className="flex flex-wrap gap-6">
              <Segmented<Theme>
                label={t('settings.appearance')}
                value={me.prefs.theme}
                onChange={(theme) => prefs.mutate({ theme })}
                options={[
                  { value: 'light', label: t('settings.theme.light') },
                  { value: 'dark', label: t('settings.theme.dark') },
                  { value: 'system', label: t('settings.theme.system') },
                ]}
              />
              <Segmented<Locale>
                label={t('settings.language')}
                value={me.prefs.locale}
                onChange={(locale) => prefs.mutate({ locale })}
                options={[
                  { value: 'it', label: 'Italiano' },
                  { value: 'en', label: 'English' },
                  { value: 'bg', label: 'Български' },
                ]}
              />
            </div>
          </Section>
          <Section title={t('settings.password')}>
            <PasswordForm />
          </Section>
          {office && (
            <Section title={t('settings.company')}>
              <CompanySettings />
            </Section>
          )}
          {office && (
            <Section title={t('settings.depot')}>
              <DepotSettings />
            </Section>
          )}
          {office && (
            <Section title={t('settings.brand')}>
              <BrandSettings />
            </Section>
          )}
          {profile.data && (
            <Section title={t('settings.gps')}>
              {editingGps ? (
                <GpsEditor p={profile.data} onDone={() => setEditingGps(false)} />
              ) : (
                <>
                  <GpsSummary p={profile.data} />
                  {owner ? (
                    <Button className="mt-4" icon="Edit" onClick={() => setEditingGps(true)}>
                      {t('gps.edit')}
                    </Button>
                  ) : (
                    <p className="mt-2 text-[13px] text-ink-3">{t('settings.gpsOwner')}</p>
                  )}
                  {can(me, 'DISPATCHER') && <EtaSwitch />}
                </>
              )}
            </Section>
          )}
          {me.company && can(me, 'MANAGER') && (
            <Section title={t('pay.set.title')}>
              <PayrollSettings />
            </Section>
          )}
          {me.company && can(me, 'MANAGER') && (
            <Section title={t('reads.title')}>
              <ReadReceipts />
            </Section>
          )}
          {can(me, 'DISPATCHER') && (
            <Section title={t('settings.checklist')}>
              <ChecklistEditor />
            </Section>
          )}
          {admin && (
            <Section title={t('settings.members')}>
              <Members />
            </Section>
          )}
          {owner && (
            <Section title={t('export.title')}>
              <Export />
            </Section>
          )}
          {owner && (
            <Section title={t('closure.title')}>
              <Closure />
            </Section>
          )}
          {admin && (
            <Section title={t('settings.audit')}>
              <QueryState query={audit} />
              {audit.data?.length === 0 && <p className="text-ink-3">{t('settings.auditEmpty')}</p>}
              <ul className="num max-h-96 divide-y divide-line overflow-y-auto text-[13px]">
                {(audit.data ?? []).map((e) => (
                  <li key={e.id} className="flex flex-wrap gap-4 py-2">
                    <span className="w-40 text-ink-3">
                      {new Date(e.at).toLocaleString(tag, { timeZone: COMPANY_TZ })}
                    </span>
                    <span className="font-semibold">{e.action}</span>
                    <span className="text-ink-3">{e.entity}</span>
                  </li>
                ))}
              </ul>
            </Section>
          )}
        </div>
      </Settle>
    </>
  );
}
