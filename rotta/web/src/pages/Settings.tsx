import { useState, type FormEvent } from 'react';
import { ApiError } from '@/api/client';
import { useAudit, useChangePassword, useMembers, usePrefs, useProfile } from '@/api/queries';
import type { Locale, Role, Theme } from '@/api/schemas';
import { can, useSession } from '@/app/session';
import { useI18n } from '@/i18n/I18n';
import { Button } from '@/ui/Button';
import { Segmented, TextField } from '@/ui/Field';
import { Notice, PageHeader, Panel } from '@/ui/Page';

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
  const [error, setError] = useState<string | null>(null);
  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setDone(false);
    try {
      await change.mutateAsync({ currentPassword: current, newPassword: next });
      setCurrent('');
      setNext('');
      setDone(true);
    } catch (err) {
      setError(
        err instanceof ApiError && err.code === 'REAUTH_FAILED'
          ? t('settings.err.REAUTH_FAILED')
          : t('error.validation'),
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
        value={current}
        onChange={(e) => setCurrent(e.target.value)}
      />
      <TextField
        label={t('settings.newPassword')}
        type="password"
        autoComplete="new-password"
        minLength={12}
        required
        value={next}
        onChange={(e) => setNext(e.target.value)}
      />
      {error && (
        <div className="sm:col-span-2">
          <Notice tone="error">{error}</Notice>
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
  const profile = useProfile();
  const members = useMembers(admin);
  const audit = useAudit(admin);

  return (
    <>
      <PageHeader title={t('settings.title')} />
      <div className="flex flex-col gap-6">
        <Section title={t('settings.appearance')}>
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
        <Section title={t('settings.gps')}>
          {profile.data && (
            <div className="flex flex-col gap-2 text-ink-2">
              <p>
                {profile.data.active
                  ? t('settings.gpsOn', {
                      minutes: Math.round(profile.data.samplingSeconds / 60),
                      days: profile.data.retentionDays,
                    })
                  : t('settings.gpsOff')}
              </p>
              {profile.data.active && (
                <p>
                  {t('settings.gpsWho', {
                    roles: profile.data.liveViewRoles.map((r) => t(`role.${r as Role}`)).join(', '),
                  })}
                </p>
              )}
              <p className="text-[13px] text-ink-3">{t('settings.gpsOwner')}</p>
            </div>
          )}
        </Section>
        {admin && (
          <Section title={t('settings.members')}>
            <ul className="divide-y divide-line">
              {(members.data ?? []).map((m) => (
                <li key={m.id} className="flex flex-wrap items-center gap-4 py-2.5">
                  <span className="min-w-[200px] flex-1 font-semibold">{m.user.name}</span>
                  <span className="min-w-[220px] flex-1 text-ink-2">{m.user.email}</span>
                  <span className="text-[13px] text-ink-3">{t(`role.${m.role}`)}</span>
                </li>
              ))}
            </ul>
          </Section>
        )}
        {admin && (
          <Section title={t('settings.audit')}>
            <ul className="num max-h-96 divide-y divide-line overflow-y-auto text-[13px]">
              {(audit.data ?? []).map((e) => (
                <li key={e.id} className="flex flex-wrap gap-4 py-2">
                  <span className="w-40 text-ink-3">{new Date(e.at).toLocaleString(tag)}</span>
                  <span className="font-semibold">{e.action}</span>
                  <span className="text-ink-3">{e.entity}</span>
                </li>
              ))}
            </ul>
          </Section>
        )}
      </div>
    </>
  );
}
