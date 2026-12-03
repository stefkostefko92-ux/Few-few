import { useEffect } from 'react';
import { NavLink, Outlet } from 'react-router';
import { useBrand } from '@/api/brand';
import { useDeadlineSummary } from '@/api/deadlines';
import { useReportSummary } from '@/api/driverReports';
import { useChats, useLogout, useSwitchCompany } from '@/api/queries';
import { useI18n } from '@/i18n/I18n';
import type { MessageKey } from '@/i18n/it';
import { ReportAlerts } from '@/reports/ReportAlerts';
import { BrandMark } from '@/ui/BrandMark';
import { Icon } from '@/ui/Icon';
import type { IconName } from '@/ui/icons';
import { can, useSession } from './session';
import { SubscriptionBanner } from './SubscriptionBanner';
import type { Role } from '@/api/schemas';

/** `company` — само във фирма; `master` — само за платформения админ, не в поддръжка (SPEC инв. 63). */
const NAV: {
  to: string;
  icon: IconName;
  label: MessageKey;
  min?: Role;
  scope?: 'master' | 'any';
}[] = [
  { to: '/', icon: 'Today', label: 'nav.today' },
  { to: '/piano', icon: 'CalendarMonth', label: 'nav.plan' },
  { to: '/viaggi', icon: 'Route', label: 'nav.trips' },
  { to: '/mappa', icon: 'Map', label: 'nav.map' },
  { to: '/messaggi', icon: 'Forum', label: 'nav.messages' },
  { to: '/segnalazioni', icon: 'Report', label: 'nav.reports' },
  { to: '/autisti', icon: 'IdCard', label: 'nav.drivers' },
  { to: '/mezzi', icon: 'LocalShipping', label: 'nav.fleet' },
  { to: '/clienti', icon: 'Storefront', label: 'nav.customers' },
  { to: '/km', icon: 'Speed', label: 'nav.km', min: 'MANAGER' },
  { to: '/scadenze', icon: 'Schedule', label: 'nav.deadlines', min: 'DISPATCHER' },
  { to: '/tachigrafo', icon: 'History', label: 'nav.tacho', min: 'MANAGER' },
  { to: '/fatture', icon: 'Description', label: 'nav.invoices', min: 'MANAGER' },
  { to: '/margini', icon: 'Payments', label: 'nav.margin', min: 'MANAGER' },
  { to: '/abbonamento', icon: 'Payments', label: 'nav.billing', min: 'ADMIN' },
  { to: '/impostazioni', icon: 'Settings', label: 'nav.settings', scope: 'any' },
  { to: '/master', icon: 'ShieldPerson', label: 'nav.master', scope: 'master' },
];

/** Заглавието от index.html; броят на отворените сигнали стои пред него. */
const TITLE = 'Rotta — Ufficio';

/** Рамката: тясна лента вляво (иконка над името), горе — фирмата, връзката на живо, изходът. */
export function Shell({ live }: { live: boolean }) {
  const { t } = useI18n();
  const me = useSession();
  const logout = useLogout();
  const switchCompany = useSwitchCompany();
  const chats = useChats(Boolean(me.company));
  const brand = useBrand(Boolean(me.company));
  const unread = (chats.data ?? []).reduce((n, c) => n + c.unread, 0);
  const dues = useDeadlineSummary(Boolean(me.company) && can(me, 'DISPATCHER'));
  const due = dues.data ? dues.data.overdue + dues.data.soon : 0;
  const reports = useReportSummary(Boolean(me.company));
  const open = reports.data ?? 0;
  // Броят на отворените сигнали стои и в заглавието на раздела — вижда се и когато разделът не е отпред.
  useEffect(() => {
    document.title = open > 0 ? `(${open}) ${TITLE}` : TITLE;
  }, [open]);
  return (
    <div className="flex min-h-dvh">
      <nav
        aria-label="Rotta"
        className="sticky top-0 flex h-dvh w-[92px] shrink-0 flex-col items-stretch gap-1 overflow-x-hidden overflow-y-auto border-r border-line bg-panel px-2 py-4 md:w-56 md:px-3"
      >
        <div
          className="mb-4 flex items-center justify-center gap-1.5 md:justify-start md:px-3"
          title="Rotta"
        >
          <span className="h-2.5 w-2.5 rounded-full bg-amber" />
          <span className="text-[17px] font-extrabold tracking-tight">Rotta</span>
        </div>
        {NAV.filter((n) =>
          n.scope === 'master'
            ? me.platformAdmin && !me.support
            : n.scope === 'any' || (Boolean(me.company) && (!n.min || can(me, n.min))),
        ).map((n) => (
          <NavLink
            key={n.to}
            to={n.to}
            end={n.to === '/'}
            className={({ isActive }) =>
              `flex flex-col items-center gap-1 rounded-2xl px-1 py-2 text-center text-[11.5px] leading-tight font-semibold md:flex-row md:gap-3 md:px-3 md:py-2.5 md:text-left md:text-[14px] ${
                isActive ? 'bg-road text-ink' : 'text-ink-3 hover:bg-road hover:text-ink'
              }`
            }
          >
            <span className="relative">
              <Icon name={n.icon} size={22} />
              {n.to === '/scadenze' && due > 0 && (
                <span
                  className="num absolute -top-1.5 -right-2.5 grid h-4 min-w-4 place-items-center rounded-full bg-danger px-1 text-[10px] font-bold text-panel"
                  aria-label={t('dl.badge', { n: due })}
                >
                  {due}
                </span>
              )}
              {n.to === '/segnalazioni' && open > 0 && (
                <span
                  className="num absolute -top-1.5 -right-2.5 grid h-4 min-w-4 place-items-center rounded-full bg-danger px-1 text-[10px] font-bold text-panel"
                  aria-label={t('reports.badge', { n: open })}
                >
                  {open}
                </span>
              )}
              {n.to === '/messaggi' && unread > 0 && (
                <span
                  className="num absolute -top-1.5 -right-2.5 grid h-4 min-w-4 place-items-center rounded-full bg-amber px-1 text-[10px] font-bold text-panel"
                  aria-label={t('chat.unread', { n: unread })}
                >
                  {unread}
                </span>
              )}
            </span>
            <span className="max-w-full break-words hyphens-auto">{t(n.label)}</span>
          </NavLink>
        ))}
        <button
          type="button"
          onClick={() => logout.mutate(undefined, { onSettled: () => window.location.assign('/') })}
          className="mt-auto flex flex-col items-center gap-1 rounded-2xl px-1 py-2 text-[11.5px] font-semibold text-ink-3 hover:bg-road hover:text-ink md:flex-row md:gap-3 md:px-3 md:py-2.5 md:text-[14px]"
        >
          <Icon name="Logout" size={22} />
          <span>{t('nav.logout')}</span>
        </button>
      </nav>
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-14 items-center justify-between gap-4 border-b border-line bg-panel/80 px-6 backdrop-blur">
          <div className="flex min-w-0 items-center gap-3">
            {brand.data && <BrandMark brand={brand.data} size={30} />}
            {me.companies.length > 1 ? (
              <label className="flex items-center gap-2 text-[14px] font-semibold">
                <span className="sr-only">{t('company.switch')}</span>
                <select
                  className="h-8 rounded-full border border-line-strong bg-panel px-3"
                  value={me.company?.id ?? ''}
                  onChange={(e) => switchCompany.mutate(e.target.value)}
                >
                  {me.companies.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </label>
            ) : (
              <span className="truncate text-[14px] font-semibold">{me.company?.name}</span>
            )}
            {me.role && <span className="text-[13px] text-ink-3">{t(`role.${me.role}`)}</span>}
          </div>
          <div className="flex items-center gap-4 text-[13px]">
            {me.company && (
              <span className="flex items-center gap-2 text-ink-2" role="status">
                <span className={`h-2 w-2 rounded-full ${live ? 'bg-ok' : 'bg-ink-3'}`} />
                {live ? t('live.on') : t('live.off')}
              </span>
            )}
            <span className="hidden text-ink-2 sm:inline">{me.user.name}</span>
          </div>
        </header>
        <SubscriptionBanner />
        <main className="min-w-0 flex-1 px-6 py-6">
          <Outlet />
        </main>
        <ReportAlerts />
      </div>
    </div>
  );
}
