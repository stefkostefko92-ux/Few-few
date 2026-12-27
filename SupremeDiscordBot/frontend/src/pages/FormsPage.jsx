// frontend/src/pages/FormsPage.jsx
import { useState } from "react";
import { useParams } from "react-router-dom";
import DiscordChannelSelect, { RoleField } from "../components/DiscordPicker";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Plus, Trash2, GitBranch, ChevronDown, ChevronUp, Pencil, FileText, Send } from "../components/icons";
import { getForms, createForm, updateForm, deleteForm, spawnForm } from "../api";
import { usePremium } from "../hooks/usePremium";
import { PremiumBadge } from "../components/PremiumBadge";
import Modal from "../components/Modal";
import ConfirmDialog from "../components/ConfirmDialog";
import EmptyState from "../components/EmptyState";
import { useT } from "../contexts/I18nContext";
import { useToast } from "../contexts/ToastContext";
import TicketSettingsFields from "../components/TicketSettingsFields";
import HelpTip from "../components/HelpTip";
import LoadFailed from "../components/LoadFailed";
import { TICKET_UI_DEFAULTS, settingsToUi, uiToSettings } from "../components/ticketSettings";
import { reminderHoursToPayload, reminderIncomplete } from "../components/applicationReminder";
import QuestionRules from "../components/QuestionRules";
import {
  QUESTION_ERROR_KEYS, choicesOverLimit, dropQuestion, newQuestion, questionPayload, questionRef, renameChoice, saveErrorOf,
} from "../utils/formEditor";

// value → преводен ключ; label се резолвва при рендиране (t() е hook, живее
// в компонента, не на модулно ниво).
const QUESTION_TYPES = [
  { value: "SHORT_TEXT", key: "forms.qType.short" },
  { value: "PARAGRAPH", key: "forms.qType.paragraph" },
  { value: "SELECT", key: "forms.qType.single" },
  { value: "MULTI_SELECT", key: "forms.qType.multi" },
  { value: "NUMBER", key: "forms.qType.number" },
];

function formToState(f) {
  return {
    name: f.name,
    description: f.description || "",
    isApplication: f.isApplication,
    reviewChannelId: f.reviewChannelId || "",
    transcriptChannelId: f.transcriptChannelId || "",
    discussCategoryId: f.discussCategoryId || "",
    // Appy.bot-style fields
    acceptRoleIds:  (f.acceptRoleIds || []).join(","),
    denyRoleIds:    (f.denyRoleIds || []).join(","),
    removeRoleIds:  (f.removeRoleIds || []).join(","),
    managerRoleIds: (f.managerRoleIds || []).join(","),
    pingRoleIds:    (f.pingRoleIds || []).join(","),
    // 3.13.0 — напомняне за нерешена кандидатура (празно = изключено).
    reminderRoleIds:    (f.reminderRoleIds || []).join(","),
    reminderAfterHours: f.reminderAfterHours ? String(f.reminderAfterHours) : "",
    acceptMessage:  f.acceptMessage || "",
    denyMessage:    f.denyMessage || "",
    cooldownSeconds: f.cooldownSeconds || 0,
    maxSubmissions:  f.maxSubmissions || "",
    closed:          !!f.closedAt,
    // v60 — настройките на тикета, отворен от тази форма (липсващ ключ → подразбиране).
    ticketSettings: settingsToUi(f.ticketSettings),
    // 3.18.5 — ID-то на въпроса се пази и се праща при „Запази“: отговорите на кандидатурите са по ID,
    // а без него бекендът пресъздаваше въпросите и по-рано подадените отговори изчезваха от транскрипта.
    questions: f.questions.map((q) => ({
      id: q.id,
      label: q.label,
      placeholder: q.placeholder || "",
      type: q.type,
      required: q.required,
      minLength: q.minLength || "",
      maxLength: q.maxLength || "",
      branches: q.branches || {},
      validationRegex: q.validationRegex || "",
      validationMessage: q.validationMessage || "",
      _choicesText: (q.choices || []).join("\n"),
    })),
  };
}

const defaultForm = () => ({
  name: "",
  description: "",
  isApplication: false,
  reviewChannelId: "",
  transcriptChannelId: "",
  discussCategoryId: "",
  acceptRoleIds:  "",
  denyRoleIds:    "",
  removeRoleIds:  "",
  managerRoleIds: "",
  pingRoleIds:    "",
  reminderRoleIds:    "",
  reminderAfterHours: "",
  acceptMessage:  "",
  denyMessage:    "",
  cooldownSeconds: 0,
  maxSubmissions:  "",
  closed:          false,
  ticketSettings: { ...TICKET_UI_DEFAULTS },
  questions: [newQuestion()],
});

export default function FormsPage() {
  const { serverId } = useParams();
  const { t } = useT();
  const qc = useQueryClient();
  const { isPremium } = usePremium();
  const [editing, setEditing] = useState(false);
  // Вид на формуляра в списъка: всички / кандидатури / тикет формуляри.
  const [typeFilter, setTypeFilter] = useState("all");
  const [editingId, setEditingId] = useState(null); // formId being edited
  const [form, setForm] = useState(defaultForm());
  const [expandedQ, setExpandedQ] = useState(0);
  const [questionError, setQuestionError] = useState(null); // { index, code } — отказан запис заради точно този въпрос
  const [confirmState, setConfirmState] = useState(null);
  const [actionError, setActionError] = useState(null);
  const [spawnInputs, setSpawnInputs] = useState({}); // formId → channelId
  const [labelInputs, setLabelInputs] = useState({}); // formId → текст на бутона (като /form spawn button_label)

  const { data: forms = [], isLoading, isLoadingError, refetch } = useQuery({
    queryKey: ["forms", serverId],
    queryFn: () => getForms(serverId),
  });

  const toast = useToast();

  // Отваря въпроса, заради който записът е отказан — иначе грешката стои на екран, който не се вижда.
  const onSaveError = (err, fallback) => {
    const e = saveErrorOf(err);
    if (e) setExpandedQ(e.index);
    setQuestionError(e);
    toast.error(e ? `${e.index + 1}. ${t(QUESTION_ERROR_KEYS[e.code])}` : err?.response?.data?.error || fallback);
  };

  const createMut = useMutation({
    mutationFn: (data) => createForm(serverId, data),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["forms", serverId] });
      setEditing(false);
      setEditingId(null);
      toast.success(t("forms.created"));
    },
    onError: (err) => onSaveError(err, t("forms.createFailed")),
  });

  const updateMut = useMutation({
    mutationFn: ({ formId, data }) => updateForm(serverId, formId, data),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["forms", serverId] });
      setEditing(false);
      setEditingId(null);
      toast.success(t("common.saved"));
    },
    onError: (err) => onSaveError(err, t("forms.updateFailed")),
  });

  const deleteMut = useMutation({
    mutationFn: ({ formId, force }) => deleteForm(serverId, formId, force),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["forms", serverId] });
      toast.success(t("forms.deleted"));
    },
  });

  const spawnMut = useMutation({
    mutationFn: ({ formId, channelId, buttonLabel }) => spawnForm(serverId, formId, channelId, buttonLabel),
    onSuccess: (_data, { formId }) => {
      setSpawnInputs((s) => ({ ...s, [formId]: "" }));
      setLabelInputs((s) => ({ ...s, [formId]: "" }));
      toast.success(t("forms.posted"));
    },
    onError: (err) => toast.error(err?.response?.data?.error || t("forms.postFailed")),
  });

  // Step 2 of cascade delete: form has applications, confirm force-delete.
  const askCascadeDelete = (form, count) => {
    setConfirmState({
      title: t("forms.hasSubmissions"),
      message: t("forms.cascadeBody", { n: count }),
      confirmLabel: t("common.deleteEverything"),
      onConfirm: async () => {
        setActionError(null);
        try {
          await deleteMut.mutateAsync({ formId: form.id, force: true });
          setConfirmState(null);
        } catch (e) {
          setConfirmState(null);
          setActionError(t("forms.deleteFailedWith", { error: e?.response?.data?.error || e.message }));
        }
      },
    });
  };

  // Step 1: confirm delete; on FORM_HAS_APPLICATIONS, escalate to cascade confirm.
  const handleDelete = (form) => {
    setActionError(null);
    setConfirmState({
      title: t("forms.delete"),
      message: t("forms.deleteConfirm", { name: form.name }),
      confirmLabel: t("common.delete"),
      onConfirm: async () => {
        try {
          await deleteMut.mutateAsync({ formId: form.id, force: false });
          setConfirmState(null);
        } catch (err) {
          const data = err?.response?.data;
          if (data?.code === "FORM_HAS_APPLICATIONS") {
            askCascadeDelete(form, data.applicationCount);
          } else {
            setConfirmState(null);
            setActionError(t("forms.deleteFailedWith", { error: data?.error || err.message }));
          }
        }
      },
    });
  };

  const openEditor = (state, formId = null) => {
    // Грешката от предишен опит не е за тази форма.
    createMut.reset();
    updateMut.reset();
    setQuestionError(null);
    setExpandedQ(0);
    setEditingId(formId);
    setForm(state);
    setEditing(true);
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    setQuestionError(null);
    const csvToArray = (s) => (s || "").split(",").map(x => x.trim()).filter(Boolean);
    const payload = {
      ...form,
      acceptRoleIds:  csvToArray(form.acceptRoleIds),
      denyRoleIds:    csvToArray(form.denyRoleIds),
      removeRoleIds:  csvToArray(form.removeRoleIds),
      managerRoleIds: csvToArray(form.managerRoleIds),
      pingRoleIds:    csvToArray(form.pingRoleIds),
      reminderRoleIds:    csvToArray(form.reminderRoleIds),
      reminderAfterHours: reminderHoursToPayload(form.reminderAfterHours),
      acceptMessage:  form.acceptMessage || null,
      denyMessage:    form.denyMessage || null,
      cooldownSeconds: Number(form.cooldownSeconds) || 0,
      maxSubmissions:  form.maxSubmissions ? Number(form.maxSubmissions) : null,
      closed:          !!form.closed,
      ticketSettings: uiToSettings(form.ticketSettings),
      questions: questionPayload(form.questions),
    };
    if (editingId) {
      updateMut.mutate({ formId: editingId, data: payload });
    } else {
      createMut.mutate(payload);
    }
  };

  const addQuestion = () => {
    setForm((f) => ({ ...f, questions: [...f.questions, newQuestion()] }));
    setExpandedQ(form.questions.length);
  };

  const removeQuestion = (i) => {
    setForm((f) => ({ ...f, questions: dropQuestion(f.questions, i) }));
    setExpandedQ((open) => (open === i ? null : open > i ? open - 1 : open));
    setQuestionError(null);
  };

  const replaceQuestion = (i, next) => {
    setQuestionError(null);
    setForm((f) => ({ ...f, questions: f.questions.map((q, idx) => (idx === i ? next(q) : q)) }));
  };
  const updateQuestion = (i, key, val) => replaceQuestion(i, (q) => ({ ...q, [key]: val }));

  return (
    <div className="p-4 sm:p-6 lg:p-8">
      {/* Заглавието и бутонът — както в концепцията (10.10.2026). */}
      <div className="flex flex-wrap items-end justify-between gap-4 mb-6">
        <div>
          <h1 className="!text-[1.75rem] sm:!text-3xl !font-bold !tracking-tight text-cs-text leading-tight">{t("nav.forms")}</h1>
          <p className="text-cs-muted text-sm mt-1">{t("forms.subtitle")}</p>
        </div>
        <button onClick={() => openEditor(defaultForm())} className="cs-btn-primary cs-btn-sm flex items-center gap-2">
          <Plus className="w-4 h-4" aria-hidden="true" /> {t("forms.new")}
        </button>
      </div>

      {isLoading ? (
        <div className="space-y-3">{Array.from({ length: 3 }).map((_, i) => <div key={i} className="cs-card h-20 animate-pulse bg-cs-panel" />)}</div>
      ) : isLoadingError ? (
        <LoadFailed onRetry={refetch} />
      ) : forms.length === 0 ? (
        <EmptyState
          icon={FileText}
          title={t("forms.empty.title")}
          description={t("forms.empty.body")}
          ctaLabel={t("forms.empty.cta")}
          onCtaClick={() => openEditor(defaultForm())}
        />
      ) : (
        <>
          {/* Вид като превключватели с броячи — истински, от самия списък. */}
          <div className="flex flex-wrap items-center gap-2 mb-4" role="group" aria-label={t("ui.type")}>
            {[["all", t("tickets.tab.all")], ["application", t("forms.type.application")], ["ticket", t("forms.type.ticket")]].map(([k, label]) => {
              const n = k === "all" ? forms.length : forms.filter((f) => (k === "application") === !!f.isApplication).length;
              const on = typeFilter === k;
              return (
                <button
                  key={k}
                  type="button"
                  aria-pressed={on}
                  onClick={() => setTypeFilter(k)}
                  className={`inline-flex items-center gap-1.5 min-h-[34px] px-3 rounded-lg text-[13px] font-medium border transition-colors ${
                    on ? "bg-cs-cyan/10 text-cs-cyan border-cs-cyan/45" : "text-cs-muted border-cs-line hover:text-cs-text hover:border-cs-borderHi"
                  }`}
                >
                  {label} <span className="tabular-nums text-cs-dim">({n})</span>
                </button>
              );
            })}
          </div>

          {/* Списък, не таблица с колони. До 3.15.0 заглавният ред и всеки ред бяха ОТДЕЛНИ
              решетки (`minmax(0,1fr) 7rem auto`): колоната „auto“ с полетата за публикуване
              взимаше цялата си широчина, името падаше до една дума на ред, а „Въпроси“ от
              заглавието не стоеше над броя (собственикът, снимка от iPad 16.12.2026). Сега
              горният ред носи името, типа, броя въпроси и иконите; публикуването е отделен ред
              отдолу — колкото и да е тесен екранът, то не смачква името. */}
          <div className="cs-card !p-0 overflow-hidden">
            <ul className="divide-y divide-cs-line/70">
              {forms.filter((f) => typeFilter === "all" || (typeFilter === "application") === !!f.isApplication).map((f) => (
                <li key={f.id} data-form-row className="px-4 sm:px-5 py-4 hover:bg-cs-panel/30 transition-colors">
                  <div className="flex items-start gap-3">
                    {/* На тесен телефон иконата отстъпва мястото си на името и въпросите. */}
                    <span className="cs-icon-tile !w-10 !h-10 flex-none !hidden sm:!flex">
                      <FileText className="w-5 h-5" aria-hidden="true" />
                    </span>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-start gap-3">
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-x-2 gap-y-1 flex-wrap">
                            <h3 className="!text-base !font-semibold text-cs-text break-words min-w-0">{f.name}</h3>
                            <span className={f.isApplication ? "cs-badge-premium" : "cs-badge-muted"}>
                              {f.isApplication ? t("forms.type.application") : t("forms.type.ticket")}
                            </span>
                            <span className="text-xs text-cs-dim tabular-nums whitespace-nowrap">
                              {t("forms.questions")}: <span className="text-cs-text">{f.questions.length}</span>
                            </span>
                          </div>
                          {f.description && <p className="text-xs text-cs-muted mt-1 break-words">{f.description}</p>}
                          {/* Въпросите — кратък преглед */}
                          {f.questions.length > 0 && (
                            <div className="mt-2 flex flex-wrap gap-1">
                              {f.questions.map((q, i) => (
                                <span key={q.id} className="bg-cs-bg border border-cs-line text-cs-muted text-xs px-2 py-0.5 rounded-md">
                                  {i + 1}. {q.label.slice(0, 30)}{q.label.length > 30 ? "…" : ""}
                                  {Object.keys(q.branches || {}).length > 0 && (
                                    <GitBranch className="w-3 h-3 inline ml-1 text-cs-cyan" aria-hidden="true" />
                                  )}
                                </span>
                              ))}
                            </div>
                          )}
                        </div>
                        <div className="flex items-center gap-1 flex-none">
                          <button
                            aria-label={t("forms.edit")}
                            title={t("forms.edit")}
                            className="rounded-md text-cs-muted hover:text-cs-cyan hover:bg-cs-panel transition-colors p-2"
                            onClick={() => openEditor(formToState(f), f.id)}
                          >
                            <Pencil className="w-4 h-4" aria-hidden="true" />
                          </button>
                          <button
                            aria-label={t("forms.delete")}
                            title={t("forms.delete")}
                            className="rounded-md text-cs-muted hover:text-danger hover:bg-danger/10 transition-colors p-2"
                            onClick={() => handleDelete(f)}
                          >
                            <Trash2 className="w-4 h-4" aria-hidden="true" />
                          </button>
                        </div>
                      </div>
                      {/* Публикуване — постът отива в избрания канал (като при панелите) */}
                      <div className="mt-3 pt-3 border-t border-cs-line/60 flex flex-wrap items-center gap-2">
                        <div className="flex-1 min-w-[11rem] sm:flex-none sm:w-56">
                          <DiscordChannelSelect kind="text" ariaLabel={t("forms.spawnChannelAria")} value={spawnInputs[f.id] || ""}
                            onChange={(v) => setSpawnInputs((s) => ({ ...s, [f.id]: v }))} />
                        </div>
                        <input
                          className="cs-input flex-1 min-w-[9rem] sm:flex-none sm:w-44"
                          maxLength={80}
                          aria-label={t("forms.spawn.buttonLabel")}
                          placeholder={t("forms.spawn.buttonPlaceholder")}
                          value={labelInputs[f.id] || ""}
                          onChange={(e) => setLabelInputs((s) => ({ ...s, [f.id]: e.target.value }))}
                        />
                        <button
                          className="cs-btn-primary cs-btn-sm flex items-center gap-1 disabled:opacity-40"
                          disabled={!spawnInputs[f.id] || spawnMut.isPending}
                          onClick={() => spawnMut.mutate({ formId: f.id, channelId: spawnInputs[f.id].trim(), buttonLabel: (labelInputs[f.id] || "").trim() })}
                        >
                          <Send className="w-3.5 h-3.5" aria-hidden="true" /> {t("common.postToChannel")}
                        </button>
                        <HelpTip k="help.forms.post" />
                      </div>
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        </>
      )}

      {deleteMut.isError && (
        <div className="fixed bottom-4 right-4 bg-red-500/20 border border-red-500/30 text-danger text-sm px-4 py-3 rounded-lg z-50">
          ❌ {deleteMut.error?.response?.data?.error || t("forms.deleteFailed")}
        </div>
      )}

      {/* Create Form Modal */}
      <Modal
        open={editing}
        onClose={() => { setEditing(false); setEditingId(null); }}
        title={editingId ? t("forms.edit") : t("forms.new")}
        maxWidth="max-w-3xl"
      >
            <form onSubmit={handleSubmit} className="space-y-6">
              {/* Basic info */}
              <div className="space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <label className="block">
                    <span className="cs-label">{t("ui.formNameReq")}<HelpTip k="help.forms.name" /></span>
                    <input className="cs-input" required value={form.name} onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))} placeholder={t("forms.ph.staffApp")} />
                  </label>
                  <label className="block">
                    <span className="cs-label">{t("ui.type")}<HelpTip k="help.forms.type" /></span>
                    <select className="cs-input" value={String(form.isApplication)} onChange={(e) => setForm((f) => ({ ...f, isApplication: e.target.value === "true" }))}>
                      <option value="false">{t("forms.type.ticket")}</option>
                      <option value="true">{t("forms.type.application")}</option>
                    </select>
                  </label>
                </div>
                <label className="block">
                  <span className="cs-label">{t("common.description")}<HelpTip k="help.forms.description" /></span>
                  <input className="cs-input" value={form.description} onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))} placeholder={t("forms.ph.shortDesc")} />
                </label>
                {form.isApplication && (
                  <label className="block">
                    <span className="cs-label">{t("forms.reviewChannel")}<HelpTip k="help.forms.reviewChannel" /></span>
                    <DiscordChannelSelect
                      kind="text"
                      value={form.reviewChannelId}
                      onChange={(v) => setForm((f) => ({ ...f, reviewChannelId: v }))}
                    />
                    {!form.reviewChannelId && (
                      <p className="text-xs text-warning mt-1" role="status">{t("forms.noReviewChannel")}</p>
                    )}
                  </label>
                )}

                {/* Кого тагва ботът при нова кандидатура — беше скрито в „Разширени“,
                    макар да не е Premium (заявка 15.12.2026). */}
                {form.isApplication && (
                  <RoleField label={t("ui.pingRolesOnSubmit")} help="help.forms.pingRoles" multi value={form.pingRoleIds} onChange={(v) => setForm((f) => ({ ...f, pingRoleIds: v }))}
                    requireAssignable={false} requireMentionable />
                )}

                {/* 3.13.0 — никоя кандидатура не потъва: без решение след X часа ботът
                    тагва тези роли под съобщението за преглед (до 3 пъти). */}
                {form.isApplication && (
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div className="sm:col-span-2">
                      <RoleField label={t("ui.reminderRoles")} help="help.forms.reminderRoles" multi value={form.reminderRoleIds} onChange={(v) => setForm((f) => ({ ...f, reminderRoleIds: v }))}
                        max={10} requireAssignable={false} requireMentionable />
                    </div>
                    <label className="block">
                      <span className="cs-label">{t("ui.reminderAfterHours")}<HelpTip k="help.forms.reminderAfterHours" /></span>
                      <input className="cs-input" type="number" min="1" max="720" step="1" inputMode="numeric"
                        value={form.reminderAfterHours}
                        onChange={(e) => setForm((f) => ({ ...f, reminderAfterHours: e.target.value }))}
                        placeholder={t("ui.ph.reminderOff")} />
                    </label>
                    {reminderIncomplete(form.reminderRoleIds, form.reminderAfterHours) && (
                      <p className="sm:col-span-3 text-xs text-warning" role="status">{t("forms.reminderIncomplete")}</p>
                    )}
                  </div>
                )}

                {/* Категорията, в която пада „Open a ticket“ от ревюто. Беше поле за
                    19 цифри — тоест функцията изглеждаше липсваща, защото никой не
                    минава през Developer Mode, за да я намери. (08.08.2026) */}
                {form.isApplication && (
                  <label className="block">
                    <span className="cs-label">{t("forms.discussCategory")}<HelpTip k="help.forms.discussCategory" /></span>
                    <DiscordChannelSelect
                      kind="category"
                      value={form.discussCategoryId}
                      onChange={(v) => setForm((f) => ({ ...f, discussCategoryId: v }))}
                      emptyLabel={t("picker.autoPick")}
                    />
                  </label>
                )}

                {/* Транскриптът на кандидатурата. Тикет-формата има свой канал в
                    „Настройки на тикета“ — два канала един до друг объркваха (v60). */}
                {form.isApplication && (
                  <label className="block">
                    <span className="cs-label">{t("forms.transcriptChannel")}<HelpTip k="help.forms.transcriptChannel" /></span>
                    <DiscordChannelSelect
                      kind="text"
                      value={form.transcriptChannelId}
                      onChange={(v) => setForm((f) => ({ ...f, transcriptChannelId: v }))}
                    />
                  </label>
                )}

                {/* ─── Appy.bot-style fields (application forms only) ─── */}
                {form.isApplication && (
                  <details className="cs-card !p-4 !bg-cs-panel">
                    <summary className="cursor-pointer text-xs text-cs-cyan select-none flex items-center gap-2">
                      {t("forms.advanced")}
                      {!isPremium && <PremiumBadge small />}
                    </summary>
                    <div className="pt-4 space-y-3">
                      {!isPremium && (
                        <div className="cs-card !p-3 !bg-cs-gold/5 border-cs-gold/30 text-xs text-cs-gold">
                          <strong>{t("forms.premiumRequired")}</strong> — {t("forms.premiumRequiredBody")}
                        </div>
                      )}
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <RoleField label={t("ui.acceptAddRoles")} help="help.forms.acceptAdd" multi value={form.acceptRoleIds} onChange={(v) => setForm((f) => ({ ...f, acceptRoleIds: v }))} />
                        <RoleField label={t("ui.acceptRemoveRoles")} help="help.forms.acceptRemove" multi value={form.removeRoleIds} onChange={(v) => setForm((f) => ({ ...f, removeRoleIds: v }))} requireAssignable={false} />
                      </div>
                      <RoleField label={t("ui.denyAddRoles")} help="help.forms.denyAdd" multi value={form.denyRoleIds} onChange={(v) => setForm((f) => ({ ...f, denyRoleIds: v }))} />
                      <RoleField label={t("ui.appManagers")} help="help.forms.managers" multi value={form.managerRoleIds} onChange={(v) => setForm((f) => ({ ...f, managerRoleIds: v }))} requireAssignable={false} />
                      <label className="block">
                        <span className="cs-label">{t("forms.acceptDm", { user: "{user}", note: "{note}" })}<HelpTip k="help.forms.acceptDm" /></span>
                        <textarea className="cs-textarea" rows={3} value={form.acceptMessage} onChange={(e) => setForm((f) => ({ ...f, acceptMessage: e.target.value }))} placeholder={t("ui.ph.acceptDm")} />
                      </label>
                      <label className="block">
                        <span className="cs-label">{t("ui.denyDmMessage")}<HelpTip k="help.forms.denyDm" /></span>
                        <textarea className="cs-textarea" rows={3} value={form.denyMessage} onChange={(e) => setForm((f) => ({ ...f, denyMessage: e.target.value }))} placeholder={t("ui.ph.denyDm")} />
                      </label>
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                        <label className="block">
                          <span className="cs-label">{t("ui.cooldownSec")}<HelpTip k="help.forms.cooldown" /></span>
                          <input className="cs-input" type="number" min="0" value={form.cooldownSeconds} onChange={(e) => setForm((f) => ({ ...f, cooldownSeconds: e.target.value }))} placeholder={t("ui.zeroNone")} />
                        </label>
                        <label className="block">
                          <span className="cs-label">{t("ui.maxSubmissions")}<HelpTip k="help.forms.maxSubmissions" /></span>
                          <input className="cs-input" type="number" min="0" value={form.maxSubmissions} onChange={(e) => setForm((f) => ({ ...f, maxSubmissions: e.target.value }))} placeholder={t("forms.ph.maxSub")} />
                        </label>
                        <label className="flex flex-wrap items-center gap-2 mt-6">
                          <input type="checkbox" checked={form.closed} onChange={(e) => setForm((f) => ({ ...f, closed: e.target.checked }))} className="accent-cs-cyan" />
                          <span className="flex-1 min-w-0 text-sm text-cs-muted">{t("forms.appsClosed")}<HelpTip k="help.forms.closed" /></span>
                        </label>
                      </div>
                    </div>
                  </details>
                )}
              </div>

              {/* v60 — екипът, тагът, каналите, съобщенията и автоматизацията на тикета.
                  Кандидатурата не отваря тикет — при нея важи само вратата за верификация. */}
              <TicketSettingsFields
                value={form.ticketSettings}
                onChange={(fn) => setForm((f) => ({ ...f, ticketSettings: fn(f.ticketSettings) }))}
                isPremium={isPremium}
                only={form.isApplication ? "gate" : undefined}
              />

              {/* Questions */}
              <div>
                <div className="flex items-center justify-between mb-3">
                  <h3 className="font-semibold text-cs-text">{t("forms.questionsCount", { n: form.questions.length })}</h3>
                  <button type="button" onClick={addQuestion} className="text-cs-cyan hover:text-cs-cyan text-sm transition-colors flex items-center gap-1 min-h-[24px]">
                    <Plus className="w-3 h-3" aria-hidden="true" /> {t("forms.addQuestion")}
                  </button>
                </div>

                <div className="space-y-3">
                  {form.questions.map((q, i) => (
                    <div key={questionRef(q)} className="bg-cs-bg rounded-lg border border-white/5">
                      {/* Question header */}
                      <div className="flex items-center justify-between p-3">
                        <button
                          type="button"
                          aria-expanded={expandedQ === i}
                          onClick={() => setExpandedQ(expandedQ === i ? null : i)}
                          className="flex items-center gap-3 flex-1 min-w-0 text-left"
                        >
                          <span className="w-6 h-6 rounded bg-cs-cyan/20 text-cs-cyan text-xs flex items-center justify-center font-bold">{i + 1}</span>
                          <span className="text-sm text-cs-text">{q.label || t("forms.untitledQuestion")}</span>
                          <span className="text-xs text-cs-muted">{t(QUESTION_TYPES.find((qt) => qt.value === q.type)?.key || "forms.qType.short")}</span>
                          {Object.keys(q.branches || {}).length > 0 && (
                            <GitBranch className="w-3 h-3 text-cs-cyan" />
                          )}
                        </button>
                        <div className="flex items-center gap-2">
                          {form.questions.length > 1 && (
                            <button type="button" aria-label={t("forms.removeQuestionN", { n: i + 1 })} title={t("forms.removeQuestion")} onClick={(e) => { e.stopPropagation(); removeQuestion(i); }} className="text-danger hover:text-red-300 transition-colors">
                              <Trash2 className="w-4 h-4" />
                            </button>
                          )}
                          {expandedQ === i ? <ChevronUp className="w-4 h-4 text-cs-muted" aria-hidden="true" /> : <ChevronDown className="w-4 h-4 text-cs-muted" aria-hidden="true" />}
                        </div>
                      </div>

                      {expandedQ === i && (
                        <div className="px-3 pb-3 border-t border-white/5 pt-3 space-y-3">
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            <label className="block">
                              <span className="cs-label text-xs">{t("forms.questionLabel")}<HelpTip k="help.forms.qLabel" /></span>
                              <input className="cs-input py-1.5 text-sm" required value={q.label} onChange={(e) => updateQuestion(i, "label", e.target.value)} placeholder={t("forms.ph.question")} />
                            </label>
                            <label className="block">
                              <span className="cs-label text-xs">{t("ui.type")}<HelpTip k="help.forms.qType" /></span>
                              <select className="cs-input py-1.5 text-sm" value={q.type} onChange={(e) => updateQuestion(i, "type", e.target.value)}>
                                {QUESTION_TYPES.map((qt) => <option key={qt.value} value={qt.value}>{t(qt.key)}</option>)}
                              </select>
                            </label>
                          </div>

                          <label className="block">
                            <span className="cs-label text-xs">{t("forms.placeholder")}<HelpTip k="help.forms.qPlaceholder" /></span>
                            <input className="cs-input py-1.5 text-sm" value={q.placeholder} onChange={(e) => updateQuestion(i, "placeholder", e.target.value)} placeholder={t("forms.ph.hint")} />
                          </label>

                          <div className="flex items-center gap-3">
                            <label className="flex flex-wrap items-center gap-2 text-sm text-cs-text cursor-pointer">
                              <input type="checkbox" className="rounded" checked={q.required} onChange={(e) => updateQuestion(i, "required", e.target.checked)} />
                              <span className="flex-1 min-w-0">{t("forms.required")}<HelpTip k="help.forms.qRequired" /></span>
                            </label>
                            <label className="block flex-1">
                              <span className="cs-label text-xs">{t("forms.minLength")}<HelpTip k="help.forms.qMin" /></span>
                              <input type="number" min="0" max="4000" className="cs-input py-1 text-sm" value={q.minLength} onChange={(e) => updateQuestion(i, "minLength", e.target.value)} placeholder="0" />
                            </label>
                            <label className="block flex-1">
                              <span className="cs-label text-xs">{t("forms.maxLength")}<HelpTip k="help.forms.qMax" /></span>
                              <input type="number" min="1" max="4000" className="cs-input py-1 text-sm" value={q.maxLength} onChange={(e) => updateQuestion(i, "maxLength", e.target.value)} placeholder="1000" />
                            </label>
                          </div>

                          {(q.type === "SELECT" || q.type === "MULTI_SELECT") && (
                            <label className="block">
                              <span className="cs-label text-xs flex flex-wrap items-center gap-1">
                                {t("forms.choices")}<HelpTip k="help.forms.qChoices" />
                              </span>
                              <textarea className="cs-input text-sm" rows={4} value={q._choicesText} onChange={(e) => {
                                  const text = e.target.value;
                                  // Пренасянето на разклонение е промяна на Premium поле — на Free опцията просто губи целта си.
                                  if (isPremium) replaceQuestion(i, (old) => renameChoice(old, text));
                                  else updateQuestion(i, "_choicesText", text);
                                }} placeholder={t("forms.choicesPh")} />
                              {choicesOverLimit(q._choicesText) && (
                                <p className="text-xs text-warning mt-1" role="status">{t("forms.choicesLimit")}</p>
                              )}
                            </label>
                          )}

                          <QuestionRules
                            questions={form.questions}
                            index={i}
                            onChange={(next) => replaceQuestion(i, () => next)}
                            isPremium={isPremium}
                            errorCode={questionError?.index === i ? questionError.code : undefined}
                          />
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </div>

              <div className="flex justify-end gap-3">
                <button type="button" onClick={() => { setEditing(false); setEditingId(null); }} className="cs-btn-ghost">{t("common.cancel")}</button>
                <button type="submit" className="cs-btn-primary" disabled={createMut.isPending || updateMut.isPending}>
                  {(createMut.isPending || updateMut.isPending) ? t("common.saving") : editingId ? t("common.saveChanges") : t("forms.create")}
                </button>
              </div>

              {(createMut.isError || updateMut.isError) && !questionError && (
                <p className="text-danger text-sm" role="alert">{(createMut.error || updateMut.error)?.response?.data?.error || t("common.operationFailed")}</p>
              )}
            </form>
      </Modal>

      {actionError && (
        <div
          role="alert"
          className="fixed bottom-4 right-4 bg-red-500/20 border border-red-500/30 text-danger text-sm px-4 py-3 rounded-lg z-50 flex items-center gap-3"
        >
          <span>❌ {actionError}</span>
          <button
            type="button"
            aria-label={t("forms.dismissError")}
            title={t("common.dismiss")}
            onClick={() => setActionError(null)}
            className="text-red-300 hover:text-red-200"
          >
            ✕
          </button>
        </div>
      )}

      <ConfirmDialog
        open={!!confirmState}
        title={confirmState?.title}
        message={confirmState?.message}
        destructive
        confirmLabel={confirmState?.confirmLabel || t("common.delete")}
        loading={deleteMut.isPending}
        onConfirm={() => { confirmState?.onConfirm(); }}
        onCancel={() => setConfirmState(null)}
      />
    </div>
  );
}
