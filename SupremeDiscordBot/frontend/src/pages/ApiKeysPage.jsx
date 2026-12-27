// frontend/src/pages/ApiKeysPage.jsx
import { useState } from "react";
import { useParams } from "react-router-dom";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Key, Plus, Trash2, Copy, Eye, CheckCircle2, AlertTriangle } from "../components/icons";
import { getApiKeys, createApiKey, revokeApiKey, getApiScopes } from "../api";
import { useT } from "../contexts/I18nContext";
import PageHeader from "../components/PageHeader";
import { useToast } from "../contexts/ToastContext";
import ConfirmDialog from "../components/ConfirmDialog";
import EmptyState from "../components/EmptyState";
import HelpTip from "../components/HelpTip";
import LoadFailed from "../components/LoadFailed";

// Литерални ключове: договорът helpEverywhere ги проверява на 8-те езика.
const SCOPE_HELP = {
  "server:read": "help.apikeys.scope.server",
  "tickets:read": "help.apikeys.scope.tickets",
  "forms:read": "help.apikeys.scope.forms",
  "applications:read": "help.apikeys.scope.applications",
  "panels:read": "help.apikeys.scope.panels",
  "polls:read": "help.apikeys.scope.polls",
  "giveaways:read": "help.apikeys.scope.giveaways",
  "analytics:read": "help.apikeys.scope.analytics",
};

export default function ApiKeysPage() {
  const { t, lang } = useT();
  const { serverId } = useParams();
  const qc = useQueryClient();
  const [creating, setCreating] = useState(false);
  const [newlyCreated, setNewlyCreated] = useState(null);
  const [form, setForm] = useState({ name: "", scopes: [], expiresInDays: "" });
  const [copied, setCopied] = useState(false);
  const [confirmRevoke, setConfirmRevoke] = useState(null);

  const { data: keys = [], isLoading, isLoadingError, refetch } = useQuery({ queryKey: ["apikeys", serverId], queryFn: () => getApiKeys(serverId) });
  const { data: scopes, isLoadingError: scopesFailed, refetch: refetchScopes } = useQuery({ queryKey: ["apikey-scopes"], queryFn: getApiScopes });

  // Провалите потъваха безследно (нямаше onError) — бутонът „изщракваше" и
  // нищо не се случваше (класът „лъжеща грешка", одит 10.08.2026).
  const toast = useToast();
  const mutErr = (err) => err?.response?.data?.error || t("auto.actionFailed");
  const createM = useMutation({
    mutationFn: (data) => createApiKey(serverId, data),
    onSuccess: (result) => {
      qc.invalidateQueries({ queryKey: ["apikeys", serverId] });
      setNewlyCreated(result);
      setCreating(false);
      setForm({ name: "", scopes: [], expiresInDays: "" });
    },
    onError: (err) => toast.error(mutErr(err)),
  });

  const revokeM = useMutation({
    mutationFn: (id) => revokeApiKey(serverId, id),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["apikeys", serverId] });
      setConfirmRevoke(null);
    },
    onError: (err) => { setConfirmRevoke(null); toast.error(mutErr(err)); },
  });

  const toggleScope = (scope) => {
    setForm((f) => ({
      ...f,
      scopes: f.scopes.includes(scope) ? f.scopes.filter((s) => s !== scope) : [...f.scopes, scope],
    }));
  };

  const copyKey = () => {
    navigator.clipboard.writeText(newlyCreated?.key || "");
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  return (
    <div className="p-4 sm:p-6 lg:p-8 max-w-4xl">
      <PageHeader
        title={t("nav.apikeys")}
        subtitle={(
          <>
            {t("apikeys.introLead")} <code className="text-cs-cyan break-all">{window.location.origin}/public/v1</code>.{" "}
            {t("apikeys.introOnce")}
          </>
        )}
        actions={(
          <button onClick={() => { setCreating(true); setNewlyCreated(null); }} className="cs-btn-primary cs-btn-sm flex items-center gap-2">
            <Plus className="w-4 h-4" aria-hidden="true" /> {t("apikeys.new")}
          </button>
        )}
      />

      {/* ═══ Newly created key reveal ═══ */}
      {newlyCreated && (
        <div className="cs-card mb-6 border-2 border-green-500/50 bg-green-500/10" role="status">
          <div className="flex items-start gap-3">
            <CheckCircle2 className="w-6 h-6 text-success flex-shrink-0" aria-hidden="true" />
            <div className="flex-1">
              <h2 className="text-cs-text font-bold">{t("apikeys.created", { name: newlyCreated.name })}</h2>
              <p className="text-xs text-warning mt-1 mb-3">
                ⚠️ {t("apikeys.onceWarning")}
              </p>
              <div className="flex items-center gap-2">
                <code className="flex-1 bg-cs-black border border-green-500/30 px-3 py-2 text-xs font-mono text-green-300 rounded break-all">
                  {newlyCreated.key}
                </code>
                <button onClick={copyKey} className="cs-btn-primary flex items-center gap-2" aria-label={t("apikeys.copyKey")}>
                  {copied ? <CheckCircle2 className="w-4 h-4" aria-hidden="true" /> : <Copy className="w-4 h-4" aria-hidden="true" />}
                  {copied ? t("common.copied") : t("common.copy")}
                </button>
              </div>
              <span role="status" className="sr-only">{copied ? t("apikeys.copiedSr") : ""}</span>
              <button onClick={() => setNewlyCreated(null)} className="text-xs text-cs-dim hover:text-white mt-3">
                {t("common.dismiss")}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ═══ Create form ═══ */}
      {creating && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            createM.mutate({
              name: form.name,
              scopes: form.scopes,
              expiresInDays: form.expiresInDays ? Number(form.expiresInDays) : undefined,
            });
          }}
          className="cs-card mb-6 space-y-4"
        >
          <label className="block">
            <span className="text-xs text-cs-muted block mb-1">{t("common.name")}<HelpTip k="help.apikeys.name" /></span>
            <input required className="cs-input" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })}
              placeholder={t("apikeys.ph.name")} />
          </label>

          <fieldset>
            <legend className="text-xs text-cs-muted block mb-2">{t("apikeys.scopes")}<HelpTip k="help.apikeys.scopes" /></legend>
            {scopesFailed && <LoadFailed card={false} onRetry={refetchScopes} />}
            <div className="grid grid-cols-2 md:grid-cols-3 gap-2">
              {(scopes?.scopes || []).map((s) => (
                <label key={s} className="flex flex-wrap items-center gap-2 text-sm text-cs-text">
                  <input type="checkbox" checked={form.scopes.includes(s)} onChange={() => toggleScope(s)} className="accent-cs-cyan" />
                  <code className="text-xs">{s}</code><HelpTip k={SCOPE_HELP[s]} />
                </label>
              ))}
            </div>
          </fieldset>

          <label className="block">
            <span className="text-xs text-cs-muted block mb-1">{t("apikeys.expiresIn")}<HelpTip k="help.apikeys.expires" /></span>
            <input type="number" min={1} max={3650} className="cs-input" value={form.expiresInDays}
              onChange={(e) => setForm({ ...form, expiresInDays: e.target.value })}
              placeholder={t("apikeys.ph.expiry")} />
          </label>

          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setCreating(false)} className="cs-btn-secondary">{t("common.cancel")}</button>
            <button type="submit" className="cs-btn-primary" disabled={createM.isPending || !form.name || !form.scopes.length}>
              {createM.isPending ? t("common.creating") : t("apikeys.create")}
            </button>
          </div>
        </form>
      )}

      {/* ═══ Keys list ═══ */}
      {isLoading && (
        <div className="cs-card h-20 animate-pulse" role="status">
          <span className="sr-only">{t("apikeys.loading")}</span>
        </div>
      )}
      {isLoadingError && <LoadFailed onRetry={refetch} />}
      {!isLoading && !isLoadingError && !keys.length && !creating && (
        <EmptyState
          icon={Key}
          title={t("apikeys.empty.title")}
          description={t("apikeys.empty.body")}
          ctaLabel={t("apikeys.empty.cta")}
          onCtaClick={() => setCreating(true)}
        />
      )}

      <div className="space-y-3">
        {keys.map((k) => (
          <div key={k.id} className="cs-card flex items-center justify-between">
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-cs-text font-bold">{k.name}</span>
                {k.expiresAt && new Date(k.expiresAt) < new Date()
                  ? <span className="cs-badge text-danger">{t("apikeys.expired")}</span>
                  : <span className="cs-badge text-success">{t("common.active")}</span>}
              </div>
              <code className="text-xs font-mono text-cs-dim">{k.keyPrefix}…</code>
              <div className="flex items-center gap-4 text-xs text-cs-muted mt-1 flex-wrap">
                <span>{t("apikeys.scopesList", { list: k.scopes.join(", ") })}</span>
                {k.lastUsedAt && <span>{t("apikeys.lastUsed", { date: new Date(k.lastUsedAt).toLocaleDateString(lang) })}</span>}
                {k.expiresAt && <span>{t("apikeys.expires", { date: new Date(k.expiresAt).toLocaleDateString(lang) })}</span>}
              </div>
            </div>
            <button
              onClick={() => setConfirmRevoke(k)}
              className="text-danger hover:text-red-300 p-2"
              aria-label={t("apikeys.revokeAria", { name: k.name })}
              title={t("apikeys.revoke")}
            >
              <Trash2 className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        ))}
      </div>

      {/* ═══ API docs teaser ═══ */}
      <div className="cs-card mt-8 bg-cs-surface">
        <h2 className="text-cs-text font-bold mb-2">{t("apikeys.quickStart")}</h2>
        <pre className="text-xs font-mono bg-cs-black p-3 rounded overflow-x-auto text-cs-cyan">{`curl ${window.location.origin}/public/v1/tickets \\
  -H "Authorization: Bearer bpk_live_..."`}</pre>
        <p className="text-xs text-cs-dim mt-2">{t("ui.hint.rateLimit")}</p>
      </div>

      <ConfirmDialog
        open={!!confirmRevoke}
        title={t("apikeys.revokeTitle")}
        message={confirmRevoke ? t("apikeys.revokeConfirm", { name: confirmRevoke.name }) : ""}
        confirmLabel={t("apikeys.revoke")}
        destructive
        loading={revokeM.isPending}
        onConfirm={() => confirmRevoke && revokeM.mutate(confirmRevoke.id)}
        onCancel={() => setConfirmRevoke(null)}
      />
    </div>
  );
}
