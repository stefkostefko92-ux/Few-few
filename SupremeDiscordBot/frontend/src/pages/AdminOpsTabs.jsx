// frontend/src/pages/AdminOpsTabs.jsx
// Админ конзола (EN-only, изключена от i18n) — операционните табове v3.4:
// System · Security · Billing · Fleet · Compliance (DSR). Данните идват от
// routes/adminOps.js; всяко променящо действие там иска MAIN_OWNER + свеж
// втори фактор (step-up) — при 403 MFA_STEP_UP интерсепторът отваря
// предизвикателството (MfaGate) и човекът повтаря действието.
import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  Activity, ShieldCheck, ShieldAlert, KeyRound, Ban, RefreshCw, Trash2, Search, Server, CreditCard, Bot, FileText, AlertTriangle, Sparkles, Plus, LifeBuoy, ExternalLink,
} from "../components/icons";
import {
  getAdminSystem, getAdminSecurity, getAdminSupportInvite, setAdminSupportInvite, adminUnblock, adminRevokeApiKey, getAdminBilling, adminReconcileBilling,
  getAdminFleet, adminReconcileFleet, getAdminFleetBots, adminFleetAction, adminFleetBranding, adminFleetRemoveToken, getDsrRequests, getDsrSummary, dsrErase, adminResetUserMfa,
  getAdminGameSeason, createAdminGameSeason, updateAdminGameSeason, deleteAdminGameSeason, sendAdminNotice,
} from "../api";
import ConfirmDialog from "../components/ConfirmDialog";
import Modal from "../components/Modal";
import { useToast } from "../contexts/ToastContext";
import { toUtcInput, fromUtcInput } from "../utils/utcDateInput";
import { dateTime } from "../utils/timeAgo";
// Конзолата е само на английски; от каталога взимаме английската стойност (F5: „Send again anyway“).
import { DASHBOARD_EN } from "../i18n/dashboard";

const adminErr = (err) => {
  const d = err?.response?.data;
  if (d?.code === "MFA_STEP_UP") return "Confirm your second factor (dialog opened), then repeat the action.";
  return d?.error || "Action failed. Please try again.";
};
export const fmt = (d) => (d ? dateTime(d) : "—");
const ago = (d) => {
  if (!d) return "never";
  const ms = Date.now() - new Date(d).getTime();
  const h = Math.floor(ms / 3600000);
  return h < 1 ? `${Math.floor(ms / 60000)} min ago` : h < 48 ? `${h} h ago` : `${Math.floor(h / 24)} d ago`;
};

/** Колко знака е показанието — за `--fit-len` (index.css: шрифтът се свива, за да се побере). */
export const fitLen = (value) => ({ "--fit-len": Math.max(4, typeof value === "string" || typeof value === "number" ? String(value).length : 4) });

export function Tile({ label, value, sub, ok }) {
  // Думи като „configured“/„connected“/„v49_user_mfa“ в text-4xl излизаха извън картата на
  // телефон (25.09.2026), а после се пренасяха по средата („connect|ed“) на таблет (16.12.2026).
  // Сега шрифтът се свива по ширината на плочката (`fitLen` + `.cs-stat-value` в index.css).
  return (
    <div className="cs-stat min-w-0">
      <div className="cs-stat-label">{label}</div>
      <div className={`cs-stat-value ${ok === true ? "text-success" : ok === false ? "text-danger" : ""}`} style={fitLen(value)}>{value}</div>
      {sub && <div className="text-xs text-cs-dim mt-1 [overflow-wrap:anywhere]">{sub}</div>}
    </div>
  );
}
export function Section({ title, icon: Icon, children, right }) {
  return (
    <div className="cs-card">
      <div className="flex items-center justify-between gap-3 mb-4">
        <h2 className="cs-heading font-display font-bold text-cs-text text-xl flex items-center gap-2">
          {Icon && <Icon className="w-5 h-5 text-cs-cyan" />} {title}
        </h2>
        {right}
      </div>
      {children}
    </div>
  );
}
export const Loading = () => <div className="cs-card h-40 animate-pulse" role="status"><span className="sr-only">Loading…</span></div>;
// Без него провалена заявка рендерираше `data || {}` като „DOWN“ / „no“ / нули —
// лъжливо състояние вместо честна грешка (одит 26.09.2026).
export function LoadError({ error, onRetry }) {
  const msg = error?.response?.data?.error || error?.message || "Request failed";
  return (
    <div className="cs-card border-danger/40" role="alert">
      <p className="text-sm text-danger flex items-center gap-2"><AlertTriangle className="w-4 h-4" aria-hidden="true" /> Could not load this tab: {msg}</p>
      {onRetry && <button type="button" className="cs-btn-secondary cs-btn-sm mt-3" onClick={() => onRetry()}><RefreshCw className="w-3.5 h-3.5" aria-hidden="true" /> Retry</button>}
    </div>
  );
}
const Bool = ({ v }) => <span className={v ? "text-success" : "text-danger"}>{v ? "yes" : "no"}</span>;

// ═══ SUPPORT SERVER INVITE ════════════════════════════════════════════════════
// Всяка връзка „Support“ — бутоните на бота, таблото, сайтът — сочи към /support,
// а той пренасочва към поканата оттук. Записва само главният акаунт със свеж втори
// фактор; backend-ът пита Discord дали поканата съществува и е безсрочна.
export function SupportInviteCard() {
  const qc = useQueryClient();
  const toast = useToast();
  const { data, isLoading, isError, error: loadError, refetch } = useQuery({ queryKey: ["admin-support-invite"], queryFn: getAdminSupportInvite });
  const [url, setUrl] = useState("");
  const [saved, setSaved] = useState(null); // сървърът, който Discord върна за последно записаната покана
  const [confirmRemove, setConfirmRemove] = useState(false);
  const save = useMutation({
    mutationFn: setAdminSupportInvite,
    onSuccess: (r) => {
      setSaved(r.server || null);
      setUrl("");
      setConfirmRemove(false);
      toast.success(r.url ? `Saved. /support now opens ${r.server?.name || "the new invite"}.` : "Invite removed. /support now opens the guides.");
      qc.invalidateQueries({ queryKey: ["admin-support-invite"] });
    },
    onError: (e) => { setConfirmRemove(false); toast.error(adminErr(e)); },
  });
  if (isLoading) return <Loading />;
  if (isError) return <LoadError error={loadError} onRetry={refetch} />;
  const current = data?.url || null;
  return (
    <Section title="Support server invite" icon={LifeBuoy}
      right={<a href="/support" target="_blank" rel="noopener noreferrer" className="cs-btn-secondary text-xs flex items-center gap-1"><ExternalLink className="w-3 h-3" aria-hidden="true" /> Open /support</a>}>
      <p className="text-sm text-cs-muted leading-relaxed max-w-2xl">
        Every Support link — the bot's buttons, the dashboard and the site — points to <span className="font-mono text-xs">/support</span>, which forwards to the invite below. A change applies at once, with no rebuild.
      </p>
      <div className="mt-4 text-sm">
        <span className="text-cs-dim">Current invite: </span>
        {current
          ? <a href={current} target="_blank" rel="noopener noreferrer" className="font-mono text-xs text-cs-cyan underline break-all">{current}</a>
          : <span className="text-warning">not set — /support opens the guides instead</span>}
        {current && saved?.name && <span className="text-cs-dim"> · {saved.name}{saved.members != null ? `, ${saved.members} members` : ""}</span>}
      </div>
      <form onSubmit={(e) => { e.preventDefault(); save.mutate(url.trim()); }} className="mt-4 flex flex-wrap items-end gap-2">
        <div className="min-w-0 flex-1 basis-64">
          <label className="cs-label" htmlFor="support-invite">New invite link</label>
          <input id="support-invite" className="cs-input font-mono text-xs" inputMode="url" autoComplete="off" spellCheck={false} maxLength={200}
            value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://discord.gg/…" aria-describedby="support-invite-hint" />
        </div>
        <button type="submit" className="cs-btn-primary" disabled={save.isPending || !url.trim()}>{save.isPending ? "Checking with Discord…" : "Save invite"}</button>
        {current && <button type="button" className="cs-btn-ghost text-danger" disabled={save.isPending} onClick={() => setConfirmRemove(true)}>Remove</button>}
      </form>
      <p id="support-invite-hint" className="text-xs leading-relaxed text-cs-dim mt-2 max-w-2xl">
        In Discord, create the invite with Expire after: Never and Max number of uses: No limit. We ask Discord before saving and refuse an invite that is unknown or expires; a use limit is not visible to us, so set it yourself. Main Owner only — you will be asked for your second factor.
      </p>
      <ConfirmDialog
        open={confirmRemove}
        title="Remove the support invite?"
        message="Support links will open the guides at /docs until you save a new invite."
        confirmLabel="Remove invite"
        destructive
        loading={save.isPending}
        onConfirm={() => save.mutate("")}
        onCancel={() => setConfirmRemove(false)}
      />
    </Section>
  );
}

// ═══ CUSTOMER NOTICES (К17.3) ═════════════════════════════════════════════════
// Служебно известие по имейл до собствениците на сървъри: промени в подизпълнителите,
// инциденти със сигурността, съществени промени в условията и плановете. Без маркетинг.
// „Count“ праща dryRun (само брои получателите); „Send“ праща наистина, след потвърждение.
// Изключена поща (няма Brevo ключ) → 503 MAIL_DISABLED; с dryRun броят пак идва.
const NOTICE_AUDIENCES = [
  { value: "paying_owners", label: "Paying owners (effective paid plan, grants included)" },
  { value: "all_owners", label: "All owners (every server owner with a confirmed email)" },
];
// KB1 (3.18.0) — пращането вече тече във фонов режим (договор с маршрута в routes/adminOps.js):
//   202 { status: "started", hash } → започна, не пращай пак;
//   409 { code: "DUPLICATE_NOTICE" } → същото известие вече е пратено в последните 24 ч;
//   504 / мрежова грешка / изтекло време → може още да се праща — първо одитът, после нов опит.
// Преди: 504 от nginx изглеждаше като обща грешка и вторият клик пращаше писмата пак.
export const NOTICE_OUTCOMES = {
  started: "Sending has started. Do not send it again: the result will appear in the audit log.",
  duplicate: "This notice was already sent in the last 24 hours, so it was not sent again. Check the audit log.",
  timeout: "The request timed out, but the notice may still be sending. Check the audit log before you try again.",
};
/** Успешен отговор на „Send“: 202 „started“ или стар синхронен отговор с броячи („sent“). */
export const noticeSentKind = (r) => (r?.status === "started" ? "started" : "sent");
/** Грешка при „Send“ → един от двата случая по договора, иначе null (обща грешка). */
export function noticeErrorKind(e) {
  const res = e?.response;
  if (res?.status === 409 && res?.data?.code === "DUPLICATE_NOTICE") return "duplicate";
  if (res?.status === 504) return "timeout";
  // Без отговор: мрежата прекъсна или времето на заявката изтече — сървърът може още да праща.
  if (e && !res && (e.code === "ECONNABORTED" || e.code === "ETIMEDOUT" || e.code === "ERR_NETWORK" || /network error|timeout/i.test(e.message || ""))) return "timeout";
  return null;
}
export function CustomerNoticeCard() {
  const toast = useToast();
  const [subject, setSubject] = useState("");
  const [text, setText] = useState("");
  const [audience, setAudience] = useState("paying_owners");
  const [counted, setCounted] = useState(null); // последният резултат от „Count“ или „Send“
  const [mailOff, setMailOff] = useState(false);
  const [confirmSend, setConfirmSend] = useState(false);
  const [confirmForce, setConfirmForce] = useState(false); // F5: съзнателно повторно пращане след 409 DUPLICATE_NOTICE
  const [outcome, setOutcome] = useState(null); // KB1: { kind: started|duplicate|timeout, hash? } след „Send“
  const body = (dryRun) => ({ subject: subject.trim(), text: text.trim(), audience, dryRun });
  const done = (r, dryRun) => {
    setCounted({ ...r, dryRun });
    if (!dryRun) toast.success(`Sent ${r.sent ?? 0} of ${r.recipients ?? 0} (${r.failed ?? 0} failed, ${r.skippedNoEmail ?? 0} without email).`);
  };
  const fail = (e) => {
    setConfirmSend(false);
    if (e?.response?.status === 503 && e?.response?.data?.code === "MAIL_DISABLED") {
      setMailOff(true);
      // С dryRun сървърът връща и броя — показваме го, за да не се губи.
      if (e.response.data.recipients != null) setCounted({ ...e.response.data, dryRun: true });
      return;
    }
    toast.error(adminErr(e));
  };
  // „Send“: 409 DUPLICATE_NOTICE и 504/изтекло време не са обща грешка — казват какво да се прави.
  const failSend = (e) => {
    const kind = noticeErrorKind(e);
    if (!kind) return fail(e);
    setConfirmSend(false);
    setOutcome({ kind });
    toast.error(NOTICE_OUTCOMES[kind]);
  };
  const sent = (r) => {
    setConfirmSend(false);
    setMailOff(false);
    const kind = noticeSentKind(r);
    if (kind === "started") {
      // 202: броячите още не са известни — без „Sent 0 of 0“; резултатът е в одита.
      setCounted(null);
      setOutcome({ kind, hash: typeof r?.hash === "string" ? r.hash : null });
      toast.success(NOTICE_OUTCOMES.started);
      return;
    }
    setOutcome(null);
    done(r, false);
  };
  const count = useMutation({ mutationFn: () => sendAdminNotice(body(true)), onSuccess: (r) => { setMailOff(false); done(r, true); }, onError: fail });
  const send = useMutation({ mutationFn: () => sendAdminNotice(body(false)), onSuccess: sent, onError: failSend });
  // F5: след 409 DUPLICATE_NOTICE — същото тяло с force: true, само след ConfirmDialog (необратимо).
  const sendForce = useMutation({
    mutationFn: () => sendAdminNotice({ ...body(false), force: true }),
    onSuccess: (r) => { setConfirmForce(false); sent(r); },
    onError: (e) => { setConfirmForce(false); failSend(e); },
  });
  const ready = subject.trim().length > 0 && text.trim().length > 0;
  const busy = count.isPending || send.isPending || sendForce.isPending;
  return (
    <Section title="Customer notices" icon={FileText}>
      <p className="text-sm text-cs-muted leading-relaxed max-w-2xl">
        Email to server owners with a confirmed Discord email, through the EU provider. Only for service notices: changes of sub-processors, security incidents that affect data, material changes to the Terms, EULA, DPA and plans. No marketing. Main Owner only — you will be asked for your second factor.
      </p>
      <form onSubmit={(e) => { e.preventDefault(); setConfirmSend(true); }} className="mt-4 space-y-3 max-w-2xl">
        <div>
          <label className="cs-label" htmlFor="notice-subject">Subject</label>
          <input id="notice-subject" className="cs-input" maxLength={150} autoComplete="off" value={subject} onChange={(e) => setSubject(e.target.value)} />
          <p className="text-xs text-cs-dim mt-1 tabular-nums">{subject.length}/150</p>
        </div>
        <div>
          <label className="cs-label" htmlFor="notice-text">Text</label>
          <textarea id="notice-text" className="cs-input min-h-[10rem]" maxLength={5000} value={text} onChange={(e) => setText(e.target.value)} />
          <p className="text-xs text-cs-dim mt-1 tabular-nums">{text.length}/5000</p>
        </div>
        <div>
          <label className="cs-label" htmlFor="notice-audience">Audience</label>
          <select id="notice-audience" className="cs-input" value={audience} onChange={(e) => { setAudience(e.target.value); setCounted(null); }}>
            {NOTICE_AUDIENCES.map((a) => <option key={a.value} value={a.value}>{a.label}</option>)}
          </select>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" className="cs-btn-secondary" disabled={busy || !ready} onClick={() => count.mutate()}>{count.isPending ? "Counting…" : "Count"}</button>
          <button type="submit" className="cs-btn-primary" disabled={busy || !ready || mailOff}>{send.isPending ? "Sending…" : "Send"}</button>
        </div>
        <div role="status" aria-live="polite" className="text-sm [overflow-wrap:anywhere]">
          {counted && (
            <p className="text-cs-text">
              {counted.dryRun ? "Would reach" : "Reached"} <span className="font-mono">{counted.recipients ?? 0}</span> owners
              {!counted.dryRun && <> · sent {counted.sent ?? 0} · failed {counted.failed ?? 0}</>}
              {counted.skippedNoEmail != null && <> · {counted.skippedNoEmail} without confirmed email</>}.
            </p>
          )}
          {outcome && (
            <p className={`mt-1 ${outcome.kind === "started" ? "text-success" : "text-warning"}`}>
              {NOTICE_OUTCOMES[outcome.kind]}
              {outcome.hash && <> Reference: <span className="font-mono text-xs">{outcome.hash.slice(0, 12)}</span>.</>}
            </p>
          )}
          {mailOff && <p className="text-warning mt-1">Email is switched off (MAIL_DISABLED): no provider key or sender is set. “Count” still works; “Send” stays disabled until the key is added.</p>}
        </div>
        {outcome?.kind === "duplicate" && (
          <button type="button" className="cs-btn-secondary" disabled={busy || !ready || mailOff} onClick={() => setConfirmForce(true)}>
            {DASHBOARD_EN["admin.notices.sendAgainAnyway"]}
          </button>
        )}
      </form>
      <ConfirmDialog
        open={confirmSend}
        title="Send this notice?"
        message={`The email goes to ${counted && !counted.dryRun ? "" : counted?.recipients != null ? `${counted.recipients} ` : ""}${audience === "all_owners" ? "all owners" : "paying owners"} and cannot be recalled. Use “Count” first to see the number.`}
        confirmLabel="Send notice"
        loading={send.isPending}
        onConfirm={() => send.mutate()}
        onCancel={() => setConfirmSend(false)}
      />
      <ConfirmDialog
        open={confirmForce}
        title="Send this notice again?"
        message={`This notice was already sent in the last 24 hours. Sending it again emails ${audience === "all_owners" ? "all owners" : "paying owners"} a second time and cannot be recalled.`}
        confirmLabel={DASHBOARD_EN["admin.notices.sendAgainAnyway"]}
        loading={sendForce.isPending}
        onConfirm={() => sendForce.mutate()}
        onCancel={() => setConfirmForce(false)}
      />
    </Section>
  );
}

// ═══ SYSTEM ═══════════════════════════════════════════════════════════════════
export function SystemTab() {
  const { data, isLoading, isError, error: loadError, refetch, isFetching } = useQuery({ queryKey: ["admin-system"], queryFn: getAdminSystem, refetchInterval: 30000 });
  if (isLoading) return <Loading />;
  if (isError) return <LoadError error={loadError} onRetry={refetch} />;
  const d = data || {};
  const jobs = Object.entries(d.jobs || {}).sort(([a], [b]) => a.localeCompare(b));
  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <Tile label="Database" value={d.db?.ok ? "up" : "DOWN"} ok={!!d.db?.ok} sub={d.db?.ok ? `${d.db.latencyMs} ms` : d.db?.error} />
        <Tile label="Redis" value={d.redis?.ok ? "up" : d.redis?.configured ? "DOWN" : "not configured"} ok={d.redis?.ok ? true : d.redis?.configured ? false : undefined} sub={d.redis?.ok ? `${d.redis.latencyMs} ms` : "brute-force + rate limits fall back to memory"} />
        <Tile label="Bot gateway" value={d.bot?.gateway || (d.bot?.ok ? "ok" : "DOWN")} ok={!!d.bot?.ok}
              sub={d.bot?.brandBots ? `brand bots ${d.bot.brandBots.ready}/${d.bot.brandBots.total}${d.bot.brandBots.down ? ` · ${d.bot.brandBots.down} down` : ""}` : d.bot?.error} />
        <Tile label="Backend" value={`v${d.backend?.version}`} sub={`${d.backend?.node} · up ${Math.floor((d.backend?.uptimeSec || 0) / 3600)} h · ${d.backend?.env}`} />
        <Tile label="Migration" value={d.migration?.latest ? d.migration.latest.replace(/^\d+_/, "") : "?"} ok={d.migration?.pending === 0} sub={d.migration?.pending ? `${d.migration.pending} pending!` : `applied ${fmt(d.migration?.finishedAt)}`} />
        <Tile label="Billing" value={d.billing?.provider} ok={d.billing?.discordConfigured} sub={d.billing?.discordConfigured ? "Discord store configured" : "SKU / client id missing"} />
        <Tile label="MFA enforced" value={d.config?.mfaEnforced ? "yes" : "NO"} ok={!!d.config?.mfaEnforced} sub="staff must enroll + verify" />
      </div>
      <SupportInviteCard />
      <CustomerNoticeCard />
      <Section title="Scheduled jobs — last heartbeat" icon={Activity}
        right={<button onClick={() => refetch()} className="cs-btn-secondary text-xs flex items-center gap-1"><RefreshCw className={`w-3 h-3 ${isFetching ? "animate-spin" : ""}`} /> Refresh</button>}>
        <div className="overflow-x-auto"><table className="cs-table"><thead><tr><th>Job</th><th>Last OK</th><th>Last failure</th></tr></thead><tbody>
          {jobs.length === 0 && <tr><td colSpan={3} className="text-cs-dim">No heartbeats yet — the audit log fills as jobs run.</td></tr>}
          {jobs.map(([name, j]) => {
            const stale = !j.lastOk || Date.now() - new Date(j.lastOk).getTime() > 2 * 24 * 3600000;
            return <tr key={name}><td className="font-mono text-xs">{name}</td><td className={stale ? "text-warning" : ""}>{ago(j.lastOk)}</td><td className={j.lastFail && (!j.lastOk || new Date(j.lastFail) > new Date(j.lastOk)) ? "text-danger" : "text-cs-dim"}>{ago(j.lastFail)}</td></tr>;
          })}
        </tbody></table></div>
      </Section>
      <Section title="Outbound webhooks — failing deliveries" icon={AlertTriangle}>
        {!d.webhooks?.failing ? <p className="text-sm text-cs-dim">No webhook has failed deliveries.</p> : (
          <div className="overflow-x-auto"><table className="cs-table"><thead><tr><th>Server</th><th>Webhook</th><th>Failures</th><th>Last status</th><th>Last delivery</th><th>Enabled</th></tr></thead><tbody>
            {(d.webhooks.items || []).map((w) => <tr key={w.id}><td className="font-mono text-[11px]">{w.serverId}</td><td>{w.name}</td><td className="text-danger">{w.failCount}</td><td className="font-mono text-xs">{w.lastStatus ?? "—"}</td><td className="text-xs">{ago(w.lastDeliveryAt)}</td><td><Bool v={w.enabled} /></td></tr>)}
          </tbody></table></div>
        )}
        <p className="text-xs leading-relaxed text-cs-dim mt-2">{d.webhooks?.failing ?? 0} webhook(s) with failures across all servers · the operator sees the same on their Webhooks page.</p>
      </Section>
      <Section title="Configuration flags" icon={FileText}>
        <div className="grid grid-cols-2 md:grid-cols-3 gap-2 text-sm">
          <div>Admin IP allowlist: {d.config?.adminIpAllowlist?.enabled ? <span className="text-success">on ({d.config.adminIpAllowlist.entries} entries)</span> : <span className="text-cs-dim">off</span>}</div>
          <div>Security alerts (owner DM): <Bool v={d.config?.securityAlertsDm} /></div>
          <div>Transcripts encrypted at rest: <Bool v={d.config?.transcriptEncryption} /></div>
          <div>Sentry: <Bool v={d.config?.sentry} /></div>
          <div>Redis URL: <Bool v={d.config?.redisUrl} /></div>
          <div>Stripe legacy: <Bool v={d.billing?.stripeLegacy} /></div>
          <div className="col-span-2 md:col-span-3 font-mono text-xs text-cs-dim">FRONTEND_URL {d.config?.frontendUrl || "—"} · trust proxy {JSON.stringify(d.config?.trustProxy)}</div>
        </div>
      </Section>
    </div>
  );
}

// ═══ SECURITY ═════════════════════════════════════════════════════════════════
export function SecurityTab() {
  const qc = useQueryClient();
  const toast = useToast();
  const { data, isLoading, isError, error: loadError, refetch } = useQuery({ queryKey: ["admin-security"], queryFn: getAdminSecurity, refetchInterval: 30000 });
  const [confirm, setConfirm] = useState(null);
  const unblockMut = useMutation({ mutationFn: ({ scope, key }) => adminUnblock(scope, key), onSuccess: () => { toast.success("Unblocked."); qc.invalidateQueries({ queryKey: ["admin-security"] }); }, onError: (e) => toast.error(adminErr(e)) });
  const revokeMut = useMutation({ mutationFn: adminRevokeApiKey, onSuccess: () => { toast.success("API key revoked."); qc.invalidateQueries({ queryKey: ["admin-security"] }); }, onError: (e) => toast.error(adminErr(e)) });
  const [resetTarget, setResetTarget] = useState(null); // { id, username }
  const [resetReason, setResetReason] = useState("");
  const resetMut = useMutation({ mutationFn: ({ id, reason }) => adminResetUserMfa(id, reason), onSuccess: (r) => { toast.success(`Second factor reset · ${r.sessionsRevoked} session(s) revoked.`); setResetTarget(null); setResetReason(""); qc.invalidateQueries({ queryKey: ["admin-security"] }); }, onError: (e) => toast.error(adminErr(e)) });
  if (isLoading) return <Loading />;
  if (isError) return <LoadError error={loadError} onRetry={refetch} />;
  const d = data || {};
  const noMfa = (d.staff || []).filter((s) => !s.mfaEnabled);
  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <Tile label="MFA enforcement" value={d.mfaEnforced ? "on" : "OFF"} ok={!!d.mfaEnforced} />
        <Tile label="Staff without MFA" value={noMfa.length} ok={noMfa.length === 0} sub={noMfa.map((s) => s.username).join(", ") || "everyone enrolled"} />
        <Tile label="Live sessions" value={d.sessions?.total ?? 0} sub="express_sessions not expired" />
        <Tile label="Active blocks" value={d.bruteForce?.blocked?.length ?? 0} sub={`${d.bruteForce?.trackedEntries ?? 0} tracked · redis ${d.bruteForce?.redis ? "on" : "off"}`} />
      </div>
      <Section title="Staff accounts" icon={ShieldCheck}>
        <div className="overflow-x-auto"><table className="cs-table"><thead><tr><th>User</th><th>Role</th><th>MFA</th><th>Backup codes</th><th>Sessions</th><th></th></tr></thead><tbody>
          {(d.staff || []).map((s) => (
            <tr key={s.id}><td>{s.username} <span className="font-mono text-[11px] text-cs-dim">{s.id}</span></td><td className="font-mono text-xs">{s.globalRole}</td>
              <td>{s.mfaEnabled ? <span className="text-success">enabled {ago(s.mfaEnabledAt)}</span> : <span className="text-danger flex items-center gap-1"><ShieldAlert className="w-3 h-3" /> missing</span>}</td>
              <td>{s.mfaEnabled ? s.backupCodesLeft : "—"}</td><td>{s.sessions}</td>
              <td>{s.mfaEnabled && <button onClick={() => { setResetTarget({ id: s.id, username: s.username }); setResetReason(""); }} className="text-warning text-xs flex items-center gap-1"><KeyRound className="w-3 h-3" /> Reset MFA</button>}</td></tr>
          ))}
        </tbody></table></div>
        <p className="text-xs leading-relaxed text-cs-dim mt-2">Reset MFA = lost phone + lost backup codes. Clears the second factor, revokes the user's sessions, audits the reason and DMs the owner. Your own factor is managed only from Account security.</p>
        {resetTarget && (
          <form onSubmit={(e) => { e.preventDefault(); resetMut.mutate({ id: resetTarget.id, reason: resetReason }); }} className="mt-3 flex flex-wrap items-end gap-2 bg-cs-bg rounded-lg p-3">
            <span className="text-sm text-cs-text">Reset second factor for <strong>{resetTarget.username}</strong>:</span>
            <input className="cs-input !w-80" value={resetReason} onChange={(e) => setResetReason(e.target.value)} placeholder="reason (verified identity by voice call, ticket #…)" minLength={3} maxLength={300} required />
            <button type="submit" className="cs-btn-warning-solid" disabled={resetMut.isPending || resetReason.trim().length < 3}>Confirm reset</button>
            <button type="button" onClick={() => setResetTarget(null)} className="cs-btn-secondary">Cancel</button>
          </form>
        )}
      </Section>
      <Section title="Brute-force blocks (this process)" icon={Ban}>
        {!d.bruteForce?.blocked?.length ? <p className="text-sm text-cs-dim">Nothing blocked right now.</p> : (
          <div className="overflow-x-auto"><table className="cs-table"><thead><tr><th>Scope</th><th>Key</th><th>Failures</th><th>Until</th><th></th></tr></thead><tbody>
            {d.bruteForce.blocked.map((b) => (
              <tr key={`${b.scope}:${b.key}`}><td className="font-mono text-xs">{b.scope}</td><td className="font-mono text-xs">{b.label}</td><td>{b.failures}</td><td>{fmt(b.blockedUntil)}</td>
                <td><button onClick={() => setConfirm({ kind: "unblock", scope: b.scope, key: b.key, label: b.label })} className="cs-btn-secondary text-xs">Unblock</button></td></tr>
            ))}
          </tbody></table></div>
        )}
        <p className="text-xs leading-relaxed text-cs-dim mt-2">Ladder: {(d.bruteForce?.steps || []).map((s) => `${s.failures}→${Math.round(s.blockMs / 60000)}m`).join(" · ")} · window {d.bruteForce?.windowSec}s. Redis-backed counters are shared across processes but listed only for this process.</p>
      </Section>
      <Section title="API keys (all servers)" icon={KeyRound}>
        <div className="overflow-x-auto"><table className="cs-table"><thead><tr><th>Prefix</th><th>Name</th><th>Server</th><th>Scopes</th><th>Used</th><th>Last use</th><th>Status</th><th></th></tr></thead><tbody>
          {(d.apiKeys?.items || []).slice(0, 100).map((k) => (
            <tr key={k.id}><td className="font-mono text-xs">{k.keyPrefix}…</td><td>{k.name}</td><td className="font-mono text-[11px]">{k.serverId}</td><td className="text-xs">{(k.scopes || []).join(", ")}</td><td>{k.requestCount}</td><td className="text-xs">{ago(k.lastUsedAt)}</td>
              <td>{k.revokedAt ? <span className="text-cs-dim">revoked</span> : k.expiresAt && new Date(k.expiresAt) < new Date() ? <span className="text-warning">expired</span> : <span className="text-success">active</span>}</td>
              <td>{!k.revokedAt && <button onClick={() => setConfirm({ kind: "revoke", id: k.id, label: `${k.keyPrefix}… (${k.name})` })} className="text-danger text-xs flex items-center gap-1"><Trash2 className="w-3 h-3" /> Revoke</button>}</td></tr>
          ))}
        </tbody></table></div>
      </Section>
      <Section title="Security events — last 7 days" icon={AlertTriangle}>
        {!d.events?.length ? <p className="text-sm text-cs-dim">No security events.</p> : (
          <ul className="space-y-1 text-sm">
            {d.events.map((e) => <li key={e.id} className="flex gap-3"><span className="text-[11px] tabular-nums text-cs-dim w-36 flex-shrink-0">{fmt(e.createdAt)}</span><span className="font-mono text-xs text-cs-cyan">{e.action}</span><span className="text-cs-muted truncate">{e.actor?.username || e.actorTag || "—"} → {e.targetId}</span></li>)}
          </ul>
        )}
      </Section>
      <ConfirmDialog open={!!confirm} title={confirm?.kind === "unblock" ? "Unblock?" : "Revoke API key?"}
        message={confirm?.kind === "unblock" ? `Remove the block for ${confirm?.label} (${confirm?.scope}). The attacker can retry immediately.` : `Revoke ${confirm?.label}. Integrations using it stop working now. This cannot be undone.`}
        confirmLabel={confirm?.kind === "unblock" ? "Unblock" : "Revoke"} destructive
        loading={unblockMut.isPending || revokeMut.isPending}
        onConfirm={() => { confirm.kind === "unblock" ? unblockMut.mutate({ scope: confirm.scope, key: confirm.key }) : revokeMut.mutate(confirm.id); setConfirm(null); }}
        onCancel={() => setConfirm(null)} />
    </div>
  );
}

// ═══ BILLING ══════════════════════════════════════════════════════════════════
export function BillingTab() {
  const qc = useQueryClient();
  const toast = useToast();
  const { data, isLoading, isError, error: loadError, refetch } = useQuery({ queryKey: ["admin-billing"], queryFn: getAdminBilling });
  const reconcile = useMutation({ mutationFn: adminReconcileBilling, onSuccess: (r) => { toast.success(`Reconciled: ${r.fetched ?? 0} active · granted ${r.granted ?? 0} · revoked ${r.revoked ?? 0}`); qc.invalidateQueries({ queryKey: ["admin-billing"] }); }, onError: (e) => toast.error(adminErr(e)) });
  if (isLoading) return <Loading />;
  if (isError) return <LoadError error={loadError} onRetry={refetch} />;
  const d = data || {};
  const cfg = d.config || {};
  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <Tile label="Provider" value={cfg.provider} ok={cfg.provider === "discord"} />
        <Tile label="Discord store" value={cfg.discord?.configured ? "configured" : "MISSING"} ok={!!cfg.discord?.configured} sub={cfg.discord?.storeUrl || "set DISCORD_CLIENT_ID + SKUs"} />
        <Tile label="Discord-billed servers" value={d.discord?.length ?? 0} sub={`last reconcile grant ${ago(d.lastReconcileGrantAt)}`} />
        <Tile label="Legacy Stripe" value={d.stripe?.length ?? 0} sub={`${d.agencies?.length ?? 0} agencies · ${d.graceServers ?? 0} in grace`} />
      </div>
      <Section title="Discord Premium Apps subscriptions" icon={CreditCard}
        right={<button onClick={() => reconcile.mutate()} disabled={reconcile.isPending} className="cs-btn-secondary text-xs flex items-center gap-1"><RefreshCw className={`w-3 h-3 ${reconcile.isPending ? "animate-spin" : ""}`} /> Reconcile entitlements now</button>}>
        <div className="overflow-x-auto"><table className="cs-table"><thead><tr><th>Server</th><th>Plan</th><th>SKU</th><th>Subscription</th><th>Period end</th><th>Since</th></tr></thead><tbody>
          {!d.discord?.length && <tr><td colSpan={6} className="text-cs-dim">No Discord-billed servers yet.</td></tr>}
          {(d.discord || []).map((s) => (
            <tr key={s.id}><td>{s.name} <span className="font-mono text-[11px] text-cs-dim">{s.id}</span></td><td className="font-mono text-xs">{s.plan}</td><td className="font-mono text-[11px]">{s.discordSkuId}</td>
              <td className={s.statusLabel === "ending" ? "text-warning" : s.statusLabel === "inactive" ? "text-danger" : "text-success"}>{s.statusLabel || "—"}</td>
              <td className="text-xs">{fmt(s.discordCurrentPeriodEnd)}</td><td className="text-xs">{fmt(s.premiumSince)}</td></tr>
          ))}
        </tbody></table></div>
        <p className="text-xs leading-relaxed text-cs-dim mt-2">Status is a label only (0 active · 1 inactive · 2 ending per Discord docs). Access comes from entitlements; reconcile runs every 6 h and on demand.</p>
      </Section>
      <Section title="Legacy Stripe subscriptions" icon={CreditCard}>
        <div className="overflow-x-auto"><table className="cs-table"><thead><tr><th>Server</th><th>Plan</th><th>Interval</th><th>Stripe status</th><th>Grace until</th><th>Past due since</th></tr></thead><tbody>
          {!d.stripe?.length && <tr><td colSpan={6} className="text-cs-dim">None — Stripe is legacy only.</td></tr>}
          {(d.stripe || []).map((s) => (
            <tr key={s.id}><td>{s.name} <span className="font-mono text-[11px] text-cs-dim">{s.id}</span></td><td className="font-mono text-xs">{s.plan}{s.gracePlan ? ` (grace: ${s.gracePlan})` : ""}</td><td>{s.billingInterval || "—"}</td><td className="font-mono text-xs">{s.stripeStatus || "—"}</td><td className="text-xs">{fmt(s.accessUntil)}</td><td className="text-xs">{fmt(s.pastDueSince)}</td></tr>
          ))}
        </tbody></table></div>
      </Section>
    </div>
  );
}

// ═══ FLEET ════════════════════════════════════════════════════════════════════
export function FleetTab() {
  const qc = useQueryClient();
  const toast = useToast();
  const { data, isLoading, isError, error: loadError, refetch } = useQuery({ queryKey: ["admin-fleet"], queryFn: getAdminFleet, refetchInterval: 30000 });
  const reconcile = useMutation({ mutationFn: adminReconcileFleet, onSuccess: (r) => { toast.success(`Fleet reconciled: ${JSON.stringify(r)}`); qc.invalidateQueries({ queryKey: ["admin-fleet"] }); }, onError: (e) => toast.error(adminErr(e)) });
  if (isLoading) return <Loading />;
  if (isError) return <LoadError error={loadError} onRetry={refetch} />;
  const d = data || {};
  const bb = d.bot?.brandBots || {};
  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <Tile label="Main bot" value={d.bot?.gateway || "DOWN"} ok={d.bot?.gateway === "connected"} sub={d.bot?.uptime ? `up ${Math.floor(d.bot.uptime / 3600)} h` : d.bot?.error} />
        <Tile label="Brand bots running" value={`${bb.ready ?? 0}/${bb.total ?? 0}`} ok={bb.down === 0} sub={bb.down ? `${bb.down} down — check customer tokens` : "all ready"} />
        <Tile label="Servers with token" value={d.withToken?.length ?? 0} sub="candidates for a brand bot" />
        <Tile label="Entitled now" value={(d.withToken || []).filter((s) => s.plan === "whitelabel" || (s.grantPlan === "whitelabel" && s.grantUntil && new Date(s.grantUntil) > Date.now())).length} sub="white-label plan or free grant" />
      </div>
      <Section title="White-label fleet" icon={Bot}
        right={<button onClick={() => reconcile.mutate()} disabled={reconcile.isPending} className="cs-btn-secondary text-xs flex items-center gap-1"><RefreshCw className={`w-3 h-3 ${reconcile.isPending ? "animate-spin" : ""}`} /> Reconcile brand bots now</button>}>
        <FleetBots />
        <p className="text-xs leading-relaxed text-cs-dim mt-2">Reconcile converges running brand bots to the entitled set (the bot fails closed when the backend is unreachable — it never shuts live clients down on a network error). Pause keeps the token but stops the bot until you resume it — reconcile will not restart a paused bot.</p>
      </Section>
    </div>
  );
}

// v51 — white-label ботовете: жив статус от бота + пауза/рестарт/брандиране/токен.
function FleetBots() {
  const qc = useQueryClient();
  const toast = useToast();
  const [branding, setBranding] = useState(null);   // { id, name, customBotName, customBotAvatar }
  const [removing, setRemoving] = useState(null);   // server
  const [reason, setReason] = useState("");
  const { data, isLoading, isError, error, refetch } = useQuery({ queryKey: ["admin-fleet-bots"], queryFn: getAdminFleetBots, refetchInterval: 30000 });
  const refresh = () => { qc.invalidateQueries({ queryKey: ["admin-fleet-bots"] }); qc.invalidateQueries({ queryKey: ["admin-fleet"] }); };
  const act = useMutation({
    mutationFn: ({ id, action }) => adminFleetAction(id, action),
    onSuccess: (r) => { r.botError ? toast.error(`Saved, but the bot did not confirm: ${r.botError}`) : toast.success({ pause: "Bot paused.", resume: "Bot resumed.", restart: "Bot restarted." }[r.action] || "Done."); refresh(); },
    onError: (e) => toast.error(adminErr(e)),
  });
  const brand = useMutation({
    mutationFn: ({ id, body }) => adminFleetBranding(id, body),
    onSuccess: (r) => { r.botError ? toast.error(`Saved, but the bot did not apply it: ${r.botError}`) : toast.success("Branding saved."); setBranding(null); refresh(); },
    onError: (e) => toast.error(adminErr(e)),
  });
  const remove = useMutation({
    mutationFn: ({ id, why }) => adminFleetRemoveToken(id, why),
    onSuccess: () => { toast.success("Token removed — the brand bot is shutting down."); setRemoving(null); setReason(""); refresh(); },
    onError: (e) => toast.error(adminErr(e)),
  });
  if (isLoading) return <div className="h-24 animate-pulse bg-cs-panel/40" role="status"><span className="sr-only">Loading…</span></div>;
  if (isError) return <LoadError error={error} onRetry={refetch} />;
  const bots = data?.bots || [];
  return (
    <>
      {!data?.botReachable && <p className="text-xs text-warning mb-3" role="alert">The bot process did not answer ({data?.botError || "unreachable"}) — live status is unknown; actions are saved and apply when it is back.</p>}
      <div className="overflow-x-auto"><table className="cs-table"><thead><tr><th>Server</th><th>Bot</th><th>Status</th><th>Plan</th><th>Grace until</th><th className="text-right">Actions</th></tr></thead><tbody>
        {!bots.length && <tr><td colSpan={6} className="text-cs-dim">No server has uploaded a custom bot token.</td></tr>}
        {bots.map((b) => {
          const state = b.customBotPausedAt ? "paused" : b.live?.ready ? "online" : b.live ? "connecting" : "offline";
          const cls = { paused: "cs-badge-muted", online: "cs-badge-success", connecting: "cs-badge", offline: "cs-badge-danger" }[state];
          const busy = act.isPending && act.variables?.id === b.id;
          return (
            <tr key={b.id}>
              <td className="min-w-[10rem]">{b.name} <div className="font-mono text-[11px] text-cs-dim">{b.id}</div></td>
              <td className="min-w-[9rem]">{b.customBotName || b.live?.tag || "—"}{b.live?.ping != null && <div className="text-[11px] tabular-nums text-cs-dim">{b.live.ping} ms</div>}</td>
              <td><span className={cls}>{state}</span>{b.customBotPausedAt && <div className="text-[11px] tabular-nums text-cs-dim">since {fmt(b.customBotPausedAt)}</div>}</td>
              <td className="font-mono text-xs">{b.plan}{b.grantPlan && b.grantUntil && new Date(b.grantUntil) > Date.now() ? " · grant" : ""}</td>
              <td className="text-xs">{fmt(b.accessUntil)}</td>
              <td className="text-right whitespace-nowrap">
                {b.customBotPausedAt
                  ? <button type="button" className="cs-btn-secondary cs-btn-sm" disabled={busy} onClick={() => act.mutate({ id: b.id, action: "resume" })}>Resume</button>
                  : <>
                      <button type="button" className="cs-btn-ghost cs-btn-sm" disabled={busy} onClick={() => act.mutate({ id: b.id, action: "restart" })}>Restart</button>
                      <button type="button" className="cs-btn-ghost cs-btn-sm" disabled={busy} onClick={() => act.mutate({ id: b.id, action: "pause" })}>Pause</button>
                    </>}
                <button type="button" className="cs-btn-ghost cs-btn-sm" onClick={() => setBranding({ id: b.id, server: b.name, name: b.customBotName || "", avatarUrl: b.customBotAvatar || "" })}>Branding</button>
                <button type="button" className="cs-btn-ghost cs-btn-sm text-danger" aria-label={`Remove bot token for ${b.name}`} onClick={() => setRemoving(b)}><Trash2 className="w-3.5 h-3.5" aria-hidden="true" /></button>
              </td>
            </tr>
          );
        })}
      </tbody></table></div>

      {branding && (
        <Modal open onClose={() => { setBranding(null); brand.reset(); }} title={`Branding — ${branding.server}`} maxWidth="max-w-lg">
          <form onSubmit={(e) => { e.preventDefault(); brand.mutate({ id: branding.id, body: { name: branding.name.trim() || null, avatarUrl: branding.avatarUrl.trim() || null } }); }} className="space-y-4">
            <div>
              <label className="cs-label" htmlFor="wl-name">Bot name</label>
              <input id="wl-name" className="cs-input" maxLength={32} value={branding.name} onChange={(e) => setBranding({ ...branding, name: e.target.value })} placeholder="2–32 characters (empty = keep Discord's)" />
            </div>
            <div>
              <label className="cs-label" htmlFor="wl-avatar">Avatar URL (https)</label>
              <input id="wl-avatar" className="cs-input font-mono text-xs" type="url" value={branding.avatarUrl} onChange={(e) => setBranding({ ...branding, avatarUrl: e.target.value })} placeholder="https://…" />
              <p className="text-xs text-cs-dim mt-1">Discord allows about two avatar changes per hour; the bot restarts to apply it.</p>
            </div>
            {brand.isError && <p className="text-xs text-danger" role="alert">{adminErr(brand.error)}</p>}
            <div className="flex justify-end gap-3 pt-2 border-t border-cs-border">
              <button type="button" className="cs-btn-ghost" onClick={() => { setBranding(null); brand.reset(); }}>Cancel</button>
              <button type="submit" className="cs-btn-primary" disabled={brand.isPending}>{brand.isPending ? "Saving…" : "Save branding"}</button>
            </div>
          </form>
        </Modal>
      )}

      {removing && (
        <Modal open onClose={() => { setRemoving(null); setReason(""); remove.reset(); }} title={`Remove bot token — ${removing.name}`} maxWidth="max-w-md">
          <p className="text-sm text-cs-muted mb-4">The encrypted token is deleted and the brand bot shuts down. The customer has to paste a new token to bring it back. Main Owner only.</p>
          <label className="cs-label" htmlFor="wl-reason">Reason (kept in the audit log)</label>
          <input id="wl-reason" className="cs-input" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. token leaked, abuse report #…" />
          {remove.isError && <p className="text-xs text-danger mt-2" role="alert">{adminErr(remove.error)}</p>}
          <div className="flex justify-end gap-3 mt-6 pt-4 border-t border-cs-border">
            <button type="button" className="cs-btn-ghost" onClick={() => { setRemoving(null); setReason(""); remove.reset(); }}>Cancel</button>
            <button type="button" className="cs-btn-danger" disabled={remove.isPending || reason.trim().length < 3} onClick={() => remove.mutate({ id: removing.id, why: reason.trim() })}>{remove.isPending ? "Removing…" : "Remove token"}</button>
          </div>
        </Modal>
      )}
    </>
  );
}

// ═══ COMPLIANCE / DSR ═════════════════════════════════════════════════════════
export function ComplianceTab() {
  const qc = useQueryClient();
  const toast = useToast();
  const [lookupId, setLookupId] = useState("");
  const [activeId, setActiveId] = useState(null);
  const [scope, setScope] = useState("identity");
  const [note, setNote] = useState("");
  const [confirm, setConfirm] = useState(false);
  const { data: requests, isLoading: requestsLoading, isLoadingError: requestsFailed, error: requestsError, refetch: refetchRequests } = useQuery({ queryKey: ["admin-dsr-requests"], queryFn: getDsrRequests });
  const { data: summary, isFetching, error } = useQuery({ queryKey: ["admin-dsr", activeId], queryFn: () => getDsrSummary(activeId), enabled: !!activeId });
  const erase = useMutation({
    mutationFn: () => dsrErase(activeId, { scope, note: note || undefined, confirm: true }),
    onSuccess: (r) => { toast.success(`Erased (${r.scope}): ${Object.entries(r.counts).map(([k, v]) => `${k} ${v}`).join(" · ")}${r.subscriptions?.servers === 0 ? "" : r.subscriptions?.servers > 0 ? ` · ${r.subscriptions.servers} server(s) still on a paid plan` : " · paid plans not checked"}`); qc.invalidateQueries({ queryKey: ["admin-dsr", activeId] }); qc.invalidateQueries({ queryKey: ["admin-dsr-requests"] }); },
    onError: (e) => toast.error(e?.response?.data?.error || adminErr(e)),
  });
  const c = summary?.counts || {};
  return (
    <div className="space-y-6">
      <Section title="Data subject request — look up a Discord user" icon={Search}>
        <form onSubmit={(e) => { e.preventDefault(); if (/^\d{5,25}$/.test(lookupId.trim())) setActiveId(lookupId.trim()); else toast.error("Enter a numeric Discord user id."); }} className="flex flex-wrap gap-2">
          <input className="cs-input !w-72 font-mono" value={lookupId} onChange={(e) => setLookupId(e.target.value)} placeholder="Discord user id (snowflake)" inputMode="numeric" />
          <button type="submit" className="cs-btn-primary">Look up</button>
        </form>
        <p className="text-xs leading-relaxed text-cs-dim mt-2">Discord Developer Terms §5(b): delete API Data promptly when the user asks. Users can also self-serve with <code>/privacy delete</code> in Discord (identity or full) or the dashboard Privacy settings (identity).</p>
        {error && <p role="alert" className="text-danger text-sm mt-3">{adminErr(error)}</p>}
        {activeId && summary && (
          <div className="mt-4 space-y-4">
            <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
              <Tile label="Dashboard account" value={summary.registered ? "yes" : "no"} sub={summary.user ? `${summary.user.username} · ${summary.user.globalRole}${summary.user.hasEmail ? " · email on file" : ""}` : ""} />
              <Tile label="Tickets / messages" value={`${c.tickets ?? 0} / ${c.messages ?? 0}`} />
              <Tile label="Applications" value={c.applications ?? 0} />
              <Tile label="Role snapshots" value={c.roleSnapshots ?? 0} sub={`${c.tempRoles ?? 0} temporary roles · ${c.verificationAttempts ?? 0} verification attempts`} />
              <Tile label="Sessions / API keys" value={`${c.sessions ?? 0} / ${c.apiKeys ?? 0}`} sub={`${c.memberships ?? 0} memberships · ${c.ownedServers ?? 0} owned servers`} />
            </div>
            <div className="cs-card bg-cs-bg space-y-3">
              <div className="flex flex-wrap gap-4 items-end">
                <label className="block"><span className="cs-label">Scope</span>
                  <select className="cs-input !w-56" value={scope} onChange={(e) => setScope(e.target.value)}>
                    <option value="identity">identity — anonymise identifiers</option>
                    <option value="full">full — also erase message text & answers</option>
                  </select></label>
                <label className="block flex-1 min-w-[16rem]"><span className="cs-label">Request reference (audit note)</span>
                  <input className="cs-input" value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} placeholder="e.g. email of 2026-09-13, ticket #42" /></label>
                <button type="button" onClick={() => setConfirm(true)} className="cs-btn-danger-solid flex items-center gap-2" disabled={erase.isPending || (summary.user && ["MAIN_OWNER", "SUPER_USER", "SUPPORT_STAFF"].includes(summary.user.globalRole))}>
                  <Trash2 className="w-4 h-4" /> Erase data
                </button>
              </div>
              <p className="text-xs text-cs-dim">identity: profile, message author signature, sessions (OAuth and dashboard login), role snapshots, temporary roles, verification attempts, memberships, game data, poll votes, giveaway entries; revokes the user's API keys. full: additionally replaces the user's ticket message text and application answers with “[erased]” — the server operator loses that text. Staff accounts are refused. An active paid subscription is not cancelled: the user cancels it in Discord, and a white-label bot on a server they own stops. Every erasure is audited as DSR_ERASED with your note.</p>
            </div>
          </div>
        )}
        {activeId && isFetching && !summary && <p className="text-sm text-cs-dim mt-3">Loading…</p>}
      </Section>
      <Section title="Data subject request log" icon={FileText}>
        {requestsLoading ? <Loading /> : requestsFailed ? <LoadError error={requestsError} onRetry={refetchRequests} /> : !requests?.requests?.length ? <p className="text-sm text-cs-dim">No requests recorded yet.</p> : (
          <div className="overflow-x-auto"><table className="cs-table"><thead><tr><th>When</th><th>Action</th><th>Subject</th><th>By</th><th>Details</th></tr></thead><tbody>
            {requests.requests.map((r) => <tr key={r.id}><td className="text-xs">{fmt(r.createdAt)}</td><td className="font-mono text-xs">{r.action}</td><td className="font-mono text-[11px]">{r.targetId}</td><td className="text-xs">{r.actor?.username || r.actorTag || "—"}</td><td className="font-mono text-[11px] text-cs-dim">{r.metadata ? `${r.metadata.scope || ""} ${r.metadata.via || ""} ${r.metadata.note || ""}`.trim() : ""}</td></tr>)}
          </tbody></table></div>
        )}
      </Section>
      <ConfirmDialog open={confirm} title={`Erase data for ${activeId}?`} message={`Scope: ${scope}. This cannot be undone. A fresh second-factor confirmation (≤10 min) is required.`} confirmLabel="Erase" destructive loading={erase.isPending}
        onConfirm={() => { setConfirm(false); erase.mutate(); }} onCancel={() => setConfirm(false)} />
    </div>
  );
}

// ═══ SERVER SEASON (v50) ══════════════════════════════════════════════════════
// Сезоните са глобални: кодът, името, датите и кои спътници са сезонни се
// управляват оттук (базата), не от кода. Смяната засяга ВСИЧКИ сървъри.
// Полетата са обявени като UTC — utils/utcDateInput.js (тестван) ги чете и пише като UTC.
const toLocalInput = toUtcInput;
const fromLocalInput = fromUtcInput;
const RARITY_ORDER = ["legendary", "epic", "rare", "uncommon", "common"];

function SeasonForm({ initial, catalog, onSubmit, pending, submitLabel, withCode }) {
  const [form, setForm] = useState(() => ({
    code: initial?.code || "", name: initial?.name || "", startsAt: toLocalInput(initial?.startsAt), endsAt: toLocalInput(initial?.endsAt),
    companionIds: [...(initial?.companionIds || [])],
  }));
  const toggle = (id) => setForm((f) => ({ ...f, companionIds: f.companionIds.includes(id) ? f.companionIds.filter((x) => x !== id) : [...f.companionIds, id] }));
  const groups = RARITY_ORDER.map((r) => ({ r, items: catalog.filter((c) => c.rarity === r) })).filter((g) => g.items.length);
  return (
    <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); onSubmit({ ...(withCode ? { code: form.code.trim().toUpperCase() } : {}), name: form.name.trim(), startsAt: fromLocalInput(form.startsAt), endsAt: fromLocalInput(form.endsAt), companionIds: form.companionIds }); }}>
      <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
        {withCode && <label className="block"><span className="cs-label">Code</span><input className="cs-input font-mono" value={form.code} onChange={(e) => setForm((f) => ({ ...f, code: e.target.value }))} placeholder="S2" maxLength={16} required /></label>}
        <label className={`block ${withCode ? "" : "md:col-span-2"}`}><span className="cs-label">Name</span><input className="cs-input" value={form.name} onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))} maxLength={80} required /></label>
        <label className="block"><span className="cs-label">Starts (UTC)</span><input className="cs-input" type="datetime-local" value={form.startsAt} onChange={(e) => setForm((f) => ({ ...f, startsAt: e.target.value }))} required /></label>
        <label className="block"><span className="cs-label">Ends (UTC)</span><input className="cs-input" type="datetime-local" value={form.endsAt} onChange={(e) => setForm((f) => ({ ...f, endsAt: e.target.value }))} required /></label>
      </div>
      <div>
        <div className="cs-label mb-1">Seasonal companions — {form.companionIds.length} selected (they spawn only while the season is active and leave when it ends)</div>
        {groups.map((g) => (
          <div key={g.r} className="mb-2">
            <div className="text-xs text-cs-dim mb-1">{g.items[0].rarityEmoji} {g.r}</div>
            <div className="flex flex-wrap gap-2">
              {g.items.map((c) => {
                const on = form.companionIds.includes(c.id);
                return (
                  <button type="button" key={c.id} onClick={() => toggle(c.id)} aria-pressed={on}
                    className={`flex items-center gap-2 px-2 py-1 rounded border text-xs transition-colors ${on ? "border-cs-cyan text-cs-cyan" : "border-cs-border text-cs-muted hover:text-cs-text"}`}>
                    <img src={c.imageUrl.replace(/^https?:\/\/[^/]+/, "")} alt="" width={24} height={24} loading="lazy" className="w-6 h-6 rounded" />
                    {c.name}
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </div>
      <div className="flex justify-end"><button type="submit" className="cs-btn-primary" disabled={pending}>{submitLabel}</button></div>
    </form>
  );
}

export function SeasonTab() {
  const qc = useQueryClient();
  const toast = useToast();
  const [creating, setCreating] = useState(false);
  const { data, isLoading, isError, error: loadError, refetch } = useQuery({ queryKey: ["admin-game-season"], queryFn: getAdminGameSeason });
  const refresh = () => qc.invalidateQueries({ queryKey: ["admin-game-season"] });
  const update = useMutation({ mutationFn: ({ code, body }) => updateAdminGameSeason(code, body), onSuccess: () => { toast.success("Season updated — the bot picks it up within a minute."); refresh(); }, onError: (e) => toast.error(adminErr(e)) });
  const create = useMutation({ mutationFn: createAdminGameSeason, onSuccess: (s) => { toast.success(`Season ${s.code} created.`); setCreating(false); refresh(); }, onError: (e) => toast.error(adminErr(e)) });
  const [confirmDelete, setConfirmDelete] = useState(null);
  const remove = useMutation({ mutationFn: deleteAdminGameSeason, onSuccess: () => { toast.success(`Season ${confirmDelete} deleted.`); setConfirmDelete(null); refresh(); }, onError: (e) => toast.error(adminErr(e)) });
  if (isLoading) return <Loading />;
  if (isError) return <LoadError error={loadError} onRetry={refetch} />;
  const d = data || { seasons: [], catalog: [] };
  const cur = d.current;
  const status = !cur ? "none" : cur.ended ? "ended" : cur.active ? "active" : "upcoming";
  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <Tile label="Current season" value={cur ? cur.code : "—"} sub={cur?.name} ok={status === "active"} />
        <Tile label="Status" value={status} ok={status === "active" ? true : status === "ended" ? false : undefined} sub={cur ? `${fmt(cur.startsAt)} → ${fmt(cur.endsAt)}` : "no season row yet"} />
        <Tile label="Seasonal companions" value={cur?.companionIds?.length ?? 0} sub="spawn only while active" />
        <Tile label="Seasons on record" value={d.seasons.length} sub="newest by start date becomes current" />
      </div>
      {status === "ended" && <p className="text-xs text-warning">The current season has ended: seasonal companions no longer spawn and the daily job resets season XP once per server. Create the next season below.</p>}
      <Section title={`Edit ${cur ? cur.code : "season"}`} icon={Sparkles}
        right={<button type="button" onClick={() => setCreating((v) => !v)} className="cs-btn-secondary text-xs flex items-center gap-1"><Plus className="w-3 h-3" /> New season</button>}>
        {cur ? (
          <SeasonForm key={cur.code} initial={cur} catalog={d.catalog} pending={update.isPending} submitLabel="Save season" onSubmit={(body) => update.mutate({ code: cur.code, body })} />
        ) : <p className="text-cs-dim">No season yet — create one.</p>}
        <p className="text-xs leading-relaxed text-cs-dim mt-3">Requires Main Owner + a fresh second factor. Changes apply to every server: spawns read the season from the database (cached 60 s). Levels, sparks and caught companions are never touched by a season change.</p>
      </Section>
      {creating && (
        <Section title="New season" icon={Plus}>
          <SeasonForm initial={{ companionIds: [] }} catalog={d.catalog} withCode pending={create.isPending} submitLabel="Create season" onSubmit={(body) => create.mutate(body)} />
          <p className="text-xs leading-relaxed text-cs-dim mt-3">Becomes current once its start date is reached (a later start keeps the present season running until then). The previous season is closed by the nightly job when its end date passes.</p>
        </Section>
      )}
      <Section title="All seasons" icon={FileText}>
        <div className="overflow-x-auto"><table className="cs-table"><thead><tr><th>Code</th><th>Name</th><th>Starts</th><th>Ends</th><th>Seasonal</th><th>State</th><th className="text-right">Actions</th></tr></thead><tbody>
          {!d.seasons.length && <tr><td colSpan={7} className="text-cs-dim">No seasons.</td></tr>}
          {d.seasons.map((s) => {
            const upcoming = !s.ended && !s.active;
            return (
              <tr key={s.code}><td className="font-mono">{s.code}</td><td className="min-w-[10rem]">{s.name}</td><td className="text-xs whitespace-nowrap">{fmt(s.startsAt)}</td><td className="text-xs whitespace-nowrap">{fmt(s.endsAt)}</td><td>{s.companionIds.length}</td><td><span className="cs-badge">{s.ended ? "ended" : s.active ? "active" : "upcoming"}</span></td>
                <td className="text-right">
                  {upcoming
                    ? <button type="button" className="cs-btn-ghost cs-btn-sm text-danger" onClick={() => setConfirmDelete(s.code)} aria-label={`Delete season ${s.code}`}><Trash2 className="w-3.5 h-3.5" aria-hidden="true" /></button>
                    : <span className="text-[11px] text-cs-dim" title="A started season has already shaped the servers — end it by changing its end date.">locked</span>}
                </td>
              </tr>
            );
          })}
        </tbody></table></div>
        <p className="text-xs leading-relaxed text-cs-dim mt-3">Only a season that has not started can be deleted. To end a running season early, set its end date.</p>
      </Section>
      {confirmDelete && (
        <ConfirmDialog
          open
          title={`Delete season ${confirmDelete}?`}
          message="It has not started yet, so no server has been affected. This cannot be undone."
          confirmLabel="Delete season"
          destructive
          loading={remove.isPending}
          onConfirm={() => remove.mutate(confirmDelete)}
          onCancel={() => { setConfirmDelete(null); remove.reset(); }}
        />
      )}
    </div>
  );
}
