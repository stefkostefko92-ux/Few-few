// frontend/src/pages/ServerHome.jsx
// Overview — кабината на сървъра („Кокпит“, собственикът, 28.11.2026).
//
// В центъра — HUD кръгът със свободните тикети и 3D реакторът зад него; около кръга —
// показанията (първи отговор, оценка, нови и затворени за периода). Вляво — пултът
// (бързи действия + състояние на системата), вдясно — опашката с последните тикети,
// отдолу — конзолен ред с цялото състояние като текст (четим близнак на HUD-а).
//
// Дисциплина (dataviz): филтърът за период е ЕДИН ред НАД всичко, което
// скоупва (не по един на карта); при презареждане държим предишния рендер на
// намалена плътност вместо скелет (без скок на оформлението); всяка графика
// има четим близнак (table view / директни етикети); статусните цветове идват
// с иконка и текст, никога само цвят.
import { useState } from "react";
import { useParams, Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import {
  FileText, LineChart, Bot, CheckCircle2, Circle, ArrowRight,
  Activity, Plus, Send, ChevronRight, AlertCircle, TrendingUp, TrendingDown, Minus,
} from "../components/icons";
import { getServer, getPanels, getForms, getDashboard, getStatus } from "../api";
import ServerMeta from "../components/ServerCrest";
import AreaChart from "../components/charts/AreaChart";
import BarList from "../components/charts/BarList";
import { CockpitStage } from "../components/Cockpit";
import { useT } from "../contexts/I18nContext";
import { botInviteUrl } from "../lib/invite";
import LoadFailed from "../components/LoadFailed";

const PERIODS = [7, 14, 30];

export default function ServerHome() {
  const { serverId } = useParams();
  const { t } = useT();
  const [days, setDays] = useState(14);


  const { data: server, isLoading: serverLoading, isLoadingError: serverFailed, error: serverError, refetch: refetchServer } = useQuery({
    queryKey: ["server", serverId],
    queryFn: () => getServer(serverId),
    retry: 1,
  });
  const { data: dash, isLoading: dashLoading, isFetching: dashFetching, isLoadingError: dashFailed, refetch: refetchDash } = useQuery({
    queryKey: ["dashboard", serverId, days],
    queryFn: () => getDashboard(serverId, days),
    enabled: !!server,
    // Държи предишните данни при смяна на периода — иначе екранът мига в скелет.
    placeholderData: (prev) => prev,
  });
  const { data: lastStatus, isError: statusFailed } = useQuery({
    queryKey: ["public-status"],
    queryFn: getStatus,
    enabled: !!server,
    refetchInterval: 60_000,
  });
  // Старо „работи“ не е текущо състояние (както в StatusPage.jsx).
  const status = statusFailed ? undefined : lastStatus;
  const { data: panels, isLoadingError: panelsFailed, refetch: refetchPanels } = useQuery({ queryKey: ["panels", serverId], queryFn: () => getPanels(serverId), enabled: !!server });
  const { data: forms, isLoadingError: formsFailed, refetch: refetchForms } = useQuery({ queryKey: ["forms", serverId], queryFn: () => getForms(serverId), enabled: !!server });

  if (serverLoading) return <OverviewSkeleton />;

  // Вече не е в сървъра или няма правото: „Опитай пак“ не може да помогне.
  if (serverFailed && serverError?.response?.status === 403) {
    return (
      <div className="p-4 sm:p-6 lg:p-8 flex flex-col items-center justify-center min-h-64 text-center" role="alert">
        <h2 className="text-lg font-semibold text-cs-text mb-2">{t("overview.noAccess.title")}</h2>
        <p className="text-cs-muted text-sm max-w-md">{t("overview.noAccess.body")}</p>
      </div>
    );
  }

  // Само 404 значи „ботът не е добавен“. Прекъсната връзка или рестарт на сървъра не бива да пращат
  // човека да кани наново бот, който си е там.
  if (serverFailed && serverError?.response?.status !== 404) {
    return <div className="p-4 sm:p-6 lg:p-8"><LoadFailed onRetry={refetchServer} /></div>;
  }

  if (serverFailed && serverError?.response?.status === 404) {
    return (
      <div className="p-4 sm:p-6 lg:p-8 flex flex-col items-center justify-center min-h-64 text-center" role="alert">
        <Bot className="w-10 h-10 text-cs-cyan mb-3" aria-hidden="true" />
        <h2 className="text-lg font-semibold text-cs-text mb-2">{t("overview.notSetup.title")}</h2>
        <p className="text-cs-muted text-sm">{t("overview.notSetup.body")}</p>
        <a
          href={botInviteUrl(serverId)}
          target="_blank" rel="noopener noreferrer"
          className="cs-btn-primary mt-4 inline-flex items-center gap-2"
        >
          {t("overview.notSetup.invite")}
        </a>
      </div>
    );
  }

  const k = dash?.kpis;
  const live = dash?.live;
  const botStatus = status?.services?.bot?.status;

  return (
    <div className="p-4 sm:p-6 lg:p-8 max-w-[1400px]">
      {/* ── Заглавие (концепцията, 10.10.2026) ─────────────────────────────
          Името на сървъра е в горната лента; тук — „Преглед“, подзаглавие и
          тарифата/ботът като чипове. `/api/status` говори на речника
          operational|degraded|down (не „ok“ — 07.08.2026). */}
      <div className="flex flex-wrap items-end justify-between gap-4 mb-4">
        <div className="min-w-0">
          <h1 className="!text-[1.75rem] sm:!text-3xl text-cs-text leading-tight">{t("overview.title")}</h1>
          <p className="text-sm text-cs-muted mt-1">{t("overview.subtitle")}</p>
          <div className="mt-3">
            <ServerMeta server={server} botOnline={status?.services?.bot?.status === "operational"} />
          </div>
        </div>

        {/* Един филтър-ред над всичко, което скоупва — сегментиран превключвател. */}
        <div className="inline-flex items-center gap-1 cs-panel p-1" role="group" aria-label={t("overview.timeRange")}>
          {PERIODS.map((p) => (
            <button
              key={p}
              type="button"
              onClick={() => setDays(p)}
              aria-pressed={days === p}
              className={`min-h-[32px] px-3 rounded-sm font-wide text-[13px] font-bold tabular-nums transition-colors ${
                days === p
                  ? "bg-cs-cyan text-cs-bg shadow-[0_0_14px_rgba(143,230,0,0.35)]"
                  : "text-cs-muted hover:text-cs-text hover:bg-cs-cyan/[0.06]"
              }`}
            >
              {t(`overview.range.${p}`)}
            </button>
          ))}
        </div>
      </div>

      {dashFailed && <LoadFailed className="mb-6" onRetry={refetchDash} />}

      {/* Задържаме предишния рендер при презареждане — без скелет-мигане */}
      {!dashFailed && <div className={dashFetching && !dashLoading ? "opacity-60 transition-opacity" : "transition-opacity"}>
        {/* ── Кабината ─────────────────────────────────────────────────── */}
        <CockpitStage
          label={t("overview.rightNow")}
          left={<ControlScreen serverId={serverId} status={status} />}
          hud={<Hud live={live} kpis={k} satisfaction={dash?.satisfaction} days={days} loading={dashLoading} />}
          right={<QueueScreen tickets={dash?.recentTickets} serverId={serverId} />}
        />
        <p className="cp-console">
          <span className="cp-prompt" aria-hidden="true">&gt;</span>
          <i>{server?.name || t("common.server")}</i>{" "}
          {t("overview.console", {
            open: live?.openTickets ?? "—",
            claimed: live?.claimedTickets ?? "—",
            pending: live?.pendingApplications ?? "—",
            apps: withDelta(k?.applications),
            days,
          })}
          {" · "}
          {t("overview.console.bot", { state: t(`overview.status.${STATUS_WORD[botStatus] || "unknown"}`) })}
          <span className="cp-caret" aria-hidden="true" />
        </p>

        {/* ── Графика + разпределение ──────────────────────────────────── */}
        <div className="grid grid-cols-1 xl:grid-cols-3 gap-4 mt-6 mb-8">
          <section className="cs-card xl:col-span-2" aria-labelledby="activity-h">
            <div className="flex items-center justify-between mb-3">
              <h2 id="activity-h" className="!text-base text-cs-text flex items-center gap-2">
                <Activity className="w-4 h-4 text-cs-cyan" aria-hidden="true" /> {t("overview.activity")}
              </h2>
              <span className="text-[13px] text-cs-dim">{t("overview.kpi.lastDays", { days })}</span>
            </div>
            {dashLoading
              ? <div className="h-[280px] animate-pulse bg-cs-panel rounded-sm" />
              : <AreaChart data={dash?.series || []} height={280} />}
          </section>
          <section className="cs-card" aria-labelledby="dist-h">
            <h2 id="dist-h" className="!text-base text-cs-text mb-3">{t("overview.byPanel")}</h2>
            <BarList items={dash?.distribution || []} emptyLabel={t("overview.byPanel.empty")} />
          </section>
        </div>
      </div>}

      {/* Без панелите и формите списъкът би казал „не си създал панел“ на човек с десет. */}
      {panelsFailed || formsFailed
        ? <LoadFailed className="mb-8" onRetry={() => { if (panelsFailed) refetchPanels(); if (formsFailed) refetchForms(); }} />
        : <GettingStarted serverId={serverId} panels={panels} forms={forms} />}
    </div>
  );
}

// Число с промяната спрямо предходния период за конзолния ред: „4 (+12%)“. Числата и
// процентът са еднакви на всички езици, затова не са в речника.
function withDelta(kpi) {
  if (kpi?.value == null) return "—";
  if (kpi.deltaPct == null) return String(kpi.value);
  return `${kpi.value} (${kpi.deltaPct > 0 ? "+" : ""}${kpi.deltaPct}%)`;
}

// Речникът на /api/status → ключовете на думите (operational|degraded|down, „ok“ е стар).
const STATUS_WORD = { operational: "operational", ok: "operational", degraded: "degraded", down: "down" };

/* ─── HUD: кръгът и показанията около него ──────────────────────────── */
function Hud({ live, kpis: k, satisfaction, days, loading }) {
  const { t } = useT();
  const v = (x) => (loading || x == null ? "—" : x);
  const rating = satisfaction?.avg != null ? Number(satisfaction.avg).toFixed(1) : "—";
  return (
    <>
      <span className="cp-ring cp-ring-b" aria-hidden="true" />
      <span className="cp-ring cp-ring-a" aria-hidden="true" />
      <span className="cp-ring cp-ring-c" aria-hidden="true" />
      <p className="cp-readout">
        <span className="cp-big">{v(live?.openTickets)}</span>
        <span className="cp-lab">{t("overview.hud.free")}</span>
        <span className="cp-sub">{t("overview.hud.sub", { claimed: v(live?.claimedTickets), pending: v(live?.pendingApplications) })}</span>
      </p>
      <Pin pos="tl" label={t("overview.hud.firstReply")}
        value={loading || k?.avgFirstResponseMin == null ? "—" : t("overview.hud.minutes", { n: k.avgFirstResponseMin })}
        hint={loading || !k ? undefined : k.avgFirstResponseMin == null ? t("overview.kpi.noReplies") : t("overview.kpi.lowerBetter")} />
      <Pin pos="tr" gold label={t("overview.hud.rating")} value={loading ? "—" : rating}
        scale={!loading && satisfaction?.avg != null ? "/ 5" : undefined}
        hint={loading || !satisfaction ? undefined : satisfaction.count ? t("overview.ratings", { n: satisfaction.count }) : t("overview.noRatings")} />
      <Pin pos="bl" label={t("overview.hud.new")} value={v(k?.ticketsOpened?.value)} delta={k?.ticketsOpened?.deltaPct}
        hint={t("overview.kpi.lastDays", { days })} />
      <Pin pos="br" label={t("overview.hud.closed")} value={v(k?.ticketsClosed?.value)} delta={k?.ticketsClosed?.deltaPct}
        hint={t("overview.kpi.lastDays", { days })} />
    </>
  );
}

// Показание в ъгъла на HUD-а. Делтата е спрямо предходния равен период — със знак и
// стрелка, никога само цвят.
function Pin({ pos, label, value, scale, hint, delta, gold = false }) {
  const flat = delta === 0;
  return (
    <div className={`cp-pin cp-pin-${pos}${gold ? " cp-pin-gold" : ""}`}>
      <span className="cp-pin-lab">{label}</span>
      <span className="cp-pin-val">
        {value}
        {scale && <span className="cp-pin-scale">{scale}</span>}
        {delta != null && (
          <span className={`cp-delta ${flat ? "text-cs-dim" : delta > 0 ? "text-success" : "text-warning"}`}>
            {flat ? <Minus className="w-3 h-3" aria-hidden="true" />
              : delta > 0 ? <TrendingUp className="w-3 h-3" aria-hidden="true" />
              : <TrendingDown className="w-3 h-3" aria-hidden="true" />}
            {delta > 0 ? "+" : ""}{delta}%
          </span>
        )}
      </span>
      {hint && <span className="cp-pin-hint">{hint}</span>}
    </div>
  );
}

/* ─── Левият екран: пултът ─────────────────────────────────────────── */
function ControlScreen({ serverId, status }) {
  const { t } = useT();
  const actions = [
    { to: `/dashboard/${serverId}/panels`, icon: Plus, label: t("overview.qa.createPanel") },
    { to: `/dashboard/${serverId}/forms`, icon: FileText, label: t("overview.qa.buildForm") },
    { to: `/dashboard/${serverId}/polls?tab=giveaways`, icon: Send, label: t("overview.qa.startGiveaway") },
    { to: `/dashboard/${serverId}/analytics`, icon: LineChart, label: t("overview.qa.openAnalytics") },
  ];
  // „API“ е общоприето име и не се превежда; останалите са обикновени думи.
  const services = [
    ["API", status?.services?.api?.status],
    [t("overview.svc.database"), status?.services?.database?.status],
    [t("overview.svc.bot"), status?.services?.bot?.status],
    [t("overview.svc.cache"), status?.services?.cache?.status],
  ];
  return (
    <section aria-labelledby="qa-h">
      <h2 id="qa-h" className="cp-scr-title">{t("overview.quickActions")}</h2>
      <ul className="cp-nav">
        {actions.map((a) => (
          <li key={a.to}>
            <Link to={a.to} className="cp-nav-link">
              <a.icon className="w-4 h-4 flex-none text-cs-cyan" aria-hidden="true" />
              <span className="flex-1 min-w-0">{a.label}</span>
              <ChevronRight className="w-3.5 h-3.5 flex-none opacity-60" aria-hidden="true" />
            </Link>
          </li>
        ))}
      </ul>
      <h3 id="sys-h" className="cp-scr-sub">{t("overview.systemStatus")}</h3>
      <ul className="cp-sys" aria-labelledby="sys-h">
        {services.map(([name, s]) => (
          <li key={name}>
            <span>{name}</span>
            <StatusPill status={s} />
          </li>
        ))}
      </ul>
    </section>
  );
}

/* ─── Десният екран: опашката ──────────────────────────────────────── */
function QueueScreen({ tickets, serverId }) {
  const { t } = useT();
  return (
    <section aria-labelledby="recent-h">
      <h2 id="recent-h" className="cp-scr-title">{t("overview.recentTickets")}</h2>
      <RecentTickets tickets={tickets} serverId={serverId} />
      <Link to={`/dashboard/${serverId}/tickets`} className="cs-btn-primary w-full mt-3 no-underline">
        {t("common.viewAll")}
      </Link>
    </section>
  );
}

// Статусът НИКОГА не е само цвят — иконка + дума придружават всяка точка.
function StatusPill({ status }) {
  const { t } = useT();
  const map = {
    operational: { cls: "text-success", dot: "bg-success", label: t("overview.status.operational"), Icon: CheckCircle2 },
    ok: { cls: "text-success", dot: "bg-success", label: t("overview.status.operational"), Icon: CheckCircle2 },
    degraded: { cls: "text-warning", dot: "bg-warning", label: t("overview.status.degraded"), Icon: AlertCircle },
    down: { cls: "text-danger", dot: "bg-danger", label: t("overview.status.down"), Icon: AlertCircle },
  };
  const s = map[status] || { cls: "text-cs-dim", dot: "bg-cs-dim", label: t("overview.status.unknown"), Icon: Circle };
  return (
    <span className={`inline-flex items-center gap-1.5 text-xs font-medium ${s.cls}`}>
      <span className={`w-1.5 h-1.5 rounded-full ${s.dot}`} aria-hidden="true" />
      <s.Icon className="w-3 h-3" aria-hidden="true" />
      {s.label}
    </span>
  );
}

/* ─── Опашката: последните тикети (концепцията на кокпита) ─────────── */
// Ръбът на реда е по приоритет (спешен — червен, висок — злато), но приоритетът и
// статусът винаги са и ДУМА — цветът никога не е единственият носител.
const PRIORITY_ROW = { URGENT: "cp-q-urgent", HIGH: "cp-q-high", LOW: "cp-q-low" };
const STATUS_DOT = {
  OPEN: "bg-success",
  CLAIMED: "bg-cs-cyan",
  CLOSED: "bg-cs-dim",
  ARCHIVED: "bg-cs-dim",
};

function RecentTickets({ tickets, serverId }) {
  const { t } = useT();
  if (!tickets?.length) {
    return <p className="text-sm text-cs-muted py-6 text-center">{t("overview.recentTickets.empty")}</p>;
  }
  return (
    <ul className="cp-queue">
      {tickets.slice(0, 5).map((tk) => (
        <li key={tk.id}>
          {/* no-underline: цял ред-връзка с цветен ръб и hover, не цветна дума в проза. */}
          <Link to={`/dashboard/${serverId}/tickets`} className={`cp-q no-underline ${PRIORITY_ROW[tk.priority] || ""}`}>
            <b className="cp-q-no">#{tk.number != null ? String(tk.number).padStart(4, "0") : tk.id.slice(-4)}</b>
            <span className="cp-q-name">{tk.panel?.name || t("overview.directTicket")}</span>
            <small className="cp-q-meta">
              <span className={`w-1.5 h-1.5 rounded-full flex-none ${STATUS_DOT[tk.status] || STATUS_DOT.CLOSED}`} aria-hidden="true" />
              {t(`status.${String(tk.status).toLowerCase()}`)}
              {tk.priority !== "NORMAL" && <> · {t(`priority.${String(tk.priority).toLowerCase()}`)}</>}
            </small>
          </Link>
        </li>
      ))}
    </ul>
  );
}

/* ─── Първи стъпки (както преди — свито, щом всичко е готово) ────────── */
function GettingStarted({ serverId, panels, forms }) {
  const { t } = useT();
  const steps = [
    { id: "invite", label: t("overview.steps.invite"), done: true, to: null },
    { id: "panel", label: t("overview.steps.panel"), done: (panels?.length ?? 0) > 0, to: `/dashboard/${serverId}/panels`, cta: t("common.createPanel") },
    { id: "spawn", label: t("overview.steps.spawn"), done: (panels || []).some((p) => p.channelId), to: `/dashboard/${serverId}/panels`, cta: t("overview.steps.spawnCta") },
    { id: "form", label: t("overview.steps.form"), done: (forms?.length ?? 0) > 0, to: `/dashboard/${serverId}/forms`, cta: t("forms.create") },
  ];
  const allDone = steps.every((s) => s.done);
  const remaining = steps.filter((s) => !s.done).length;

  if (allDone) {
    return (
      <details className="cs-card mb-8 group">
        <summary className="cursor-pointer select-none list-none flex items-center gap-2 text-sm text-success font-semibold">
          <CheckCircle2 className="w-4 h-4 flex-shrink-0" aria-hidden="true" />
          {t("overview.steps.complete")}
          <ArrowRight className="w-3.5 h-3.5 ml-auto transition-transform group-open:rotate-90" aria-hidden="true" />
        </summary>
        <ol className="mt-4 space-y-2">{steps.map((s) => <ChecklistRow key={s.id} step={s} />)}</ol>
      </details>
    );
  }
  return (
    <div className="cs-card mb-8">
      <div className="flex items-center justify-between mb-4">
        <h2 className="!text-base !font-semibold text-cs-text">{t("overview.steps.title")}</h2>
        <span className="text-[13px] text-cs-muted tabular-nums">{t("overview.steps.progress", { done: steps.length - remaining, total: steps.length })}</span>
      </div>
      <ol className="space-y-2">{steps.map((s) => <ChecklistRow key={s.id} step={s} />)}</ol>
    </div>
  );
}

function ChecklistRow({ step }) {
  const content = (
    <>
      {step.done
        ? <CheckCircle2 className="w-4 h-4 text-success flex-shrink-0" aria-hidden="true" />
        : <Circle className="w-4 h-4 text-cs-dim flex-shrink-0" aria-hidden="true" />}
      <span className={`text-sm flex-1 ${step.done ? "text-cs-muted line-through" : "text-cs-text"}`}>{step.label}</span>
      {!step.done && step.to && (
        <span className="text-[13px] font-medium text-cs-cyan flex items-center gap-1 flex-shrink-0">
          {step.cta} <ArrowRight className="w-3 h-3" aria-hidden="true" />
        </span>
      )}
    </>
  );
  if (!step.done && step.to) {
    return <li><Link to={step.to} className="flex items-center gap-2.5 py-1.5 hover:opacity-80 transition-opacity no-underline">{content}</Link></li>;
  }
  return <li className="flex items-center gap-2.5 py-1.5">{content}</li>;
}

function OverviewSkeleton() {
  return (
    <div className="p-4 sm:p-6 lg:p-8" aria-hidden="true">
      <div className="space-y-2 mb-6">
        <div className="h-8 w-48 bg-cs-panel rounded-sm animate-pulse" />
        <div className="h-3 w-64 bg-cs-panel rounded-sm animate-pulse" />
      </div>
      <div className="mx-auto w-full max-w-[400px] aspect-square rounded-full border border-cs-cyan/25 animate-pulse" />
    </div>
  );
}
