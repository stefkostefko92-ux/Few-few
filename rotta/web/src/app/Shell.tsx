import { Suspense, useEffect } from 'react';
import { NavLink, Outlet, useLocation } from 'react-router';
import { useBrand } from '@/api/brand';
import { useDeadlineSummary } from '@/api/deadlines';
import { useReportSummary } from '@/api/driverReports';
import { useChats } from '@/api/chat';
import { ApiError } from '@/api/client';
import { useLogout, useSwitchCompany } from '@/api/queries';
import { useI18n } from '@/i18n/I18n';
import type { MessageKey } from '@/i18n/it';
import { ReportAlerts } from '@/reports/ReportAlerts';
import { BrandMark } from '@/ui/BrandMark';
import { Icon } from '@/ui/Icon';
import type { IconName } from '@/ui/icons';
import { can, isPayroll, seesPresenze, useSession } from './session';
import { SubscriptionBanner } from './SubscriptionBanner';
import { InvitationsBanner } from './InvitationsBanner';
import { PageBoundary } from './PageBoundary';
import type { Role } from '@/api/schemas';

interface NavItem {
  to: string;
  icon: IconName;
  label: MessageKey;
  min?: Role;
  /**
   * `master` — само за платформения админ, не в поддръжка (SPEC инв. 63); `any` — и без фирма; `presenze` — при
   * включен модул, от MANAGER нагоре и за консултанта (SPEC инв. 91).
   */
  scope?: 'master' | 'any' | 'presenze';
}

/** Менюто на групи по това, което офисът прави; група без видима страница не се показва. */
const GROUPS: { id: string; label: MessageKey; items: NavItem[] }[] = [
  {
    id: 'work',
    label: 'nav.group.work',
    items: [
      { to: '/', icon: 'Today', label: 'nav.today' },
      { to: '/piano', icon: 'CalendarMonth', label: 'nav.plan' },
      { to: '/commesse', icon: 'Inventory2', label: 'nav.commesse' },
      { to: '/viaggi', icon: 'Route', label: 'nav.trips' },
      { to: '/mappa', icon: 'Map', label: 'nav.map' },
    ],
  },
  {
    id: 'talk',
    label: 'nav.group.talk',
    items: [
      { to: '/messaggi', icon: 'Forum', label: 'nav.messages' },
      { to: '/segnalazioni', icon: 'Report', label: 'nav.reports' },
    ],
  },
  {
    id: 'records',
    label: 'nav.group.records',
    items: [
      { to: '/autisti', icon: 'IdCard', label: 'nav.drivers' },
      { to: '/mezzi', icon: 'LocalShipping', label: 'nav.fleet' },
      { to: '/clienti', icon: 'Storefront', label: 'nav.customers' },
    ],
  },
  {
    id: 'checks',
    label: 'nav.group.checks',
    items: [
      { to: '/km', icon: 'Speed', label: 'nav.km', min: 'MANAGER' },
      { to: '/scadenze', icon: 'Schedule', label: 'nav.deadlines', min: 'DISPATCHER' },
      { to: '/manutenzione', icon: 'Build', label: 'nav.maintenance', min: 'MANAGER' },
      { to: '/tachigrafo', icon: 'History', label: 'nav.tacho', min: 'MANAGER' },
    ],
  },
  {
    id: 'admin',
    label: 'nav.group.admin',
    items: [
      { to: '/fatture', icon: 'ReceiptLong', label: 'nav.invoices', min: 'MANAGER' },
      { to: '/margini', icon: 'Payments', label: 'nav.margin', min: 'MANAGER' },
      { to: '/tariffe', icon: 'Description', label: 'nav.tariffs', min: 'DISPATCHER' },
      { to: '/pallet', icon: 'Inventory2', label: 'nav.pallets', min: 'DISPATCHER' },
      { to: '/carburante', icon: 'CardMembership', label: 'nav.fuelToll', min: 'MANAGER' },
      { to: '/subvettori', icon: 'LocalShipping', label: 'nav.carriers', min: 'MANAGER' },
      { to: '/presenze', icon: 'Group', label: 'nav.presenze', scope: 'presenze' },
    ],
  },
  {
    id: 'account',
    label: 'nav.group.account',
    items: [
      { to: '/abbonamento', icon: 'CardMembership', label: 'nav.billing', min: 'ADMIN' },
      { to: '/integrazioni', icon: 'Link', label: 'nav.integrations', min: 'ADMIN' },
      { to: '/impostazioni', icon: 'Settings', label: 'nav.settings', scope: 'any' },
      { to: '/master', icon: 'ShieldPerson', label: 'nav.master', scope: 'master' },
    ],
  },
];

const ITEM =
  'flex flex-col items-center gap-1 rounded-2xl px-1 py-2 text-center text-[11.5px] leading-tight font-semibold md:flex-row md:gap-3 md:px-3 md:py-1.5 md:text-left md:text-[14px] md:[@media(max-height:960px)]:py-0.5';
const BADGE =
  'num absolute -top-1.5 -right-2.5 grid h-4 min-w-4 place-items-center rounded-full px-1 text-[10px] font-bold text-panel';

/** Заглавието от index.html; броят на отворените сигнали стои пред него. */
const TITLE = 'Rotta — Ufficio';

/** Рамката: лента вляво на групи (на тясно — иконка над името), горе — фирмата и връзката на живо. */
export function Shell({ live }: { live: boolean }) {
  const { t } = useI18n();
  const { pathname } = useLocation();
  const me = useSession();
  const logout = useLogout();
  const switchCompany = useSwitchCompany();
  // Консултантът по заплатите стига само до Presenze: без чат, лого и сигнали (сървърът — 403).
  const office = Boolean(me.company) && !isPayroll(me);
  const chats = useChats(office);
  const brand = useBrand(office);
  const unread = (chats.data ?? []).reduce((n, c) => n + c.unread, 0);
  const dues = useDeadlineSummary(Boolean(me.company) && can(me, 'DISPATCHER'));
  const due = dues.data ? dues.data.overdue + dues.data.soon : 0;
  const reports = useReportSummary(office);
  const open = reports.data ?? 0;
  const visible = (n: NavItem) =>
    n.scope === 'master'
      ? me.platformAdmin && !me.support
      : n.scope === 'presenze'
        ? seesPresenze(me)
        : n.scope === 'any' || (office && (!n.min || can(me, n.min)));
  const groups = GROUPS.map((g) => ({ ...g, items: g.items.filter(visible) })).filter(
    (g) => g.items.length > 0,
  );
  // Броят на отворените сигнали стои и в заглавието на раздела — вижда се и когато разделът не е отпред.
  useEffect(() => {
    document.title = open > 0 ? `(${open}) ${TITLE}` : TITLE;
  }, [open]);
  return (
    <div className="flex min-h-dvh">
      <nav
        aria-label="Rotta"
        className="sticky top-0 flex h-dvh w-[92px] shrink-0 flex-col items-stretch overflow-x-hidden overflow-y-auto border-r border-line bg-panel px-2 py-4 md:w-56 md:px-3"
      >
        <div
          className="mb-4 flex items-center justify-center gap-1.5 md:justify-start md:px-3 md:[@media(max-height:960px)]:mb-2"
          title="Rotta"
        >
          <span className="h-2.5 w-2.5 rounded-full bg-amber" />
          <span className="text-[17px] font-extrabold tracking-tight">Rotta</span>
        </div>
        {groups.map((g, i) => (
          <div
            key={g.id}
            role="group"
            aria-labelledby={`nav-${g.id}`}
            // На тясна лента групите дели линия, на широка — заглавие; „Account“ стои долу, с изхода.
            className={`flex flex-col gap-0.5 ${i > 0 ? 'border-t border-line pt-2 md:border-t-0 md:pt-0' : ''} ${
              g.id === 'account'
                ? 'mt-auto pt-2'
                : i > 0
                  ? 'mt-2 md:mt-3 md:[@media(max-height:960px)]:mt-1.5'
                  : ''
            }`}
          >
            <p
              id={`nav-${g.id}`}
              className="sr-only md:not-sr-only md:px-3 md:pb-1 md:text-[12px] md:font-semibold md:text-ink-3 md:[@media(max-height:960px)]:pb-0.5"
            >
              {t(g.label)}
            </p>
            {g.items.map((n) => (
              <NavLink
                key={n.to}
                to={n.to}
                end={n.to === '/'}
                className={({ isActive }) =>
                  `${ITEM} ${isActive ? 'bg-road text-ink' : 'text-ink-3 hover:bg-road hover:text-ink'}`
                }
              >
                <span className="relative">
                  <Icon name={n.icon} size={22} />
                  {n.to === '/scadenze' && due > 0 && (
                    <span className={`${BADGE} bg-danger`} aria-label={t('dl.badge', { n: due })}>
                      {due}
                    </span>
                  )}
                  {n.to === '/segnalazioni' && open > 0 && (
                    <span
                      className={`${BADGE} bg-danger`}
                      aria-label={t('reports.badge', { n: open })}
                    >
                      {open}
                    </span>
                  )}
                  {n.to === '/messaggi' && unread > 0 && (
                    <span
                      className={`${BADGE} bg-amber`}
                      aria-label={t('chat.unread', { n: unread })}
                    >
                      {unread}
                    </span>
                  )}
                </span>
                <span className="max-w-full break-words hyphens-auto">{t(n.label)}</span>
              </NavLink>
            ))}
            {g.id === 'account' && (
              <button
                type="button"
                onClick={() =>
                  logout.mutate(undefined, { onSettled: () => window.location.assign('/') })
                }
                className={`${ITEM} text-ink-3 hover:bg-road hover:text-ink`}
              >
                <Icon name="Logout" size={22} />
                <span>{t('nav.logout')}</span>
              </button>
            )}
          </div>
        ))}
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
            {office && (
              <span className="flex items-center gap-2 whitespace-nowrap text-ink-2" role="status">
                <span className={`h-2 w-2 rounded-full ${live ? 'bg-ok' : 'bg-ink-3'}`} />
                {live ? t('live.on') : t('live.off')}
              </span>
            )}
            <span className="hidden text-ink-2 sm:inline">{me.user.name}</span>
          </div>
        </header>
        <SubscriptionBanner />
        <InvitationsBanner />
        {switchCompany.error instanceof ApiError &&
          switchCompany.error.code === 'TOTP_REQUIRED' && (
            <p role="alert" className="border-b border-amber bg-amber-soft px-6 py-2 text-[14px]">
              {t('company.totpRequired')}
            </p>
          )}
        <main className="min-w-0 flex-1 px-6 py-6">
          {/* Страниците се теглят при първото отваряне; мястото е запазено, за да не скача долният ред (CLS). */}
          <PageBoundary resetKey={pathname}>
            <Suspense
              fallback={
                <p role="status" className="min-h-96 text-ink-3">
                  {t('common.loading')}
                </p>
              }
            >
              <Outlet />
            </Suspense>
          </PageBoundary>
        </main>
        <ReportAlerts />
      </div>
    </div>
  );
}
