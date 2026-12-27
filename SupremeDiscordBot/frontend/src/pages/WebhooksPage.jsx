// frontend/src/pages/WebhooksPage.jsx
import { useState } from "react";
import { useParams } from "react-router-dom";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Plus, Trash2, Pencil, Webhook as WebhookIcon, CheckCircle2, XCircle } from "../components/icons";
import {
  getWebhooks, createWebhook, updateWebhook, deleteWebhook, getWebhookEvents,
} from "../api";
import Modal from "../components/Modal";
import ConfirmDialog from "../components/ConfirmDialog";
import EmptyState from "../components/EmptyState";
import { useT } from "../contexts/I18nContext";
import PageHeader from "../components/PageHeader";
import { PremiumLockCard } from "../components/PremiumBadge";
import { usePremium } from "../hooks/usePremium";
import { useToast } from "../contexts/ToastContext";
import HelpTip from "../components/HelpTip";
import LoadFailed from "../components/LoadFailed";

// Литерални ключове: договорът helpEverywhere ги проверява на 8-те езика.
const EVENT_HELP = {
  TICKET_OPEN: "help.webhooks.ev.TICKET_OPEN",
  TICKET_CLOSE: "help.webhooks.ev.TICKET_CLOSE",
  TICKET_REOPEN: "help.webhooks.ev.TICKET_REOPEN",
  TICKET_DELETE: "help.webhooks.ev.TICKET_DELETE",
  APPLICATION_SUBMITTED: "help.webhooks.ev.APPLICATION_SUBMITTED",
  APPLICATION_APPROVED: "help.webhooks.ev.APPLICATION_APPROVED",
  APPLICATION_DENIED: "help.webhooks.ev.APPLICATION_DENIED",
  GIVEAWAY_ENDED: "help.webhooks.ev.GIVEAWAY_ENDED",
  POLL_CLOSED: "help.webhooks.ev.POLL_CLOSED",
  VERIFICATION_SUCCESS: "help.webhooks.ev.VERIFICATION_SUCCESS",
  VERIFICATION_FAILURE: "help.webhooks.ev.VERIFICATION_FAILURE",
};

const defaultForm = () => ({
  name: "",
  url: "",
  secret: "",
  // Тайната НИКОГА не идва обратно от API-то (само `hasSecret`). „Промени" е
  // празно поле: празно при запис = запази старата; отметката = махни я.
  hasSecret: false,
  clearSecret: false,
  enabled: true,
  events: [],
});

export default function WebhooksPage() {
  const { t } = useT();
  const { serverId } = useParams();
  const { isPremium, isLoading: tierLoading } = usePremium();
  const qc = useQueryClient();
  const [editing, setEditing] = useState(null); // null | "new" | id
  const [form, setForm] = useState(defaultForm());
  const [confirmState, setConfirmState] = useState(null);
  const [formError, setFormError] = useState(null);

  const { data: hooks = [], isLoading, isError } = useQuery({
    queryKey: ["webhooks", serverId],
    queryFn: () => getWebhooks(serverId),
  });

  const { data: eventsData, isLoadingError: eventsFailed, refetch: refetchEvents } = useQuery({
    queryKey: ["webhook-events"],
    queryFn: getWebhookEvents,
  });
  const ALL_EVENTS = eventsData?.events || [];

  // Провалите потъваха безследно (нямаше onError) — модалът се затваряше или
  // висеше без обяснение (класът „лъжеща грешка", одит 10.08.2026). Формените
  // мутации показват грешката В модала (formError), delete — като toast.
  const toast = useToast();
  const mutErr = (err) => err?.response?.data?.error || t("auto.actionFailed");
  const createMut = useMutation({
    mutationFn: (data) => createWebhook(serverId, data),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["webhooks", serverId] }); setEditing(null); },
    onError: (err) => setFormError(mutErr(err)),
  });
  const updateMut = useMutation({
    mutationFn: ({ id, data }) => updateWebhook(serverId, id, data),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["webhooks", serverId] }); setEditing(null); },
    onError: (err) => setFormError(mutErr(err)),
  });
  const deleteMut = useMutation({
    mutationFn: (id) => deleteWebhook(serverId, id),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["webhooks", serverId] }),
    onError: (err) => toast.error(mutErr(err)),
  });

  const openNew = () => { setForm(defaultForm()); setFormError(null); setEditing("new"); };
  const openEdit = (h) => {
    setForm({
      // К9.2: адресът не се връща (само `urlPreview`) — полето започва празно;
      // празно при запис = сървърът пази стария.
      name: h.name, url: "",
      // API-то вече не връща тайната — само дали има такава.
      secret: "", hasSecret: Boolean(h.hasSecret), clearSecret: false,
      enabled: h.enabled, events: h.events || [],
    });
    setFormError(null);
    setEditing(h.id);
  };

  const toggleEvent = (ev) => {
    setForm((f) => ({
      ...f,
      events: f.events.includes(ev) ? f.events.filter((e) => e !== ev) : [...f.events, ev],
    }));
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    setFormError(null);
    if (form.events.length === 0) {
      setFormError(t("webhooks.selectEvent"));
      return;
    }
    let payload = {
      name: form.name,
      enabled: form.enabled,
      events: form.events,
    };
    // К9.2: нов адрес само ако е попълнен (при създаване полето е `required`).
    if (form.url.trim()) payload.url = form.url.trim();
    // Договор с API-то: липсващ ключ = не пипай · null = махни · низ = смени.
    // Досега празното поле пращаше `null` и при всяко редактиране на име или
    // събития тихо ТРИЕШЕ тайната — клиентът виждаше „запазено", а подписването
    // спираше. Сега празно значи „запази", а махането е изрично действие.
    if (form.clearSecret) payload.secret = null;
    else if (form.secret) payload.secret = form.secret;
    if (editing === "new") createMut.mutate(payload);
    else updateMut.mutate({ id: editing, data: payload });
  };

  return (
    <div className="p-4 sm:p-6 lg:p-8 max-w-5xl">
      <PageHeader
        title={t("webhooks.title")}
        subtitle={t("webhooks.subtitle")}
        actions={isPremium ? (
          <button onClick={openNew} className="cs-btn-primary cs-btn-sm flex items-center gap-2">
            <Plus className="w-4 h-4" aria-hidden="true" /> {t("webhooks.new")}
          </button>
        ) : null}
      />

      {/* Създаването и редакцията са Premium (бекендът отказва с 403). Старият
          раздел в „Автоматизация“ го казваше; тази страница показваше бутон,
          който на Free водеше до грешка. Съществуващите webhooks остават
          видими, за да могат да се изтрият след сваляне на плана. */}
      {!tierLoading && !isPremium && (
        <div className="mb-6"><PremiumLockCard feature={t("auto.wh.title")} description={t("auto.wh.desc")} /></div>
      )}

      {isLoading && <div className="cs-card h-32 animate-pulse" />}

      {!isLoading && isError && (
        <div role="alert" className="cs-card text-center py-12 text-danger">
          {t("webhooks.loadError")}
        </div>
      )}

      {!isLoading && !isError && hooks.length === 0 && isPremium && (
        <EmptyState
          icon={WebhookIcon}
          title={t("webhooks.emptyTitle")}
          description={t("webhooks.emptyBody")}
          ctaLabel={t("webhooks.emptyCta")}
          onCtaClick={openNew}
        />
      )}

      <div className="space-y-3">
        {hooks.map((h) => (
          <div key={h.id} className="cs-card flex items-center justify-between">
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-3 mb-1">
                <span className="text-cs-text font-bold truncate">{h.name}</span>
                {h.enabled
                  ? <span className="cs-badge text-success flex items-center gap-1"><CheckCircle2 className="w-3 h-3" /> {t("webhooks.active")}</span>
                  : <span className="cs-badge text-danger flex items-center gap-1"><XCircle className="w-3 h-3" /> {t("webhooks.disabled")}</span>}
                {h.lastStatus && (
                  <span className="cs-badge text-cs-dim font-mono text-xs">{h.lastStatus}</span>
                )}
              </div>
              <div className="text-xs text-cs-dim font-mono truncate">{h.urlPreview}</div>
              <div className="text-xs text-cs-dim mt-1">
                {t("webhooks.stats", { events: h.events.length, failures: h.failCount })}
                {h.lastDeliveryAt && ` · ${t("webhooks.last", { date: new Date(h.lastDeliveryAt).toLocaleString() })}`}
              </div>
            </div>
            <div className="flex items-center gap-2 ml-4">
              <button onClick={() => openEdit(h)} aria-label={t("webhooks.editAria", { name: h.name })} title={t("webhooks.editTip")} className="text-cs-cyan hover:opacity-80 p-2">
                <Pencil className="w-4 h-4" />
              </button>
              <button
                onClick={() => setConfirmState({
                  title: t("webhooks.deleteTitle"),
                  message: t("webhooks.deleteConfirm", { name: h.name }),
                  onConfirm: () => deleteMut.mutate(h.id),
                })}
                aria-label={t("webhooks.deleteAria", { name: h.name })}
                title={t("webhooks.deleteTip")}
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
        title={editing === "new" ? t("webhooks.newTitle") : t("webhooks.editTitle")}
        maxWidth="max-w-2xl"
      >
        <form onSubmit={handleSubmit} className="space-y-4">
          <label className="block">
            <span className="cs-label">{t("common.name")}<HelpTip k="help.webhooks.name" /></span>
            <input className="cs-input" required value={form.name}
              onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
              placeholder={t("webhooks.namePh")} />
          </label>

          <label className="block">
            <span className="cs-label">{t("webhooks.urlLabel")}<HelpTip k="help.webhooks.url" /></span>
            <input className="cs-input font-mono text-xs" required={editing === "new"} type="url" value={form.url}
              onChange={(e) => setForm((f) => ({ ...f, url: e.target.value }))}
              placeholder={t("webhooks.urlPh")} />
          </label>

          <label className="block">
            <span className="cs-label">{t("webhooks.secretLabel")}<HelpTip k="help.webhooks.secret" /></span>
            <input className="cs-input font-mono text-xs disabled:opacity-40" value={form.secret}
              onChange={(e) => setForm((f) => ({ ...f, secret: e.target.value }))}
              disabled={form.clearSecret}
              autoComplete="off"
              placeholder={t(form.hasSecret ? "webhooks.secretKeepPh" : "webhooks.secretPh")} />
          </label>
          {form.hasSecret && (
            <label className="flex flex-wrap items-center gap-2 cursor-pointer text-sm text-cs-text">
              <input type="checkbox" className="w-4 h-4 rounded accent-cs-cyan"
                checked={form.clearSecret}
                onChange={(e) => setForm((f) => ({ ...f, clearSecret: e.target.checked, secret: "" }))} />
              <span className="flex-1 min-w-0">{t("webhooks.secretClear")}<HelpTip k="help.webhooks.secretClear" /></span>
            </label>
          )}

          <fieldset>
            <legend className="cs-label">{t("webhooks.eventsLabel")}<HelpTip k="help.webhooks.events" /></legend>
            {eventsFailed && <LoadFailed card={false} onRetry={refetchEvents} />}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 mt-2">
              {ALL_EVENTS.map((ev) => (
                <label key={ev} className="flex flex-wrap items-center gap-2 text-sm text-cs-text cursor-pointer">
                  <input
                    type="checkbox"
                    checked={form.events.includes(ev)}
                    onChange={() => toggleEvent(ev)}
                    className="accent-cs-cyan"
                  />
                  <code className="text-xs">{ev}</code><HelpTip k={EVENT_HELP[ev]} />
                </label>
              ))}
            </div>
          </fieldset>

          <label className="flex flex-wrap items-center gap-2">
            <input type="checkbox" checked={form.enabled}
              onChange={(e) => setForm((f) => ({ ...f, enabled: e.target.checked }))}
              className="accent-cs-cyan" />
            <span className="flex-1 min-w-0 text-sm text-cs-text">{t("common.enabled")}<HelpTip k="help.webhooks.enabled" /></span>
          </label>

          {formError && (
            <p role="alert" className="text-danger text-sm">{formError}</p>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setEditing(null)} className="cs-btn-secondary">{t("common.cancel")}</button>
            <button type="submit" className="cs-btn-primary" disabled={createMut.isPending || updateMut.isPending}>
              {editing === "new" ? t("webhooks.create") : t("common.saveChanges")}
            </button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={!!confirmState}
        title={confirmState?.title}
        message={confirmState?.message}
        confirmLabel={t("common.delete")}
        destructive
        loading={deleteMut.isPending}
        onConfirm={() => { confirmState?.onConfirm?.(); setConfirmState(null); }}
        onCancel={() => setConfirmState(null)}
      />
    </div>
  );
}
