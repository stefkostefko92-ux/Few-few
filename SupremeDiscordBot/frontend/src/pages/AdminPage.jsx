// frontend/src/pages/AdminPage.jsx
import { useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  BarChart2, Users, Server, DollarSign, FileText,
  Shield, Ban, Search, Trash2, RotateCcw, Edit, MessageSquare,
  Star, AlertTriangle, CheckCircle, Sparkles, TrendingUp, ExternalLink, Download, LogOut, Gamepad2, LifeBuoy,
} from "../components/icons";
import api, {
  getAnalytics, getRevenue, getAdminUsers, getAdminUser,
  getPayments, getAuditLogs, getAdminServers, getAdminServer,
  deleteAdminServer, resetAdminServer, broadcastToServer, setServerPlan,
  deleteAdminUser, deleteAdminPayment, purgeAuditLogs, updateAdminServer, updateUserRole, setUserBlacklisted,
  adminExportUsersCsv, adminRevokeSessions, adminSetUserNote,
} from "../api";
import Modal from "../components/Modal";
import ConfirmDialog from "../components/ConfirmDialog";
import { useToast } from "../contexts/ToastContext";
import { SystemTab, SecurityTab, BillingTab, FleetTab, ComplianceTab, SeasonTab, LoadError, fitLen } from "./AdminOpsTabs";
import { ConfirmModal, Pager } from "./adminShared";
import { dateTime } from "../utils/timeAgo";
import { GameAdminTab, SupportTab } from "./AdminManageTabs";
import { Activity, ShieldCheck, CreditCard, Bot, FileCheck } from "../components/icons";

// Админ конзолата е EN-only (изключена от i18n) — суров сървърен текст + резерва.
const adminErr = (err) => err?.response?.data?.error || "Action failed. Please try again.";

const TABS = [
  { id: "analytics", label: "Analytics", icon: BarChart2 },
  { id: "revenue",   label: "Revenue",   icon: TrendingUp },
  { id: "users",     label: "Users",     icon: Users },
  { id: "servers",   label: "Servers",   icon: Server },
  { id: "payments",  label: "Payments",  icon: DollarSign },
  { id: "audit",     label: "Audit Log", icon: FileText },
  // v3.4 — операционни табове (routes/adminOps.js)
  { id: "system",    label: "System",    icon: Activity },
  { id: "security",  label: "Security",  icon: ShieldCheck },
  { id: "billing",   label: "Billing",   icon: CreditCard },
  { id: "fleet",     label: "Fleet",     icon: Bot },
  { id: "compliance", label: "Compliance", icon: FileCheck },
  { id: "season",    label: "Season",    icon: Sparkles },
  { id: "game",      label: "Game",      icon: Gamepad2 },
  { id: "support",   label: "Support",   icon: LifeBuoy },
];

const ROLE_COLORS = {
  MAIN_OWNER:    "cs-badge-premium",
  SUPER_USER:    "cs-badge-manual",
  SUPPORT_STAFF: "cs-badge-cyan",
  USER:          "cs-badge-muted",
};

export default function AdminPage() {
  // ?tab=security — дълбоки връзки (известията на собственика водят право в таба).
  const [params, setParams] = useSearchParams();
  const initial = TABS.some((t) => t.id === params.get("tab")) ? params.get("tab") : "analytics";
  const [tab, setTabState] = useState(initial);
  const setTab = (id) => { setTabState(id); const next = new URLSearchParams(params); next.set("tab", id); setParams(next, { replace: true }); };

  return (
    <div className="p-4 sm:p-6 lg:p-8 max-w-[1600px]">
      {/* Header */}
      <div className="mb-8">
        <div className="cs-eyebrow">Super admin</div>
        <h1 className="font-display font-black text-4xl tracking-tight-4 text-cs-text mb-2">
          Platform control
        </h1>
        <p className="text-cs-muted text-sm">
          Global management — analytics, users, servers, payments, audit logs, system health, security, billing, fleet, data-subject requests, the game on every server and support across all servers. Every write requires a fresh second factor.
        </p>
      </div>

      {/* Tabs — на телефон падащо меню: 14 таба в хоризонтална лента показваха
          три, без знак, че има още (визуален одит 26.09.2026). */}
      <label className="sm:hidden block mb-6">
        <span className="sr-only">Section</span>
        <select className="cs-select" value={tab} onChange={(e) => setTab(e.target.value)}>
          {TABS.map(({ id, label }) => <option key={id} value={id}>{label}</option>)}
        </select>
      </label>
      <div className="hidden sm:flex gap-0 mb-8 border-b border-cs-border overflow-x-auto">
        {TABS.map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            onClick={() => setTab(id)}
            className={`flex items-center gap-2 px-5 py-3 text-sm whitespace-nowrap flex-shrink-0
 transition-colors border-b-2 -mb-px
 ${tab === id
 ? "border-cs-cyan text-cs-cyan"
 : "border-transparent text-cs-muted hover:text-cs-text"
 }`}
          >
            <Icon className="w-4 h-4" />
            {label}
          </button>
        ))}
      </div>

      {tab === "analytics" && <AnalyticsTab />}
      {tab === "revenue"   && <RevenueTab />}
      {tab === "users"     && <UsersTab />}
      {tab === "servers"   && <ServersTab />}
      {tab === "payments"  && <PaymentsTab />}
      {tab === "audit"     && <AuditTab />}
      {tab === "system"    && <SystemTab />}
      {tab === "security"  && <SecurityTab />}
      {tab === "billing"   && <BillingTab />}
      {tab === "fleet"     && <FleetTab />}
      {tab === "compliance" && <ComplianceTab />}
      {tab === "season"    && <SeasonTab />}
      {tab === "game"      && <GameAdminTab />}
      {tab === "support"   && <SupportTab />}
    </div>
  );
}

// ═══════════════════════════════════════════════════════════════════════════════
// ANALYTICS
// ═══════════════════════════════════════════════════════════════════════════════

function AnalyticsTab() {
  const { data, isLoading, isError, error, refetch } = useQuery({ queryKey: ["analytics"], queryFn: getAnalytics });
  // Без това провалена заявка рисуваше нули като истински числа (одит 26.09.2026).
  if (isError) return <LoadError error={error} onRetry={refetch} />;

  if (isLoading) {
    return (
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4" role="status">
        <span className="sr-only">Loading analytics…</span>
        {Array.from({ length: 8 }).map((_, i) => <div key={i} className="cs-card h-28 animate-pulse" />)}
      </div>
    );
  }

  return (
    <div className="space-y-8">
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <Stat label="Total servers"   value={data?.totalServers ?? 0} />
        <Stat label="Premium servers" value={data?.premiumServers ?? 0} accent />
        <Stat label="Total users"     value={data?.totalUsers ?? 0} />
        <Stat label="Open tickets"    value={data?.openTickets ?? 0} />
        <Stat label="Total tickets"   value={data?.totalTickets ?? 0} />
        <Stat label="Total forms"     value={data?.totalForms ?? 0} />
        <Stat label="Applications"    value={data?.totalApplications ?? 0} />
        <Stat label="Panels"          value={data?.totalPanels ?? 0} />
        <Stat label="Premium %"       value={`${data?.premiumPercentage ?? 0}%`} />
        <Stat label="Base servers"    value={data?.baseServers ?? 0} />
      </div>

      <p className="text-xs text-cs-dim">
        Revenue (MRR, ARPU, churn, trial funnel) lives in the Revenue tab: one number, one definition.
      </p>

      {data?.recentTickets?.length > 0 && (
        <div className="cs-card">
          <h2 className="cs-heading font-display font-bold text-cs-text text-xl">Tickets over the last 30 days</h2>
          <SparklineChart data={data.recentTickets} />
        </div>
      )}
    </div>
  );
}

function Stat({ label, value, accent }) {
  return (
    <div className="cs-stat">
      <div className="cs-stat-label">{label}</div>
      <div className={`cs-stat-value ${accent ? "text-cs-cyan" : ""}`} style={fitLen(value)}>{value}</div>
    </div>
  );
}

function SparklineChart({ data }) {
  if (!data?.length) return null;
  const max = Math.max(...data.map((d) => d.count));
  return (
    <div className="flex items-end gap-1 h-32 pt-4">
      {data.map((d, i) => {
        const h = max > 0 ? (d.count / max) * 100 : 0;
        return (
          <div
            key={i}
            className="flex-1 bg-cs-cyan hover:bg-white transition-colors relative group cursor-default"
            style={{ height: `${Math.max(h, 2)}%` }}
            role="img"
            aria-label={`${new Date(d.date).toLocaleDateString()}: ${d.count} tickets`}
            title={`${new Date(d.date).toLocaleDateString()}: ${d.count} tickets`}
          >
            <div className="absolute -top-8 left-1/2 -translate-x-1/2 bg-cs-panel border border-cs-border text-[11px] tabular-nums px-2 py-0.5 opacity-0 group-hover:opacity-100 transition-opacity whitespace-nowrap pointer-events-none">
              {d.count}
            </div>
          </div>
        );
      })}
    </div>
  );
}

// ═══════════════════════════════════════════════════════════════════════════════
// REVENUE — единственото място с приходни числа (GET /api/admin/revenue).
// Всички суми са в EUR. Каталожните цени са с ВКЛЮЧЕН ДДС (tax_behavior=
// inclusive), затова показваме бруто и нето-приблизител (÷1.20, BG ставка).
// ═══════════════════════════════════════════════════════════════════════════════

const eur = (n) => `€${Number(n ?? 0).toFixed(2)}`;
const pct = (n) => `${Number(n ?? 0).toFixed(2)}%`;

function RevenueTab() {
  const { data, isLoading, isError, error } = useQuery({ queryKey: ["revenue"], queryFn: getRevenue });

  if (isLoading) {
    return (
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4" role="status">
        <span className="sr-only">Loading revenue…</span>
        {Array.from({ length: 8 }).map((_, i) => <div key={i} className="cs-card h-28 animate-pulse" />)}
      </div>
    );
  }

  if (isError) {
    return (
      <div className="border border-danger/40 bg-danger/5 px-4 py-3 text-sm text-danger" role="alert">
        Could not load revenue: {error?.response?.data?.error || error?.message}
      </div>
    );
  }

  const d = data || {};
  const tiers = d.byTier || [];
  const ex = d.excluded || {};
  const diag = d.diagnostics || {};
  const dataGaps = (diag.unknownInterval || 0) + (diag.unknownPlan || 0) + (ex.other?.count || 0);

  return (
    <div className="space-y-8">
      {/* Headline */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <RevStat label="Total MRR (Stripe + Discord list)" value={eur(d.totalMrrGross)}
                 sub={`${d.totalSubscriptions ?? 0} paid subscriptions · Discord at list price`} accent />
        <RevStat label="Discord MRR (list, VAT incl.)" value={eur(d.discord?.listMrrGross)}
                 sub={`${d.discord?.count ?? 0} servers · net ≈ ${eur(d.discord?.netEstimate)} after VAT + Discord ${Math.round((1 - (d.discord?.developerShare ?? 0.85)) * 100)}%`} />
        <RevStat label="Stripe MRR (gross, VAT incl.)" value={eur(d.mrrGross)} sub={`legacy · net ≈ ${eur(d.mrrNet)}`} />
        <RevStat label="Stripe ARR (gross)"     value={eur(d.arrGross)} sub={`legacy · net ≈ ${eur(d.arrNet)}`} />
        <RevStat label="Active subscriptions"   value={d.paidSubscriptions ?? 0}
                 sub={`${d.paidServers ?? 0} server`} />
        <RevStat label="ARPU (gross)"           value={eur(d.arpuGross)} sub={`net ≈ ${eur(d.arpuNet)} · per paid subscription`} />
        <RevStat label={`Churn ${d.churn?.windowDays ?? 30}d`} value={pct(d.churn?.rate)}
                 sub={`${d.churn?.canceled ?? 0} canceled / ${(d.churn?.activeNow ?? 0) + (d.churn?.canceled ?? 0)} base`} />
        <RevStat label="Cash collected (month)" value={eur(d.cashCollectedThisMonth)}
                 sub="paid invoices this calendar month — not MRR" />
      </div>

      {/* Not in MRR */}
      <div className="cs-card">
        <h2 className="cs-heading font-display font-bold text-cs-text text-xl">Not counted in MRR</h2>
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
          <RevStat label="Trialing (Stripe)" value={ex.trialing?.count ?? 0} sub={`${eur(ex.trialing?.potentialMrr)} potential`} />
          <RevStat label="Gifted (manual)"   value={ex.gifted?.count ?? 0}   sub={`${eur(ex.gifted?.listValue)} list value given away`} />
          <RevStat label="Past due"          value={ex.pastDue?.count ?? 0}  sub={`${eur(ex.pastDue?.atRiskMrr)} at risk`} />
          <RevStat label="Discord billed"    value={ex.discord?.count ?? 0}  sub={`${eur(ex.discord?.listValue)} list — counted in the Discord/Total tiles above, not in Stripe MRR`} />
        </div>
      </div>

      {/* Per-tier table */}
      <div className="cs-card p-0 overflow-x-auto">
        <table className="cs-table">
          <thead>
            <tr>
              <th>Tier</th>
              <th className="text-right">Subs</th>
              <th className="text-right">Monthly</th>
              <th className="text-right">Yearly</th>
              <th className="text-right">MRR (gross)</th>
              <th className="text-right">MRR (net ≈)</th>
              <th className="text-right">Share</th>
            </tr>
          </thead>
          <tbody>
            {tiers.length === 0 ? (
              <tr><td colSpan={7} className="text-cs-dim text-sm">No active paid subscriptions yet.</td></tr>
            ) : tiers.map((t) => (
              <tr key={t.plan}>
                <td>
                  <span className="text-cs-text font-medium">{t.label}</span>
                  <span className="font-mono text-[11px] text-cs-dim ml-2">{t.plan}</span>
                </td>
                <td className="text-right text-xs tabular-nums text-cs-muted">{t.count}</td>
                <td className="text-right text-xs tabular-nums text-cs-muted">{t.monthlyCount} · {eur(t.monthlyMrr)}</td>
                <td className="text-right text-xs tabular-nums text-cs-muted">{t.yearlyCount} · {eur(t.yearlyMrr)}</td>
                <td className="text-right font-display font-bold text-cs-cyan">{eur(t.mrr)}</td>
                <td className="text-right text-xs tabular-nums text-cs-muted">{eur(t.mrr / (1 + (d.vatRate ?? 0.2)))}</td>
                <td className="text-right text-xs tabular-nums text-cs-dim">
                  {d.mrrGross > 0 ? pct((t.mrr / d.mrrGross) * 100) : "—"}
                </td>
              </tr>
            ))}
          </tbody>
          {tiers.length > 0 && (
            <tfoot>
              <tr>
                <td className="text-cs-text font-semibold">Total</td>
                <td className="text-right text-xs tabular-nums text-cs-muted">{d.paidSubscriptions}</td>
                <td className="text-right text-xs tabular-nums text-cs-muted">{d.interval?.monthlyCount} · {eur(d.interval?.monthlyMrr)}</td>
                <td className="text-right text-xs tabular-nums text-cs-muted">{d.interval?.yearlyCount} · {eur(d.interval?.yearlyMrr)}</td>
                <td className="text-right font-display font-bold text-cs-cyan">{eur(d.mrrGross)}</td>
                <td className="text-right text-xs tabular-nums text-cs-muted">{eur(d.mrrNet)}</td>
                <td className="text-right text-xs tabular-nums text-cs-dim">100%</td>
              </tr>
            </tfoot>
          )}
        </table>
      </div>

      {/* Data gaps — мълчаливо изкривяване на числата е по-лошо от липсващо число */}
      {dataGaps > 0 && (
        <div className="border border-warning/40 bg-warning/5 px-4 py-3 text-xs text-warning space-y-1" role="status">
          <div className="">⚠ Data gaps affecting the numbers</div>
          {diag.unknownInterval > 0 && <div>{diag.unknownInterval} active subscription(s) without a billing interval — counted as monthly.</div>}
          {diag.unknownPlan > 0 && <div>{diag.unknownPlan} subscription(s) on an unpriced plan — excluded entirely.</div>}
          {ex.transition?.count > 0 && <div>{ex.transition.count} server(s) on a free White-label grant (ended Agency plan) — list value {eur(ex.transition.listValue)}/mo, not in MRR.</div>}
          {ex.other?.count > 0 && <div>{ex.other.count} row(s) in another Stripe status (unpaid / disputed / refunded / unknown) — excluded.</div>}
          {diag.grandfathered > 0 && <div>{diag.grandfathered} grandfathered row(s) without a plan, priced as White-label.</div>}
        </div>
      )}

      {/* Methodology */}
      <div className="cs-card text-xs text-cs-muted leading-relaxed space-y-2">
        <h2 className="cs-heading font-display font-bold text-cs-text text-xl">Methodology</h2>
        <p>
          MRR is derived from <strong className="text-cs-text">subscription state</strong> (per server), not from
          the payment log: monthly plans at full list price, annual plans at price ÷ 12. Only
          <code className="font-mono text-cs-cyan"> stripeStatus = active</code> counts.
        </p>
        <p>
          Trialing, manually gifted, past-due and Discord-billed subscriptions are reported separately and are
          <strong className="text-cs-text"> not</strong> in MRR. Servers on a free White-label grant
          (the ended Agency plan) are counted separately as <code className="font-mono">transition</code>, never as revenue.
        </p>
        <p>
          Prices are list prices in <strong className="text-cs-text">EUR with VAT included</strong>; net is an
          approximation (÷ 1.20, BG rate). Under EU OSS the rate follows the customer's country — the exact net/VAT
          split is in the Stripe Tax report. Coupons and prorations are not reflected.
        </p>
        <p>
          Churn is approximate: cancellations are dated by <code className="font-mono">updatedAt</code>, not by an exact
          cancellation timestamp; deleted servers are not counted. Trial conversion is historical
          (ever-trialed vs. premium now), not cohort-based.
        </p>
        <p className="text-cs-dim">
          Generated {d.generatedAt ? dateTime(d.generatedAt) : "—"} · authoritative figures live in the
          Stripe Dashboard.
        </p>
      </div>
    </div>
  );
}

function RevStat({ label, value, sub, accent }) {
  return (
    <div className="cs-stat">
      <div className="cs-stat-label">{label}</div>
      <div className={`cs-stat-value ${accent ? "text-cs-cyan" : ""}`} style={fitLen(value)}>{value}</div>
      {sub && <div className="text-xs text-cs-dim tabular-nums mt-1">{sub}</div>}
    </div>
  );
}

// ═══════════════════════════════════════════════════════════════════════════════
// USERS (with CRUD)
// ═══════════════════════════════════════════════════════════════════════════════

function UsersTab() {
  const qc = useQueryClient();
  const [query, setQuery] = useState("");
  const [roleFilter, setRoleFilter] = useState("");
  const [onlyBlacklisted, setOnlyBlacklisted] = useState(false);
  const [page, setPage] = useState(1);
  const [selectedUserId, setSelectedUserId] = useState(null);
  const [confirmDelete, setConfirmDelete] = useState(null);
  const toast = useToast();

  const { data, isLoading, isLoadingError, error, refetch } = useQuery({
    queryKey: ["adminUsers", query, roleFilter, onlyBlacklisted, page],
    queryFn: () => getAdminUsers({ query, role: roleFilter || undefined, blacklisted: onlyBlacklisted ? "true" : undefined, page, limit: 50 }),
    placeholderData: (prev) => prev,
  });

  // CSV без имейли; MAIN_OWNER + свеж втори фактор (при 403 се отваря
  // предизвикателството и човекът натиска пак).
  const exportCsv = useMutation({
    mutationFn: () => adminExportUsersCsv({ role: roleFilter || undefined, blacklisted: onlyBlacklisted ? "true" : undefined }),
    onSuccess: (csv) => {
      const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
      const a = document.createElement("a");
      a.href = url; a.download = `supreme-users-${new Date().toISOString().slice(0, 10)}.csv`;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    },
    onError: (err) => toast.error(adminErr(err)),
  });

  const deleteUser = useMutation({
    mutationFn: deleteAdminUser,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["adminUsers"] });
      setConfirmDelete(null);
    },
  });

  return (
    <>
      <div className="flex flex-wrap items-center gap-3 mb-6">
        <div className="relative flex-1 min-w-[12rem] max-w-md">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-cs-dim" aria-hidden="true" />
          <input
            className="cs-input pl-10"
            placeholder="Search by username or Discord ID..."
            aria-label="Search users by username or Discord ID"
            value={query}
            onChange={(e) => { setQuery(e.target.value); setPage(1); }}
          />
        </div>
        <select className="cs-select max-w-[200px]" aria-label="Filter users by role" value={roleFilter} onChange={(e) => { setRoleFilter(e.target.value); setPage(1); }}>
          <option value="">All roles</option>
          <option value="MAIN_OWNER">Main Owner</option>
          <option value="SUPER_USER">Super user</option>
          <option value="SUPPORT_STAFF">Support staff</option>
          <option value="USER">User</option>
        </select>
        <label className="flex items-center gap-2 text-sm text-cs-muted">
          <input type="checkbox" checked={onlyBlacklisted} onChange={(e) => { setOnlyBlacklisted(e.target.checked); setPage(1); }} /> Blacklisted only
        </label>
        <button type="button" className="cs-btn-secondary cs-btn-sm ml-auto" onClick={() => exportCsv.mutate()} disabled={exportCsv.isPending}>
          <Download className="w-3.5 h-3.5" aria-hidden="true" /> {exportCsv.isPending ? "Exporting…" : "Export CSV"}
        </button>
      </div>

      <div className="cs-card p-0 overflow-x-auto">
        <table className="cs-table">
          <thead>
            <tr>
              <th>User</th>
              <th>Role</th>
              <th>Status</th>
              <th>Servers</th>
              <th>Tickets</th>
              <th>Joined</th>
              <th className="text-right">Actions</th>
            </tr>
          </thead>
          <tbody>
            {isLoading ? (
              Array.from({ length: 8 }).map((_, i) => (
                <tr key={i}><td colSpan={7}><div className="h-8 bg-cs-panel/50 animate-pulse" /></td></tr>
              ))
            ) : isLoadingError ? (
              <tr><td colSpan={7}><LoadError error={error} onRetry={refetch} /></td></tr>
            ) : (data?.users || []).map((u) => (
              <tr key={u.id}>
                <td>
                  <div className="flex items-center gap-3">
                    <img
                      src={u.avatar
                        ? `https://cdn.discordapp.com/avatars/${u.id}/${u.avatar}.png?size=32`
                        : `https://cdn.discordapp.com/embed/avatars/0.png`}
                      className="w-8 h-8 border border-cs-border" alt=""
                    />
                    <div>
                      <div className="text-cs-text font-medium">{u.username}</div>
                      <div className="font-mono text-[11px] text-cs-dim">{u.id}</div>
                    </div>
                  </div>
                </td>
                <td><span className={ROLE_COLORS[u.globalRole] || "cs-badge-muted"}>{u.globalRole}</span></td>
                <td>
                  {u.isBlacklisted && (!u.blacklistedUntil || new Date(u.blacklistedUntil) > new Date())
                    ? <span className="cs-badge-danger" title={u.blacklistReason || undefined}>Blacklisted{u.blacklistedUntil ? ` · until ${new Date(u.blacklistedUntil).toLocaleDateString()}` : ""}</span>
                    : u.isBlacklisted
                      ? <span className="cs-badge-muted" title="The blacklist period has ended — the user can sign in again.">Expired ban</span>
                      : <span className="cs-badge-success">Active</span>}
                </td>
                <td className="text-cs-muted text-xs tabular-nums">{u._count?.serverMembers ?? 0}</td>
                <td className="text-cs-muted text-xs tabular-nums">{u._count?.tickets ?? 0}</td>
                <td className="text-cs-dim text-xs">{new Date(u.createdAt).toLocaleDateString()}</td>
                <td className="text-right">
                  <div className="flex gap-1 justify-end">
                    <button onClick={() => setSelectedUserId(u.id)} className="cs-btn-ghost cs-btn-sm" title="Edit user" aria-label={`Edit user ${u.username}`}>
                      <Edit className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                    {u.globalRole !== "MAIN_OWNER" && (
                      <button
                        onClick={() => setConfirmDelete(u)}
                        className="cs-btn-ghost cs-btn-sm text-danger"
                        title="Delete user"
                        aria-label={`Delete user ${u.username}`}
                      >
                        <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                    )}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <Pager page={page} limit={data?.limit || 50} total={data?.total || 0} onPage={setPage} />

      {selectedUserId && <UserDetailModal userId={selectedUserId} onClose={() => setSelectedUserId(null)} />}

      {confirmDelete && (
        <ConfirmModal
          title="Delete user account"
          message={`Permanently delete "${confirmDelete.username}"? This cannot be undone. If the user has tickets or applications, deletion will be refused — use Blacklist instead.`}
          confirmLabel="Delete permanently"
          onConfirm={() => deleteUser.mutate(confirmDelete.id)}
          onCancel={() => setConfirmDelete(null)}
          loading={deleteUser.isPending}
          error={deleteUser.error?.response?.data?.error}
          danger
        />
      )}
    </>
  );
}

function UserDetailModal({ userId, onClose }) {
  const qc = useQueryClient();
  const toast = useToast();
  const { data: user, isLoading, isLoadingError, error, refetch } = useQuery({
    queryKey: ["adminUser", userId],
    queryFn: () => getAdminUser(userId),
  });

  // Тих провал = смяната „изщраква" и нищо (клас „лъжеща грешка").
  const setRole = useMutation({
    mutationFn: ({ role }) => updateUserRole(userId, role),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["adminUsers"] });
      qc.invalidateQueries({ queryKey: ["adminUser", userId] });
    },
    onError: (err) => toast.error(adminErr(err)),
  });

  const refreshUser = () => {
    qc.invalidateQueries({ queryKey: ["adminUsers"] });
    qc.invalidateQueries({ queryKey: ["adminUser", userId] });
  };
  const [banReason, setBanReason] = useState("");
  const [banUntil, setBanUntil] = useState(""); // YYYY-MM-DD или празно = безсрочно
  const setBlacklist = useMutation({
    mutationFn: ({ blacklisted }) => setUserBlacklisted(userId, blacklisted, blacklisted
      ? { reason: banReason.trim() || null, until: banUntil ? new Date(`${banUntil}T23:59:59`).toISOString() : null }
      : {}),
    onSuccess: (r) => {
      refreshUser(); setBanReason(""); setBanUntil("");
      if (r?.isBlacklisted) toast.success(`Blacklisted${r.sessionsRevoked ? ` · ${r.sessionsRevoked} session(s) signed out` : ""}.`);
    },
    onError: (err) => toast.error(adminErr(err)),
  });
  const revokeSessions = useMutation({
    mutationFn: () => adminRevokeSessions(userId),
    onSuccess: (r) => toast.success(`Signed out: ${r.web} browser session(s), ${r.oauth} Discord login(s).`),
    onError: (err) => toast.error(adminErr(err)),
  });
  const [note, setNote] = useState(null); // null = не е редактирана още
  const saveNote = useMutation({
    mutationFn: (value) => adminSetUserNote(userId, value),
    onSuccess: () => { refreshUser(); setNote(null); toast.success("Note saved."); },
    onError: (err) => toast.error(adminErr(err)),
  });
  const banActive = !!user?.isBlacklisted && (!user.blacklistedUntil || new Date(user.blacklistedUntil) > new Date());

  return (
    <Modal open onClose={onClose} title="Edit user" maxWidth="max-w-2xl">
      {isLoading ? (
          <div className="h-40 animate-pulse bg-cs-panel" role="status">
            <span className="sr-only">Loading user…</span>
          </div>
        ) : isLoadingError ? <LoadError error={error} onRetry={refetch} /> : user ? (
          <div className="space-y-6">
            <div className="flex items-center gap-4 pb-4 border-b border-cs-border">
              <img src={user.avatar ? `https://cdn.discordapp.com/avatars/${user.id}/${user.avatar}.png?size=128` : `https://cdn.discordapp.com/embed/avatars/0.png`}
                   className="w-16 h-16 border border-cs-cyan/40" alt="" />
              <div>
                <div className="font-bold text-cs-text text-lg">{user.username}</div>
                <div className="font-mono text-xs text-cs-dim">{user.id}</div>
                <div className="font-mono text-[11px] text-cs-dim mt-1">
                  Joined: {dateTime(user.createdAt)}
                </div>
              </div>
            </div>

            {user.globalRole !== "MAIN_OWNER" && (
              <>
                <div>
                  <label className="cs-label">Global role</label>
                  <div className="flex gap-2 flex-wrap">
                    {["USER", "SUPPORT_STAFF", "SUPER_USER"].map((r) => (
                      <button
                        key={r}
                        onClick={() => setRole.mutate({ role: r })}
                        disabled={setRole.isPending || user.globalRole === r}
                        className={user.globalRole === r
                          ? "cs-btn-primary cs-btn-sm cursor-default"
                          : "cs-btn-secondary cs-btn-sm"}
                      >
                        {r.replace("_", " ")}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label className="cs-label">Blacklist</label>
                  {user.isBlacklisted ? (
                    <div className="space-y-2">
                      <p className="text-sm text-cs-muted">
                        {banActive ? <span className="text-danger">Blacklisted</span> : <span>Ban expired</span>}
                        {user.blacklistedAt && <> since {dateTime(user.blacklistedAt)}</>}
                        {user.blacklistedUntil ? <> · until {dateTime(user.blacklistedUntil)}</> : <> · no end date</>}
                        {user.blacklistReason && <><br />Reason: {user.blacklistReason}</>}
                      </p>
                      <button className="cs-btn-secondary cs-btn-sm" onClick={() => setBlacklist.mutate({ blacklisted: false })} disabled={setBlacklist.isPending}>
                        <CheckCircle className="w-4 h-4" /> Remove from blacklist
                      </button>
                    </div>
                  ) : (
                    <div className="grid sm:grid-cols-[1fr_auto_auto] gap-2 items-end">
                      <div>
                        <label className="sr-only" htmlFor="ban-reason">Reason</label>
                        <input id="ban-reason" className="cs-input" maxLength={500} placeholder="Reason (optional, audit-logged)" value={banReason} onChange={(e) => setBanReason(e.target.value)} />
                      </div>
                      <div>
                        <label className="block text-[10px] text-cs-dim" htmlFor="ban-until">Until (empty = no end)</label>
                        <input id="ban-until" className="cs-input" type="date" min={new Date(Date.now() + 86400000).toISOString().slice(0, 10)} value={banUntil} onChange={(e) => setBanUntil(e.target.value)} />
                      </div>
                      <button className="cs-btn-danger cs-btn-sm" onClick={() => setBlacklist.mutate({ blacklisted: true })} disabled={setBlacklist.isPending}>
                        <Ban className="w-4 h-4" /> Blacklist
                      </button>
                    </div>
                  )}
                  <p className="text-[11px] text-cs-dim mt-1">A blacklisted user cannot sign in or use the bot; their open sessions are signed out immediately.</p>
                </div>

                <div>
                  <label className="cs-label">Sessions</label>
                  <button className="cs-btn-secondary cs-btn-sm" onClick={() => revokeSessions.mutate()} disabled={revokeSessions.isPending}>
                    <LogOut className="w-4 h-4" aria-hidden="true" /> Sign out everywhere
                  </button>
                  <p className="text-[11px] text-cs-dim mt-1">Ends every browser session and removes the stored Discord login — they sign in again.</p>
                </div>
              </>
            )}

            <div>
              <label className="cs-label" htmlFor="admin-note">Internal note (staff only — included in the user's GDPR data export)</label>
              <textarea id="admin-note" className="cs-input min-h-[80px]" maxLength={2000}
                value={note ?? (user.adminNote || "")} onChange={(e) => setNote(e.target.value)} />
              {note !== null && note !== (user.adminNote || "") && (
                <div className="flex gap-2 mt-2">
                  <button className="cs-btn-primary cs-btn-sm" onClick={() => saveNote.mutate(note)} disabled={saveNote.isPending}>{saveNote.isPending ? "Saving…" : "Save note"}</button>
                  <button className="cs-btn-ghost cs-btn-sm" onClick={() => setNote(null)}>Discard</button>
                </div>
              )}
            </div>

            <div className="grid grid-cols-3 gap-4 pt-4 border-t border-cs-border">
              <div><div className="cs-label">Servers</div><div className="font-display text-2xl font-bold text-cs-cyan">{user.serverMembers?.length ?? 0}</div></div>
              <div><div className="cs-label">Tickets</div><div className="font-display text-2xl font-bold">{user.tickets?.length ?? 0}</div></div>
              <div><div className="cs-label">Payments</div><div className="font-display text-2xl font-bold">{user.payments?.length ?? 0}</div></div>
            </div>
          </div>
        ) : null}
    </Modal>
  );
}

// ═══════════════════════════════════════════════════════════════════════════════
// SERVERS (full CRUD)
// ═══════════════════════════════════════════════════════════════════════════════

// Всички ръчно задаваеми планове (PLANS в backend/src/lib/premium.js).
const PLAN_OPTIONS = [
  { value: "free",       label: "Free",        note: "Revokes all premium features (base limits)." },
  { value: "premium",    label: "Premium",     note: "Up to 50 panels and 50 forms, round-robin, webhooks, API." },
  { value: "whitelabel", label: "White-label", note: "Premium + custom bot under the customer's own brand." },
];

// Кратък етикет за Plan колоната.
const PLAN_BADGE = { premium: "Premium", whitelabel: "White-label" };

function ServersTab() {
  const qc = useQueryClient();
  const [confirmPlan, setConfirmPlan] = useState(null); // { server }
  const [selectedPlan, setSelectedPlan] = useState("premium");
  const [confirmDelete, setConfirmDelete] = useState(null);
  const [confirmReset, setConfirmReset] = useState(null);
  const [editServer, setEditServer] = useState(null);
  const [broadcastServer, setBroadcastServer] = useState(null);
  const [reason, setReason] = useState("");
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(1);

  // Страници + търсене: досега само първите 100 — по-старите сървъри не можеха
  // да се управляват (одит 26.09.2026).
  const { data, isLoading, isLoadingError, error, refetch } = useQuery({
    queryKey: ["adminServers", query, page],
    queryFn: () => getAdminServers({ query: query || undefined, page, limit: 50 }),
    placeholderData: (prev) => prev,
  });

  const invalidate = () => {
    qc.invalidateQueries({ queryKey: ["adminServers"] });
    qc.invalidateQueries({ queryKey: ["analytics"] });
  };

  const setPlanMut = useMutation({
    mutationFn: ({ serverId, plan, reason }) => setServerPlan(serverId, plan, reason),
    onSuccess: () => { invalidate(); setConfirmPlan(null); setReason(""); },
  });

  const delServer = useMutation({
    mutationFn: deleteAdminServer,
    onSuccess: () => { invalidate(); setConfirmDelete(null); },
  });

  const resetServer = useMutation({
    mutationFn: resetAdminServer,
    onSuccess: () => { invalidate(); setConfirmReset(null); },
  });

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3 mb-6">
        <div className="relative flex-1 max-w-md">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-cs-dim" aria-hidden="true" />
          <input
            className="cs-input pl-10"
            placeholder="Search by server name or ID..."
            aria-label="Search servers by name or ID"
            value={query}
            onChange={(e) => { setQuery(e.target.value); setPage(1); }}
          />
        </div>
        <div className="text-cs-muted text-sm tabular-nums">
          {data?.total ?? 0} servers
        </div>
      </div>

      <div className="cs-card p-0 overflow-x-auto">
        <table className="cs-table">
          <thead>
            <tr>
              <th>Server</th>
              <th>Plan</th>
              <th>Tickets</th>
              <th>Panels</th>
              <th>Forms</th>
              <th>Added</th>
              <th className="text-right">Actions</th>
            </tr>
          </thead>
          <tbody>
            {isLoading ? (
              Array.from({ length: 8 }).map((_, i) => (
                <tr key={i}><td colSpan={7}><div className="h-10 bg-cs-panel/50 animate-pulse" /></td></tr>
              ))
            ) : isLoadingError ? (
              <tr><td colSpan={7}><LoadError error={error} onRetry={refetch} /></td></tr>
            ) : (data?.servers || []).map((s) => (
              <tr key={s.id}>
                <td>
                  <div className="flex items-center gap-3">
                    {s.icon
                      ? <img src={s.icon} className="w-8 h-8 border border-cs-border" alt="" />
                      : <div className="w-8 h-8 border border-cs-border bg-cs-panel flex items-center justify-center text-xs font-bold text-cs-cyan">{s.name[0]}</div>}
                    <div>
                      <div className="text-cs-text font-medium">{s.name}</div>
                      <div className="font-mono text-[11px] text-cs-dim">{s.id}</div>
                    </div>
                  </div>
                </td>
                <td>
                  {s.plan && s.plan !== "free"
                      ? s.planSource === "manual"
                        ? <span className="cs-badge-manual"><Sparkles className="w-3 h-3" aria-hidden="true" /> {PLAN_BADGE[s.plan] || s.plan} · manual</span>
                        : <span className="cs-badge-premium"><Star className="w-3 h-3" aria-hidden="true" /> {PLAN_BADGE[s.plan] || s.plan}</span>
                      : s.grantPlan && s.grantUntil && new Date(s.grantUntil) > new Date()
                        ? <span className="cs-badge-manual"><Sparkles className="w-3 h-3" aria-hidden="true" /> {PLAN_BADGE[s.grantPlan] || s.grantPlan} · grant</span>
                      : s.isPremium
                        ? <span className="cs-badge-premium"><Star className="w-3 h-3" aria-hidden="true" /> Premium</span>
                        : <span className="cs-badge-muted">Base</span>}
                </td>
                <td className="text-cs-muted text-xs tabular-nums">{s._count.tickets}</td>
                <td className="text-cs-muted text-xs tabular-nums">{s._count.panels}</td>
                <td className="text-cs-muted text-xs tabular-nums">{s._count.forms ?? 0}</td>
                <td className="text-cs-dim text-xs">{new Date(s.createdAt).toLocaleDateString()}</td>
                <td className="text-right">
                  <div className="flex gap-1 justify-end items-center">
                    <Link to={`/dashboard/${s.id}`} className="cs-btn-ghost cs-btn-sm" title="Open this server's dashboard as a platform admin" aria-label={`Open dashboard of ${s.name}`}><ExternalLink className="w-3.5 h-3.5" aria-hidden="true" /></Link>
                    <button
                      onClick={() => {
                        setSelectedPlan(s.plan && s.plan !== "free" ? s.plan : "premium");
                        setConfirmPlan({ server: s });
                      }}
                      className="cs-btn-sm text-premium hover:bg-premium/10 border border-premium/30 px-2 py-1 text-xs"
                      title="Change plan"
                      aria-label={`Change plan for ${s.name}`}
                    >✦ Plan</button>
                    <button onClick={() => setEditServer(s)}       className="cs-btn-ghost cs-btn-sm" title="Edit" aria-label={`Edit ${s.name}`}><Edit className="w-3.5 h-3.5" aria-hidden="true" /></button>
                    <button onClick={() => setBroadcastServer(s)}  className="cs-btn-ghost cs-btn-sm" title="Broadcast" aria-label={`Broadcast to ${s.name}`}><MessageSquare className="w-3.5 h-3.5" aria-hidden="true" /></button>
                    <button onClick={() => setConfirmReset(s)}     className="cs-btn-ghost cs-btn-sm text-warning" title="Reset" aria-label={`Reset ${s.name}`}><RotateCcw className="w-3.5 h-3.5" aria-hidden="true" /></button>
                    <button onClick={() => setConfirmDelete(s)}    className="cs-btn-ghost cs-btn-sm text-danger" title="Delete" aria-label={`Delete ${s.name}`}><Trash2 className="w-3.5 h-3.5" aria-hidden="true" /></button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Pager page={page} limit={data?.limit || 50} total={data?.total || 0} onPage={setPage} />

      {confirmPlan && (
        <ConfirmModal
          title="Change plan"
          danger={selectedPlan === "free"}
          confirmLabel={selectedPlan === "free" ? "Revoke (set Free)" : `✦ Set ${PLAN_OPTIONS.find((p) => p.value === selectedPlan)?.label}`}
          onCancel={() => { setConfirmPlan(null); setReason(""); setPlanMut.reset(); }}
          onConfirm={() => setPlanMut.mutate({ serverId: confirmPlan.server.id, plan: selectedPlan, reason })}
          loading={setPlanMut.isPending}
          error={setPlanMut.error?.response?.data?.error}
        >
          <div className="mb-4">
            <div className="text-xs text-cs-dim">Server</div>
            <div className="font-semibold text-cs-text">{confirmPlan.server.name}</div>
            <div className="font-mono text-[11px] text-cs-dim">{confirmPlan.server.id}</div>
          </div>

          <label className="cs-label">Plan (manual, no Stripe charge — excluded from MRR)</label>
          <select className="cs-input mb-2" value={selectedPlan} onChange={(e) => setSelectedPlan(e.target.value)}>
            {PLAN_OPTIONS.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}
          </select>
          <div className={`border px-3 py-2 text-xs mb-4 ${selectedPlan === "free" ? "border-danger/40 bg-danger/5 text-danger" : "border-premium/40 bg-premium/5 text-premium"}`}>
            {PLAN_OPTIONS.find((p) => p.value === selectedPlan)?.note}
            {selectedPlan === "free" && " Active Stripe subscription (if any) stays active — cancel it in Stripe first."}
          </div>

          <label className="cs-label">Reason (optional, audit-logged)</label>
          <input className="cs-input" placeholder={selectedPlan === "free" ? "e.g. Terms violation" : "e.g. Partnership, sponsor deal"} value={reason} onChange={(e) => setReason(e.target.value)} />
        </ConfirmModal>
      )}

      {confirmDelete && (
        <ConfirmModal
          title="Delete server"
          danger
          confirmLabel="Permanently delete"
          onConfirm={() => delServer.mutate(confirmDelete.id)}
          onCancel={() => { setConfirmDelete(null); delServer.reset(); }}
          loading={delServer.isPending}
          error={delServer.error?.response?.data?.error}
          message={`Permanently delete "${confirmDelete.name}" and ALL its panels, forms, tickets, applications, audit logs, payment logs? This cannot be undone. The bot will remain in the Discord guild until manually removed.`}
        />
      )}

      {confirmReset && (
        <ConfirmModal
          title="Reset server data"
          danger
          confirmLabel="Reset everything"
          onConfirm={() => resetServer.mutate(confirmReset.id)}
          onCancel={() => { setConfirmReset(null); resetServer.reset(); }}
          loading={resetServer.isPending}
          error={resetServer.error?.response?.data?.error}
          message={`Delete ALL panels, forms, tickets, applications for "${confirmReset.name}" but keep the server record and Premium status? Useful for a clean slate.`}
        />
      )}

      {editServer && <EditServerModal server={editServer} onClose={() => setEditServer(null)} />}
      {broadcastServer && <BroadcastModal server={broadcastServer} onClose={() => setBroadcastServer(null)} />}
    </>
  );
}

function EditServerModal({ server, onClose }) {
  const qc = useQueryClient();
  // Празно задържане = „завинаги“ (null в базата). Досега празното се
  // показваше като 30 и при ВСЯКО записване (дори само на лог канала) Premium
  // сървър губеше архивите по-стари от 30 дни; „0 = forever“ пък триеше всички
  // (одит 26.09.2026). Затова се праща САМО промененото.
  const initial = {
    logChannelId:         server.logChannelId || "",
    archiveChannelId:     server.archiveChannelId || "",
    archiveRetentionDays: server.archiveRetentionDays == null ? "" : String(server.archiveRetentionDays),
    customBotName:        server.customBotName || "",
    customBotAvatar:      server.customBotAvatar || "",
  };
  const [form, setForm] = useState(initial);
  const retentionInvalid = form.archiveRetentionDays !== "" && !(/^\d+$/.test(form.archiveRetentionDays) && Number(form.archiveRetentionDays) >= 1 && Number(form.archiveRetentionDays) <= 3650);
  const changes = () => {
    const out = {};
    for (const k of Object.keys(initial)) {
      if (form[k] === initial[k]) continue;
      out[k] = k === "archiveRetentionDays" ? (form[k] === "" ? null : Number(form[k])) : form[k];
    }
    return out;
  };

  const update = useMutation({
    mutationFn: (data) => updateAdminServer(server.id, data),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["adminServers"] }); onClose(); },
  });

  const field = (k) => ({ value: form[k], onChange: (e) => setForm({ ...form, [k]: e.target.value }) });

  return (
    <Modal open onClose={onClose} title={`Edit Server — ${server.name}`} maxWidth="max-w-2xl">
      <div className="font-mono text-[11px] text-cs-dim mb-4">{server.id}</div>

        <div className="space-y-4">
          <div>
            <label className="cs-label">Log channel ID</label>
            <input className="cs-input font-mono text-xs" placeholder="Discord channel ID" {...field("logChannelId")} />
          </div>
          <div>
            <label className="cs-label">Archive channel ID</label>
            <input className="cs-input font-mono text-xs" placeholder="Where closed ticket archives post" {...field("archiveChannelId")} />
          </div>
          <div>
            <label className="cs-label">Archive retention (days)</label>
            <input className="cs-input" type="number" min="1" max="3650" placeholder="Forever" aria-invalid={retentionInvalid || undefined} {...field("archiveRetentionDays")} />
            <p className={`text-xs mt-1 ${retentionInvalid ? "text-danger" : "text-cs-dim"}`}>
              {retentionInvalid ? "Use a whole number from 1 to 3650, or leave empty." : "Empty = keep forever. Closed-ticket transcripts older than this are deleted nightly. A plan change never sets this; the server owner chooses it."}
            </p>
          </div>
          <div>
            <label className="cs-label">Custom bot name (Premium white-label)</label>
            <input className="cs-input" placeholder="MySupport Bot" {...field("customBotName")} />
          </div>
          <div>
            <label className="cs-label">Custom bot avatar URL</label>
            <input className="cs-input font-mono text-xs" placeholder="https://..." {...field("customBotAvatar")} />
          </div>
        </div>

        {update.isError && (
          <p className="mt-4 text-xs text-danger" role="alert">Error: {update.error?.response?.data?.error || update.error.message}</p>
        )}

        <div className="flex gap-3 justify-end mt-6 pt-4 border-t border-cs-border">
          <button className="cs-btn-ghost" onClick={onClose}>Cancel</button>
          <button
            className="cs-btn-primary"
            disabled={update.isPending || retentionInvalid}
            onClick={() => {
              const data = changes();
              if (!Object.keys(data).length) return onClose();
              update.mutate(data);
            }}
          >{update.isPending ? "Saving…" : "Save changes"}</button>
        </div>
    </Modal>
  );
}

function BroadcastModal({ server, onClose }) {
  const [channelId, setChannelId] = useState(server.logChannelId || "");
  const [title, setTitle] = useState("Platform Notice");
  const [message, setMessage] = useState("");

  const send = useMutation({
    mutationFn: () => broadcastToServer(server.id, channelId, title, message),
    onSuccess: () => onClose(),
  });

  return (
    <Modal open onClose={onClose} title={`Send Notice to ${server.name}`} maxWidth="max-w-2xl">
        <div className="space-y-4">
          <div>
            <label className="cs-label">Discord channel ID</label>
            <input className="cs-input font-mono text-xs" placeholder="Channel where embed should post" value={channelId} onChange={(e) => setChannelId(e.target.value)} />
            <p className="text-xs text-cs-dim mt-1">Bot must have Send Messages permission there.</p>
          </div>
          <div>
            <label className="cs-label">Title</label>
            <input className="cs-input" value={title} onChange={(e) => setTitle(e.target.value)} />
          </div>
          <div>
            <label className="cs-label">Message (Markdown)</label>
            <textarea className="cs-textarea" rows={6} value={message} onChange={(e) => setMessage(e.target.value)} placeholder="Maintenance window 2am–3am UTC..." />
          </div>
        </div>

        {send.isError && (
          <p className="mt-4 text-xs text-danger" role="alert">Error: {send.error?.response?.data?.error || send.error.message}</p>
        )}

        <div className="flex gap-3 justify-end mt-6 pt-4 border-t border-cs-border">
          <button className="cs-btn-ghost" onClick={onClose}>Cancel</button>
          <button className="cs-btn-primary" disabled={send.isPending || !channelId || !message} onClick={() => send.mutate()}>
            {send.isPending ? "Sending..." : "Send broadcast"}
          </button>
        </div>
    </Modal>
  );
}

// ═══════════════════════════════════════════════════════════════════════════════
// PAYMENTS (with delete for manual grants)
// ═══════════════════════════════════════════════════════════════════════════════

function PaymentsTab() {
  const qc = useQueryClient();
  const toast = useToast();
  const [confirmDelete, setConfirmDelete] = useState(null);
  const [page, setPage] = useState(1);
  const { data, isLoading, isLoadingError, error, refetch } = useQuery({ queryKey: ["payments", page], queryFn: () => getPayments({ page, limit: 100 }), placeholderData: (prev) => prev });

  const del = useMutation({
    mutationFn: deleteAdminPayment,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["payments"] });
      setConfirmDelete(null);
    },
    // Тих провал = потвърждаваш изтриване, записът си стои (клас „лъжеща грешка").
    onError: (err) => { setConfirmDelete(null); toast.error(adminErr(err)); },
  });

  const payments = data?.payments || [];
  // КАСА, не MRR: сумата на реално платените фактури този календарен месец.
  // (Полето по-рано се казваше `mrr` — виж routes/admin.js, секция REVENUE.)
  const collected = data?.collectedThisMonth || 0;

  return (
    <div>
      <div className="flex items-center justify-between mb-6">
        <div className="text-sm text-cs-muted tabular-nums">{data?.total ?? 0} transactions</div>
        <div className="cs-card py-2 px-4 text-sm">
          <span className="text-xs text-cs-dim mr-2">Cash collected (this month)</span>
          <span className="font-display font-bold text-cs-cyan text-lg">{eur(collected)}</span>
          <span className="text-xs text-cs-dim ml-2">Not MRR: see the Revenue tab</span>
        </div>
      </div>

      <div className="cs-card p-0 overflow-x-auto">
        <table className="cs-table">
          <thead>
            <tr>
              <th>Date</th>
              <th>Server</th>
              <th>Amount</th>
              <th>Status</th>
              <th>Description</th>
              <th>Invoice</th>
              <th className="text-right">Actions</th>
            </tr>
          </thead>
          <tbody>
            {isLoading ? (
              Array.from({ length: 8 }).map((_, i) => <tr key={i}><td colSpan={7}><div className="h-8 bg-cs-panel/50 animate-pulse"/></td></tr>)
            ) : isLoadingError ? (
              <tr><td colSpan={7}><LoadError error={error} onRetry={refetch} /></td></tr>
            ) : payments.map((p) => (
              <tr key={p.id}>
                <td className="text-xs text-cs-muted">{dateTime(p.createdAt)}</td>
                <td className="font-mono text-[11px] text-cs-dim">{p.serverId}</td>
                <td className="font-display font-bold">{(p.amount / 100).toFixed(2)} <span className="text-xs text-cs-dim">{p.currency}</span></td>
                <td>
                  {p.status === "paid"         ? <span className="cs-badge-success">Paid</span>
                  : p.status === "failed"      ? <span className="cs-badge-danger">Failed</span>
                  : p.status === "manual_grant"? <span className="cs-badge-manual">Manual</span>
                                                : <span className="cs-badge-muted">{p.status}</span>}
                </td>
                <td className="text-cs-muted text-xs">{p.description || "—"}</td>
                <td className="font-mono text-[11px] text-cs-dim">{p.stripeInvoiceId || "—"}</td>
                <td className="text-right">
                  {!p.stripeInvoiceId && (
                    <button onClick={() => setConfirmDelete(p)}
                            className="cs-btn-ghost cs-btn-sm text-danger"
                            title="Delete manual entry"
                            aria-label="Delete manual payment log entry">
                      <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Pager page={page} limit={data?.limit || 100} total={data?.total || 0} onPage={setPage} />

      <ConfirmDialog
        open={!!confirmDelete}
        title="Delete payment log"
        message="Delete this manual payment log? This cannot be undone."
        confirmLabel="Delete"
        destructive
        loading={del.isPending}
        onConfirm={() => confirmDelete && del.mutate(confirmDelete.id)}
        onCancel={() => setConfirmDelete(null)}
      />
    </div>
  );
}

// ═══════════════════════════════════════════════════════════════════════════════
// AUDIT LOG (with purge)
// ═══════════════════════════════════════════════════════════════════════════════

function AuditTab() {
  const qc = useQueryClient();
  const [actionFilter, setActionFilter] = useState("");
  const [confirmPurge, setConfirmPurge] = useState(false);
  const [purgeDays, setPurgeDays] = useState(90);
  const [page, setPage] = useState(1);

  const { data, isLoading, isLoadingError, error, refetch } = useQuery({
    queryKey: ["auditLogs", actionFilter, page],
    queryFn: () => getAuditLogs({ page, limit: 100, action: actionFilter || undefined }),
    placeholderData: (prev) => prev,
  });

  const purge = useMutation({
    mutationFn: purgeAuditLogs,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["auditLogs"] });
      setConfirmPurge(false);
    },
  });

  const logs = data?.logs || [];

  return (
    <>
      <div className="flex items-center gap-3 mb-6">
        <div className="text-sm text-cs-muted tabular-nums flex-1">{data?.total ?? 0} log entries</div>
        <input
          className="cs-input max-w-[200px]"
          placeholder="Filter by action..."
          aria-label="Filter audit log by action"
          value={actionFilter}
          onChange={(e) => { setActionFilter(e.target.value); setPage(1); }}
        />
        <button className="cs-btn-danger cs-btn-sm" onClick={() => setConfirmPurge(true)}>
          <Trash2 className="w-3.5 h-3.5" aria-hidden="true" /> Purge old
        </button>
      </div>

      <div className="cs-card p-0 overflow-x-auto">
        <table className="cs-table">
          <thead>
            <tr>
              <th>Time</th>
              <th>Actor</th>
              <th>Action</th>
              <th>Target</th>
              <th>Metadata</th>
            </tr>
          </thead>
          <tbody>
            {isLoading ? (
              Array.from({ length: 12 }).map((_, i) => <tr key={i}><td colSpan={5}><div className="h-6 bg-cs-panel/50 animate-pulse"/></td></tr>)
            ) : isLoadingError ? (
              <tr><td colSpan={5}><LoadError error={error} onRetry={refetch} /></td></tr>
            ) : logs.map((log) => (
              <tr key={log.id}>
                <td className="text-xs tabular-nums text-cs-dim whitespace-nowrap">{dateTime(log.createdAt)}</td>
                <td className="text-xs">{log.actor?.username || log.actorTag || <span className="text-cs-dim italic">—</span>}</td>
                <td><span className="text-xs text-cs-cyan">{log.action}</span></td>
                <td className="font-mono text-[11px] text-cs-dim">{log.targetId || "—"}</td>
                <td className="text-xs text-cs-muted max-w-md truncate" title={JSON.stringify(log.metadata)}>
                  {log.metadata ? JSON.stringify(log.metadata).slice(0, 80) : "—"}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Pager page={page} limit={data?.limit || 100} total={data?.total || 0} onPage={setPage} />

      {confirmPurge && (
        <ConfirmModal
          title="Purge audit logs"
          danger
          confirmLabel={`Purge logs older than ${purgeDays} days`}
          onCancel={() => setConfirmPurge(false)}
          onConfirm={() => purge.mutate(Number(purgeDays))}
          loading={purge.isPending}
          error={purge.error?.response?.data?.error}
        >
          <p className="text-sm text-cs-muted mb-4">
            Everything staff did in this console (access, plan and data changes, deletions, resets), GDPR requests and earlier purges are <strong className="text-cs-text">always preserved</strong> regardless of age.
          </p>
          <label className="cs-label">Delete logs older than (days, minimum 30)</label>
          <input type="number" min="30" className="cs-input" value={purgeDays} onChange={(e) => setPurgeDays(e.target.value)} />
        </ConfirmModal>
      )}
    </>
  );
}
