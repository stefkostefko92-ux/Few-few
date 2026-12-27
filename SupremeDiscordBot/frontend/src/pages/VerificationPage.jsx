// frontend/src/pages/VerificationPage.jsx
import { useState } from "react";
import { useParams } from "react-router-dom";
import DiscordChannelSelect, { RoleField } from "../components/DiscordPicker";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Plus, Trash2, Send, Pencil, ShieldCheck } from "../components/icons";
import {
  getVerificationPanels, createVerificationPanel, updateVerificationPanel,
  deleteVerificationPanel, spawnVerificationPanel,
} from "../api";
import BannerPicker from "../components/BannerPicker";
import Modal from "../components/Modal";
import ConfirmDialog from "../components/ConfirmDialog";
import EmptyState from "../components/EmptyState";
import EmojiPicker from "../components/EmojiPicker";
import { useT } from "../contexts/I18nContext";
import PageHeader from "../components/PageHeader";
import { useToast } from "../contexts/ToastContext";
import HelpTip from "../components/HelpTip";
import LoadFailed from "../components/LoadFailed";

// Етикетите са в речника: verify.type.* · verify.diff.* · ui.style.*; обясненията — help.verify.*
const TYPES = ["BUTTON", "MATH", "REACTION"];
const DIFFICULTIES = ["EASY", "MEDIUM", "HARD"];
const BUTTON_STYLES = ["PRIMARY", "SECONDARY", "SUCCESS", "DANGER"];

// Заглавието, текстът и бутонът отиват направо в Discord — на езика на таблото.
const defaultForm = (t) => ({
  name: "",
  title: t("verify.default.title"),
  description: t("verify.default.description"),
  color: "#8fe600",
  imageUrl: "", // банерът в Discord (BannerPicker)
  type: "BUTTON",
  buttonLabel: t("verify.default.button"),
  buttonEmoji: "",
  buttonStyle: "SUCCESS",
  successMessage: "",
  failureMessage: "",
  mathDifficulty: "EASY",
  grantRoleIds: "",
  removeRoleIds: "",
  minAccountAgeDays: "",
  logChannelId: "",
  dmOnSuccess: false,
  dmSuccessMessage: "",
  maxAttempts: 5,
  cooldownMinutes: 10,
});

function panelToForm(p, t) {
  return {
    ...defaultForm(t),
    ...p,
    grantRoleIds: (p.grantRoleIds || []).join(","),
    removeRoleIds: (p.removeRoleIds || []).join(","),
    minAccountAgeDays: p.minAccountAgeDays ?? "",
    description: p.description || "",
    buttonEmoji: p.buttonEmoji || "",
    successMessage: p.successMessage || "",
    failureMessage: p.failureMessage || "",
    logChannelId: p.logChannelId || "",
    dmSuccessMessage: p.dmSuccessMessage || "",
    // null от базата не минава схемата (адрес или празно) — празно значи „без банер“.
    imageUrl: p.imageUrl || "",
    thumbnailUrl: p.thumbnailUrl || "",
  };
}

export default function VerificationPage() {
  const { serverId } = useParams();
  const { t } = useT();
  const qc = useQueryClient();
  const toast = useToast();
  // Сървърната грешка пред общия резервен текст — иначе истинската причина
  // (напр. „Math captcha requires Premium") се губи в „Action failed".
  const errText = (err) => err?.response?.data?.error || t("auto.actionFailed");
  const [editing, setEditing] = useState(null); // null | "new" | panelId
  const [form, setForm] = useState(() => defaultForm(t));
  const [spawnInputs, setSpawnInputs] = useState({});
  const [confirmState, setConfirmState] = useState(null);

  const { data: panels = [], isLoading, isLoadingError, refetch } = useQuery({
    queryKey: ["verification", serverId],
    queryFn: () => getVerificationPanels(serverId),
  });

  // Тези мутации нямаха onError ИЗОБЩО — провал (спазън в несъществуващ канал,
  // Premium гейт, бот без права) потъваше безследно и таблото се преструваше,
  // че всичко е наред (класът „лъжеща грешка", одит 10.08.2026).
  const createMut = useMutation({
    mutationFn: (data) => createVerificationPanel(serverId, data),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["verification", serverId] }); setEditing(null); },
    onError: (err) => toast.error(errText(err)),
  });
  const updateMut = useMutation({
    mutationFn: ({ panelId, data }) => updateVerificationPanel(serverId, panelId, data),
    onSuccess: (data) => {
      qc.invalidateQueries({ queryKey: ["verification", serverId] });
      setEditing(null);
      // botWarning = записът мина, но живото Discord съобщение НЕ се обнови.
      if (data?.botWarning) toast.error(data.botWarning);
    },
    onError: (err) => toast.error(errText(err)),
  });
  const deleteMut = useMutation({
    mutationFn: (panelId) => deleteVerificationPanel(serverId, panelId),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["verification", serverId] }),
    onError: (err) => toast.error(errText(err)),
  });
  const spawnMut = useMutation({
    mutationFn: ({ panelId, channelId }) => spawnVerificationPanel(serverId, panelId, channelId),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["verification", serverId] }),
    onError: (err) => toast.error(errText(err)),
  });

  const set = (key, val) => setForm((f) => ({ ...f, [key]: val }));
  const openNew = () => { setForm(defaultForm(t)); setEditing("new"); };
  const openEdit = (p) => { setForm(panelToForm(p, t)); setEditing(p.id); };

  const handleSubmit = (e) => {
    e.preventDefault();
    const csv = (s) => (s || "").split(",").map((x) => x.trim()).filter(Boolean);
    const payload = {
      ...form,
      grantRoleIds: csv(form.grantRoleIds),
      removeRoleIds: csv(form.removeRoleIds),
      minAccountAgeDays: form.minAccountAgeDays === "" ? null : Number(form.minAccountAgeDays),
      maxAttempts: Number(form.maxAttempts) || 5,
      cooldownMinutes: Number(form.cooldownMinutes) || 10,
      buttonEmoji: form.buttonEmoji || undefined,
      description: form.description || null,
      successMessage: form.successMessage || null,
      failureMessage: form.failureMessage || null,
      logChannelId: form.logChannelId || null,
      dmSuccessMessage: form.dmSuccessMessage || null,
    };
    if (editing === "new") createMut.mutate(payload);
    else updateMut.mutate({ panelId: editing, data: payload });
  };

  return (
    <div className="p-4 sm:p-6 lg:p-8 max-w-5xl">
      <PageHeader
        title={t("nav.verification")}
        subtitle={t("verify.intro")}
        actions={(
          <button onClick={openNew} className="cs-btn-primary cs-btn-sm flex items-center gap-2">
            <Plus className="w-4 h-4" aria-hidden="true" /> {t("panels.new")}
          </button>
        )}
      />

      {isLoading && <div className="cs-card h-32 animate-pulse" />}

      {isLoadingError && <LoadFailed onRetry={refetch} />}

      {!isLoading && !isLoadingError && panels.length === 0 && (
        <EmptyState
          icon={ShieldCheck}
          title={t("nav.verification")}
          description={t("verify.empty.body")}
          ctaLabel={t("verify.empty.cta")}
          onCtaClick={openNew}
        />
      )}

      <div className="space-y-3">
        {panels.map((p) => (
          <div key={p.id} className="cs-card flex items-center justify-between">
            <div className="flex-1">
              <div className="flex items-center gap-3">
                <span className="text-cs-text font-bold">{p.name}</span>
                <span className="cs-badge text-cs-cyan">{t(`verify.type.${p.type}`)}</span>
                {p.channelId && (
                  <span className="cs-badge text-success">{t("verify.posted")}</span>
                )}
              </div>
              <div className="text-xs text-cs-dim mt-1">
                {t("verify.stats", { ok: p.successCount, failed: p.failCount, roles: p.grantRoleIds?.length || 0 })}
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {!p.channelId && (
                <>
                  <div className="w-44">
                    <DiscordChannelSelect kind="text" value={spawnInputs[p.id] || ""}
                      onChange={(v) => setSpawnInputs((s) => ({ ...s, [p.id]: v }))} />
                  </div>
                  <button
                    onClick={() => spawnInputs[p.id] && spawnMut.mutate({ panelId: p.id, channelId: spawnInputs[p.id] })}
                    disabled={!spawnInputs[p.id] || spawnMut.isPending}
                    className="cs-btn-secondary p-2 disabled:opacity-40"
                    aria-label={t("verify.postToChannel")}
                    title={t("verify.postToChannel")}
                  >
                    <Send className="w-4 h-4" />
                  </button>
                  <HelpTip k="help.verify.post" />
                </>
              )}
              <button onClick={() => openEdit(p)} aria-label={t("verify.edit")} title={t("verify.edit")} className="text-cs-cyan hover:opacity-80 p-2">
                <Pencil className="w-4 h-4" />
              </button>
              <button
                onClick={() => setConfirmState({
                  title: t("verify.delete"),
                  message: t("verify.deleteConfirm", { name: p.name }),
                  onConfirm: () => { deleteMut.mutate(p.id); setConfirmState(null); },
                })}
                aria-label={t("verify.delete")}
                title={t("verify.delete")}
                className="text-danger hover:text-red-300 p-2"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            </div>
          </div>
        ))}
      </div>

      <Modal
        open={!!editing}
        onClose={() => setEditing(null)}
        title={editing === "new" ? t("verify.new") : t("verify.edit")}
        maxWidth="max-w-2xl"
      >
          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="block">
                <span className="cs-label">{t("ui.nameInternal")}<HelpTip k="help.verify.name" /></span>
                <input className="cs-input" required value={form.name} onChange={(e) => set("name", e.target.value)} />
              </label>
              <label className="block">
                <span className="cs-label flex flex-wrap items-center gap-2">
                  {t("ui.type")}<HelpTip k="help.verify.type" />
                </span>
                <select className="cs-select" value={form.type} onChange={(e) => set("type", e.target.value)}>
                  {TYPES.map((v) => (
                    <option key={v} value={v}>{t(`verify.type.${v}`)}</option>
                  ))}
                </select>
              </label>
            </div>

            <label className="block">
              <span className="cs-label">{t("ui.embedTitle")}<HelpTip k="help.verify.title" /></span>
              <input className="cs-input" required value={form.title} onChange={(e) => set("title", e.target.value)} />
            </label>
            <label className="block">
              <span className="cs-label">{t("ui.embedDescription")}<HelpTip k="help.verify.description" /></span>
              <textarea className="cs-textarea" rows={2} value={form.description} onChange={(e) => set("description", e.target.value)} />
            </label>
            <BannerPicker idPrefix="verify-banner" value={form.imageUrl} onChange={(v) => set("imageUrl", v)} />

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <label className="block">
                <span className="cs-label">{t("ui.color")}<HelpTip k="help.verify.color" /></span>
                <input type="color" className="cs-input h-10" value={form.color} onChange={(e) => set("color", e.target.value)} />
              </label>
              <label className="block">
                <span className="cs-label">{t("ui.buttonLabel")}<HelpTip k="help.verify.buttonLabel" /></span>
                <input className="cs-input" value={form.buttonLabel} onChange={(e) => set("buttonLabel", e.target.value)} />
              </label>
              {/* buttonEmoji живееше в state-а и се пращаше към API-то, но нямаше
                  НИКАКЪВ вход — полето беше недостижимо от дашборда. */}
              <label className="block">
                <span className="cs-label">{t("verify.buttonEmoji")}<HelpTip k="help.verify.buttonEmoji" /></span>
                <div className="flex items-center gap-2">
                  <input className="cs-input w-24" value={form.buttonEmoji}
                    onChange={(e) => set("buttonEmoji", e.target.value)}
                    placeholder={t("panels.ph.emoji")} />
                  <EmojiPicker
                    buttonLabel={t("emoji.pickForButton")}
                    onSelect={(e) => set("buttonEmoji", e)}
                  />
                </div>
              </label>
              <label className="block">
                <span className="cs-label">{t("ui.buttonStyle")}<HelpTip k="help.verify.buttonStyle" /></span>
                <select className="cs-select" value={form.buttonStyle} onChange={(e) => set("buttonStyle", e.target.value)}>
                  {BUTTON_STYLES.map((s) => <option key={s} value={s}>{t(`ui.style.${s}`)}</option>)}
                </select>
              </label>
            </div>

            {form.type === "MATH" && (
              <label className="block">
                <span className="cs-label">{t("ui.mathDifficulty")}<HelpTip k="help.verify.mathDifficulty" /></span>
                <select className="cs-select" value={form.mathDifficulty} onChange={(e) => set("mathDifficulty", e.target.value)}>
                  {DIFFICULTIES.map((d) => <option key={d} value={d}>{t(`verify.diff.${d}`)}</option>)}
                </select>
              </label>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <RoleField label={t("ui.rolesOnVerify")} help="help.verify.grantRoles" multi value={form.grantRoleIds} onChange={(v) => set("grantRoleIds", v)} />
              <RoleField label={t("ui.rolesToRemove")} help="help.verify.removeRoles" multi value={form.removeRoleIds} onChange={(v) => set("removeRoleIds", v)} requireAssignable={false} />
            </div>

            <label className="block">
              <span className="cs-label">{t("ui.successMessage")}<HelpTip k="help.verify.success" /></span>
              <textarea className="cs-textarea" rows={2} value={form.successMessage} onChange={(e) => set("successMessage", e.target.value)} placeholder={t("ui.ph.verifySuccess")} />
            </label>
            <label className="block">
              <span className="cs-label">{t("ui.failureMsgMath")}<HelpTip k="help.verify.failure" /></span>
              <textarea className="cs-textarea" rows={2} value={form.failureMessage} onChange={(e) => set("failureMessage", e.target.value)} placeholder={t("ui.ph.verifyFailure")} />
            </label>

            <details className="cs-card !p-3 !bg-cs-panel">
              <summary className="cursor-pointer text-xs text-cs-cyan">{t("verify.sec.antiBot")}</summary>
              <div className="pt-3 space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <label className="block">
                    <span className="cs-label flex flex-wrap items-center gap-1.5">
                      {t("verify.minAccountAge")}<HelpTip k="help.verify.minAccountAge" />
                    </span>
                    <input
                      type="number" min={0} className="cs-input disabled:opacity-50 disabled:cursor-not-allowed"
                      value={form.minAccountAgeDays}

                      onChange={(e) => set("minAccountAgeDays", e.target.value)}
                      placeholder={t("verify.noCheck")}
                    />
                  </label>
                  <label className="block">
                    <span className="cs-label">{t("ui.maxAttempts")}<HelpTip k="help.verify.maxAttempts" /></span>
                    <input type="number" min={1} max={100} className="cs-input" value={form.maxAttempts} onChange={(e) => set("maxAttempts", e.target.value)} />
                  </label>
                  <label className="block">
                    <span className="cs-label">{t("ui.cooldownMin")}<HelpTip k="help.verify.cooldown" /></span>
                    <input type="number" min={1} className="cs-input" value={form.cooldownMinutes} onChange={(e) => set("cooldownMinutes", e.target.value)} />
                  </label>
                </div>
                <label className="block">
                  <span className="cs-label">{t("ui.logChannel")}<HelpTip k="help.verify.logChannel" /></span>
                  <DiscordChannelSelect kind="text" value={form.logChannelId} onChange={(v) => set("logChannelId", v)} />
                </label>
                <label className="flex flex-wrap items-center gap-2">
                  <input type="checkbox" checked={form.dmOnSuccess} onChange={(e) => set("dmOnSuccess", e.target.checked)} className="accent-cs-cyan" />
                  <span className="flex-1 min-w-0 text-sm text-cs-text">{t("verify.dmOnSuccess")}<HelpTip k="help.verify.dmOnSuccess" /></span>
                </label>
                {form.dmOnSuccess && (
                  <label className="block">
                    <span className="cs-label">{t("ui.dmMessage")}<HelpTip k="help.verify.dmMessage" /></span>
                    <textarea className="cs-textarea" rows={2} value={form.dmSuccessMessage} onChange={(e) => set("dmSuccessMessage", e.target.value)} />
                  </label>
                )}
              </div>
            </details>

            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setEditing(null)} className="cs-btn-secondary">{t("common.cancel")}</button>
              <button type="submit" className="cs-btn-primary" disabled={createMut.isPending || updateMut.isPending}>
                {editing === "new" ? t("common.createPanel") : t("common.saveChanges")}
              </button>
            </div>
          </form>
      </Modal>

      <ConfirmDialog
        open={!!confirmState}
        title={confirmState?.title}
        message={confirmState?.message}
        destructive
        confirmLabel={t("common.delete")}
        loading={deleteMut.isPending}
        onConfirm={() => { confirmState?.onConfirm(); }}
        onCancel={() => setConfirmState(null)}
      />
    </div>
  );
}
