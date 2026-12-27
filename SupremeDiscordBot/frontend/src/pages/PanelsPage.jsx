// frontend/src/pages/PanelsPage.jsx
import { useState, useEffect } from "react";
import { useParams } from "react-router-dom";
import DiscordChannelSelect, { ChannelName } from "../components/DiscordPicker";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Plus, Trash2, Send, Pencil, Copy, Layout as LayoutIcon } from "../components/icons";
import { getPanels, createPanel, updatePanel, deletePanel, spawnPanel, spawnPanelGroup, duplicatePanel, getForms } from "../api";
import BannerPicker from "../components/BannerPicker";
import { usePremium } from "../hooks/usePremium";
import Modal from "../components/Modal";
import ConfirmDialog from "../components/ConfirmDialog";
import EmptyState from "../components/EmptyState";
import EmojiPicker from "../components/EmojiPicker";
import { useT } from "../contexts/I18nContext";
import PageHeader from "../components/PageHeader";
import { useToast } from "../contexts/ToastContext";
import HelpTip from "../components/HelpTip";
import LoadFailed from "../components/LoadFailed";

// Discord таван: 25 опции в падащо меню, 25 бутона (5 реда × 5). Ботът вече
// реди бутоните по редове (utils/embed.js), а backend-ът валидира същото число
// (routes/panels.js) — трите места трябва да се движат заедно.
const MAX_PANEL_BUTTONS = 25;

const BUTTON_STYLES = ["PRIMARY", "SECONDARY", "SUCCESS", "DANGER"];

/**
 * ПОДСКАЗКА за полето emoji — НЕ е авторитетът.
 *
 * Авторитетът е `sanitizeEmoji` в bot/src/utils/embed.js: той решава какво
 * реално стига до Discord и мълчаливо изхвърля невалидното, за да не пада
 * целият панел. Тази проверка съществува само за да КАЖЕ на човека веднага,
 * вместо emoji-то му да изчезне без обяснение при публикуване (реален случай
 * 11.08.2026: „🎫 Support" в полето за emoji → Discord отказа целия панел).
 *
 * Понеже е само подсказка, разминаване в краен случай не чупи нищо — показва
 * или скрива един ред текст. Затова НЕ е дублиран авторитет.
 */
function emojiLooksValid(v) {
  if (!v) return true;                                   // празно е напълно ок
  const s = String(v).trim();
  if (!s) return true;
  if (/^<a?:\w{2,32}:\d{17,20}>$/.test(s)) return true;  // custom <:name:id>
  if (/^\d{17,20}$/.test(s)) return true;                // голо ID
  if (s.length > 32) return false;
  if (typeof Intl?.Segmenter !== "function") return true; // стар браузър → без подсказка
  const graphemes = [...new Intl.Segmenter("en", { granularity: "grapheme" }).segment(s)];
  if (graphemes.length !== 1) return false;              // „emoji + текст" пада тук
  return /\p{Extended_Pictographic}/u.test(s) || /\p{Regional_Indicator}/u.test(s) || /⃣/.test(s);
}
const STYLE_COLORS = {
  PRIMARY: "bg-cs-cyan",
  SECONDARY: "bg-gray-500",
  SUCCESS: "bg-green-600",
  DANGER: "bg-red-600",
};

// Етикетът на първия бутон е на езика на таблото — отива направо в Discord.
const defaultForm = (t) => ({
  name: "", title: "", description: "", color: "#5865F2",
  imageUrl: "", // банерът в Discord (BannerPicker)
  // v60 — екипът, тагът, каналите, съобщенията и автоматизацията са във ФОРМАТА
  // (docs/FORM_TICKET_SETTINGS_SPEC.md); панелът носи само вида и бутоните.
  buttonStyle: "BUTTON",
  buttons: [{ label: t("panels.defaultButton"), emoji: "🎫", style: "PRIMARY", formId: "" }],
});

function panelToForm(panel) {
  return {
    name: panel.name,
    title: panel.title,
    description: panel.description || "",
    color: panel.color || "#5865F2",
    imageUrl: panel.imageUrl || "",
    buttonStyle: panel.buttonStyle || "BUTTON",
    buttons: (panel.buttons || []).map((b) => ({
      label: b.label,
      emoji: b.emoji || "",
      style: b.style || "PRIMARY",
      formId: b.formId || "",
    })),
  };
}

export default function PanelsPage() {
  const { serverId } = useParams();
  const { t } = useT();
  const qc = useQueryClient();
  const { isPremium } = usePremium();

  // editing: null = closed, "new" = create modal, string = panelId being edited
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState(() => defaultForm(t));
  const [spawnInputs, setSpawnInputs] = useState({});
  // Групово публикуване (няколко панела → едно съобщение)
  const [groupMode, setGroupMode] = useState(false);
  const [groupIds, setGroupIds] = useState([]);
  const [groupChannel, setGroupChannel] = useState("");
  const [groupStyle, setGroupStyle] = useState("DROPDOWN");
  const [confirmState, setConfirmState] = useState(null);

  const { data: panels = [], isLoading, isLoadingError, refetch } = useQuery({
    queryKey: ["panels", serverId],
    queryFn: () => getPanels(serverId),
  });

  // v2.1 — load forms for button → form linking
  const { data: forms = [], isLoadingError: formsFailed, refetch: refetchForms } = useQuery({
    queryKey: ["forms", serverId],
    queryFn: () => getForms(serverId),
  });

  const toast = useToast();
  const mutErrorMsg = (err, fallback) => err?.response?.data?.error || fallback;

  const createMut = useMutation({
    mutationFn: (data) => createPanel(serverId, data),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["panels", serverId] });
      setEditing(null);
      toast.success(t("panels.created"));
    },
    onError: (err) => toast.error(mutErrorMsg(err, t("panels.createFailed"))),
  });

  const updateMut = useMutation({
    mutationFn: ({ panelId, data }) => updatePanel(serverId, panelId, data),
    onSuccess: (data) => {
      qc.invalidateQueries({ queryKey: ["panels", serverId] });
      setEditing(null);
      // botWarning = записът мина, но живото Discord съобщение НЕ се обнови —
      // казваме го честно, вместо да рапортуваме пълен успех (лъжещ успех).
      if (data?.botWarningCode === "stale") toast.error(t("panels.staleMessage"));
      else if (data?.botWarning) toast.error(data.botWarning);
      else toast.success(t("panels.updated"));
    },
    onError: (err) => toast.error(mutErrorMsg(err, t("panels.updateFailed"))),
  });

  const deleteMut = useMutation({
    mutationFn: (panelId) => deletePanel(serverId, panelId),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["panels", serverId] });
      toast.success(t("panels.deleted"));
    },
    onError: (err) => toast.error(mutErrorMsg(err, t("panels.deleteFailed"))),
  });

  const spawnMut = useMutation({
    mutationFn: ({ panelId, channelId }) => spawnPanel(serverId, panelId, channelId),
    onSuccess: (_data, { panelId }) => {
      setSpawnInputs((s) => ({ ...s, [panelId]: "" }));
      qc.invalidateQueries({ queryKey: ["panels", serverId] });
      toast.success(t("panels.spawned"));
    },
    onError: (err) => toast.error(mutErrorMsg(err, t("panels.spawnFailed"))),
  });

  const spawnGroupMut = useMutation({
    mutationFn: ({ panelIds, channelId }) => spawnPanelGroup(serverId, panelIds, channelId, groupStyle),
    onSuccess: (data) => {
      qc.invalidateQueries({ queryKey: ["panels", serverId] });
      setGroupMode(false); setGroupIds([]); setGroupChannel("");
      // Ботът може да е прескочил панели, които не се побират в лимитите на
      // Discord — казваме го честно, вместо да рапортуваме пълен успех.
      if (data?.skipped?.length) {
        toast.error(t("panels.group.partial", { posted: data.posted, skipped: data.skipped.length }));
      } else {
        toast.success(t("panels.group.posted", { n: data?.posted ?? 0 }));
      }
    },
    onError: (err) => toast.error(mutErrorMsg(err, t("panels.spawnFailed"))),
  });

  const duplicateMut = useMutation({
    mutationFn: (panelId) => duplicatePanel(serverId, panelId),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["panels", serverId] });
      toast.success(t("panels.duplicated"));
    },
    onError: (err) => toast.error(mutErrorMsg(err, t("panels.duplicateFailed"))),
  });

  const openNew = () => { setForm(defaultForm(t)); setEditing("new"); };
  const openEdit = (panel) => { setForm(panelToForm(panel)); setEditing(panel.id); };

  const handleSubmit = (e) => {
    e.preventDefault();
    // Явен списък: ключовете на тикета не се пращат, затова запазените в панела
    // стойности остават за бутоните без форма (PUT пипа само подадените полета).
    const payload = {
      name: form.name,
      title: form.title,
      description: form.description,
      color: form.color,
      imageUrl: form.imageUrl,
      buttonStyle: form.buttonStyle,
      buttons: form.buttons,
    };
    if (editing === "new") {
      createMut.mutate(payload);
    } else {
      updateMut.mutate({ panelId: editing, data: payload });
    }
  };

  const addButton = () => {
    if (form.buttons.length >= MAX_PANEL_BUTTONS) return;
    setForm((f) => ({ ...f, buttons: [...f.buttons, { label: t("panels.newButton"), emoji: "", style: "PRIMARY", formId: "" }] }));
  };

  const updateButton = (i, key, val) => {
    setForm((f) => ({ ...f, buttons: f.buttons.map((b, idx) => idx === i ? { ...b, [key]: val } : b) }));
  };

  const removeButton = (i) => {
    if (form.buttons.length <= 1) return; // must have at least 1
    setForm((f) => ({ ...f, buttons: f.buttons.filter((_, idx) => idx !== i) }));
  };

  // Стара грешка (напр. 409 за панел A) оставаше видима при следващото
  // отваряне на модала за панел B (одит 26.09.2026).
  useEffect(() => {
    if (editing === null) { createMut.reset(); updateMut.reset(); }
  }, [editing]); // eslint-disable-line react-hooks/exhaustive-deps

  const isModalOpen = editing !== null;
  const isPending = createMut.isPending || updateMut.isPending;
  const mutError = createMut.error || updateMut.error;

  return (
    <div className="p-4 sm:p-6 lg:p-8">
      <PageHeader
        title={t("panels.title")}
        subtitle={(
          <>
            {t("panels.subtitle")}{" "}
            {/* Контекстна връзка към публичната docs страница за настройка. */}
            <a href="/guides/ticket-panel-setup" target="_blank" rel="noopener"
               className="text-cs-cyan hover:underline whitespace-nowrap">
              {t("panels.setupGuide")}
            </a>
          </>
        )}
        actions={(
          <button onClick={openNew} className="cs-btn-primary cs-btn-sm flex items-center gap-2">
            <Plus className="w-4 h-4" aria-hidden="true" /> {t("panels.new")}
          </button>
        )}
      />

      {/* Panel list */}
      {isLoading ? (
        <div className="space-y-3">
          {Array.from({ length: 3 }).map((_, i) => (
            <div key={i} className="cs-card h-20 animate-pulse bg-cs-panel" />
          ))}
        </div>
      ) : isLoadingError ? (
        <LoadFailed onRetry={refetch} />
      ) : panels.length === 0 ? (
        <EmptyState
          icon={LayoutIcon}
          title={t("panels.empty.title")}
          description={t("panels.empty.body")}
          ctaLabel={t("panels.empty.cta")}
          onCtaClick={openNew}
        />
      ) : (
        <div className="space-y-4">
          {/* ─── Групово публикуване: няколко панела в ЕДНО съобщение ───────
              Discord дава 10 embed-а и 5 реда компоненти на съобщение; всеки
              панел яде 1 embed + 1 ред (падащо меню) или по 1 ред на 5 бутона.
              Бекендът маркира всички с общ messageId, за да се пресглобяват
              заедно при редакция. */}
          {panels.length >= 2 && (
            <div className="cs-card border-cs-cyan/30">
              <div className="flex items-center justify-between gap-3 flex-wrap mb-2">
                <div className="flex flex-wrap items-center gap-2">
                  <LayoutIcon className="w-4 h-4 text-cs-cyan" aria-hidden="true" />
                  <span className="font-semibold text-cs-text">{t("panels.group.title")}<HelpTip k="help.panels.group" /></span>
                </div>
                <button
                  type="button"
                  onClick={() => { setGroupMode((v) => !v); setGroupIds([]); }}
                  className="cs-btn-secondary text-xs"
                >
                  {groupMode ? t("common.cancel") : t("panels.group.start")}
                </button>
              </div>

              {groupMode && (
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  {/* Каналът се ИЗБИРА (както навсякъде) — полето за ръчно ID
                      сочеше към липсващ ключ „panels.ph.channelId“ (одит 26.09.2026). */}
                  <div className="flex-1 min-w-[180px]">
                    <DiscordChannelSelect value={groupChannel} onChange={setGroupChannel} ariaLabel={t("panels.group.channel")} />
                  </div>
                  <select
                    className="cs-input py-1 text-sm w-52"
                    value={groupStyle}
                    onChange={(e) => setGroupStyle(e.target.value)}
                    aria-label={t("panels.group.style")}
                  >
                    <option value="DROPDOWN">{t("panels.group.style.dropdown")}</option>
                    <option value="BUTTONS">{t("panels.group.style.buttons")}</option>
                    <option value="STACK">{t("panels.group.style.stack")}</option>
                  </select>
                  <HelpTip k="help.panels.groupStyle" />
                  <span className="text-xs text-cs-muted tabular-nums">
                    {t("panels.group.selected", { n: groupIds.length })}
                  </span>
                  <button
                    type="button"
                    className="cs-btn-primary text-xs flex items-center gap-2 disabled:opacity-40"
                    disabled={groupIds.length < 2 || !groupChannel || spawnGroupMut.isPending}
                    onClick={() => spawnGroupMut.mutate({ panelIds: groupIds, channelId: groupChannel })}
                  >
                    <Send className="w-3 h-3" aria-hidden="true" />
                    {spawnGroupMut.isPending ? t("common.sending") : t("panels.group.post")}
                  </button>
                </div>
              )}
            </div>
          )}

          {panels.map((panel) => (
            <div key={panel.id} className={`cs-card ${groupMode && groupIds.includes(panel.id) ? "border-cs-cyan" : ""}`}>
              {groupMode && (
                <label className="flex flex-wrap items-center gap-2 mb-2 text-sm text-cs-text cursor-pointer">
                  <input
                    type="checkbox"
                    className="accent-cs-cyan"
                    checked={groupIds.includes(panel.id)}
                    onChange={() => setGroupIds((ids) =>
                      ids.includes(panel.id) ? ids.filter((x) => x !== panel.id) : [...ids, panel.id])}
                  />
                  <span className="flex-1 min-w-0">{t("panels.group.include")}<HelpTip k="help.panels.groupInclude" /></span>
                  {groupIds.includes(panel.id) && (
                    <span className="text-xs text-cs-cyan tabular-nums">#{groupIds.indexOf(panel.id) + 1}</span>
                  )}
                </label>
              )}
              <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-3">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-4 h-4 rounded-sm flex-shrink-0" style={{ background: panel.color }} />
                  <div className="min-w-0">
                    <h3 className="font-semibold text-cs-text truncate">{panel.name}</h3>
                    <p className="text-sm text-cs-muted truncate">{panel.title}</p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
                  {/* Button previews */}
                  <div className="hidden sm:flex gap-1">
                    {panel.buttons.map((b) => (
                      <span key={b.id} className={`text-xs text-cs-text px-2 py-0.5 rounded ${STYLE_COLORS[b.style] || "bg-gray-600"}`}>
                        {b.emoji} {b.label}
                      </span>
                    ))}
                  </div>

                  {/* Spawn input — пренася бутона на нов ред на телефон: главните
                      букви на бронята са по-широки и той излизаше от картата. */}
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="flex-1 min-w-[11rem] sm:flex-none sm:w-44">
                      <DiscordChannelSelect kind="text" ariaLabel={t("panels.spawnChannelAria")} value={spawnInputs[panel.id] || ""}
                        onChange={(v) => setSpawnInputs((s) => ({ ...s, [panel.id]: v }))} />
                    </div>
                    <button
                      className="cs-btn-primary py-1 px-2 text-xs flex items-center gap-1 disabled:opacity-40"
                      disabled={!spawnInputs[panel.id] || spawnMut.isPending}
                      onClick={() => spawnMut.mutate({ panelId: panel.id, channelId: spawnInputs[panel.id] })}
                    >
                      <Send className="w-3 h-3" aria-hidden="true" /> {t("common.postToChannel")}
                    </button>
                    <HelpTip k="help.panels.post" />
                  </div>

                  <button
                    aria-label={t("panels.edit")}
                    title={t("panels.edit")}
                    onClick={() => openEdit(panel)}
                    className="text-cs-muted hover:text-white transition-colors p-1"
                  >
                    <Pencil className="w-4 h-4" />
                  </button>

                  <button
                    aria-label={isPremium ? t("panels.duplicate") : t("panels.duplicatePremium")}
                    title={isPremium ? t("panels.duplicate") : t("panels.duplicatePremium")}
                    onClick={() => isPremium ? duplicateMut.mutate(panel.id) : window.dispatchEvent(new CustomEvent("premium-required", { detail: { error: t("panels.duplicateNeedsPremium"), featureLabel: t("panels.duplicateFeature") } }))}
                    disabled={duplicateMut.isPending}
                    className={`transition-colors p-1 disabled:opacity-40 ${isPremium ? "text-cs-cyan hover:opacity-80" : "text-cs-gold hover:text-cs-goldDim"}`}
                  >
                    <Copy className="w-4 h-4" />
                  </button>

                  <button
                    aria-label={t("panels.delete")}
                    title={t("panels.delete")}
                    className="text-danger hover:text-red-300 transition-colors p-1"
                    onClick={() => setConfirmState({
                      title: t("panels.delete"),
                      message: t("panels.deleteConfirm", { name: panel.name }),
                      onConfirm: () => { deleteMut.mutate(panel.id); setConfirmState(null); },
                    })}
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {panel.channelId && (
                <p className="text-xs text-success mt-2"><span aria-hidden="true">✅</span> {t("panels.activeIn")} <ChannelName id={panel.channelId} /></p>
              )}
            </div>
          ))}
        </div>
      )}

      {deleteMut.isError && (
        <div className="fixed bottom-4 right-4 bg-red-500/20 border border-red-500/30 text-danger text-sm px-4 py-3 rounded-lg z-50">
          ❌ {deleteMut.error?.response?.data?.error || t("panels.deleteFailed")}
        </div>
      )}

      {/* Create / Edit Modal */}
      <Modal
        open={isModalOpen}
        onClose={() => setEditing(null)}
        title={editing === "new" ? t("panels.new") : t("panels.edit")}
        maxWidth="max-w-2xl"
      >
            <form onSubmit={handleSubmit} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="block">
                  <span className="cs-label">{t("ui.internalNameReq")}<HelpTip k="help.panels.name" /></span>
                  <input className="cs-input" required maxLength={50} value={form.name}
                    onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
                    placeholder={t("panels.ph.supportPanel")} />
                </label>
                <label className="block">
                  <span className="cs-label">{t("panels.embedColor")}<HelpTip k="help.panels.color" /></span>
                  <input type="color" className="cs-input h-10 cursor-pointer" value={form.color}
                    onChange={(e) => setForm((f) => ({ ...f, color: e.target.value }))} />
                </label>
              </div>

              <label className="block">
                <span className="cs-label">{t("ui.embedTitleReq")}<HelpTip k="help.panels.title" /></span>
                <input className="cs-input" required value={form.title}
                  onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))}
                  placeholder={t("panels.ph.title")} />
              </label>

              <label className="block">
                <span className="cs-label">{t("panels.embedDescription")}<HelpTip k="help.panels.description" /></span>
                <textarea className="cs-input" rows={2} value={form.description}
                  onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))}
                  placeholder={t("panels.ph.clickButton")} />
              </label>

              <BannerPicker idPrefix="panel-banner" value={form.imageUrl}
                onChange={(v) => setForm((f) => ({ ...f, imageUrl: v }))} />

              {/* v60 — екипът, тагът, каналите, съобщенията и автоматизацията са във всяка
                  форма: различните форми тагват различни роли (заявка 15.12.2026). */}
              <p className="cs-card !p-3 !bg-cs-panel text-xs text-cs-dim" role="note">
                {t("panels.ticketSettingsMoved")}
              </p>

              {/* Buttons */}
              <div>
                {/* Начинът на показване живее ТУК, до самите опции — беше
                    заровен в свитата секция „Categories & Channels", където
                    никой не го намираше. Той диктува и тавана: Discord дава 25
                    опции в падащо меню и 25 бутона (5 реда × 5). */}
                <label className="block mb-3">
                  <span className="cs-label">{t("panels.displayStyle")}<HelpTip k="help.panels.displayStyle" /></span>
                  <select className="cs-select" value={form.buttonStyle}
                    onChange={(e) => setForm((f) => ({ ...f, buttonStyle: e.target.value }))}>
                    <option value="BUTTON">{t("panels.style.buttons")}</option>
                    <option value="DROPDOWN">{t("panels.style.dropdown")}</option>
                    <option value="THREAD">{t("panels.style.threads")}</option>
                  </select>
                  {/* Ботът показва меню само при 2+ опции (bot/src/utils/embed.js). */}
                  {form.buttonStyle === "DROPDOWN" && form.buttons.length === 1 && (
                    <p className="text-xs text-cs-cyan mt-1">{t("panels.style.dropdownSingle")}</p>
                  )}
                </label>

                <div className="flex flex-wrap items-center justify-between mb-2">
                  <span className="cs-label">
                    {form.buttonStyle === "DROPDOWN" ? t("panels.options") : t("panels.buttonsLabel")} ({form.buttons.length}/{MAX_PANEL_BUTTONS})<HelpTip k="help.panels.buttons" />
                  </span>
                  <button type="button" onClick={addButton}
                    disabled={form.buttons.length >= MAX_PANEL_BUTTONS}
                    className="text-cs-cyan hover:text-cs-cyan text-sm transition-colors disabled:opacity-40">
                    {form.buttonStyle === "DROPDOWN" ? t("panels.addOption") : t("panels.addButton")}
                  </button>
                </div>
                <div className="space-y-2">
                  {form.buttons.map((btn, i) => (
                    <div key={i} className="bg-cs-bg rounded-lg p-3 space-y-2">
                      <div className="flex gap-2 flex-wrap items-center">
                        <input className={`cs-input w-16 py-1 text-sm ${emojiLooksValid(btn.emoji) ? "" : "border-warning"}`}
                          value={btn.emoji}
                          aria-label={t("panels.btnEmoji", { n: i + 1 })}
                          aria-invalid={!emojiLooksValid(btn.emoji)}
                          onChange={(e) => updateButton(i, "emoji", e.target.value)}
                          placeholder={t("panels.ph.emoji")} />
                        <EmojiPicker
                          buttonLabel={t("emoji.pickForOption", { n: i + 1 })}
                          onSelect={(e) => updateButton(i, "emoji", e)}
                        />
                        <input className="cs-input flex-1 min-w-[100px] py-1 text-sm" value={btn.label}
                          aria-label={t("panels.btnLabel", { n: i + 1 })}
                          onChange={(e) => updateButton(i, "label", e.target.value)}
                          placeholder={t("panels.ph.buttonLabel")} required />
                        <select className="cs-input py-1 text-sm w-28" value={btn.style}
                          aria-label={t("panels.btnStyle", { n: i + 1 })}
                          onChange={(e) => updateButton(i, "style", e.target.value)}>
                          {BUTTON_STYLES.map((s) => <option key={s} value={s}>{t(`ui.style.${s}`)}</option>)}
                        </select>
                        {form.buttons.length > 1 && (
                          <button type="button" onClick={() => removeButton(i)}
                            aria-label={t("panels.btnRemove", { n: i + 1 })}
                            title={t("panels.removeButton")}
                            className="text-danger hover:text-red-300 transition-colors">
                            <Trash2 className="w-4 h-4" />
                          </button>
                        )}
                      </div>
                      {!emojiLooksValid(btn.emoji) && (
                        <p className="text-xs text-warning" role="alert">
                          {t("panels.emojiInvalid")}
                        </p>
                      )}
                      <div className="flex flex-wrap gap-2 items-center">
                        <label className="text-xs text-cs-muted whitespace-nowrap" htmlFor={`button-action-${i}`}>{t("panels.action")}</label>
                        <HelpTip k="help.panels.action" />
                        <select
                          id={`button-action-${i}`}
                          className="cs-input py-1 text-sm flex-1"
                          value={btn.formId || ""}
                          onChange={(e) => updateButton(i, "formId", e.target.value)}
                        >
                          <option value="">{t("panels.createDirect")}</option>
                          {forms.filter((f) => !f.isApplication).length > 0 && (
                            <optgroup label={t("panels.askFirst")}>
                              {forms.filter((f) => !f.isApplication).map((f) => (
                                <option key={f.id} value={f.id}>{f.name}</option>
                              ))}
                            </optgroup>
                          )}
                          {forms.filter((f) => f.isApplication).length > 0 && (
                            <optgroup label={t("panels.submitAsApp")}>
                              {forms.filter((f) => f.isApplication).map((f) => (
                                <option key={f.id} value={f.id}>{f.name}</option>
                              ))}
                            </optgroup>
                          )}
                        </select>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Без формите менюто „действие“ на бутона е празно — и изглежда, че форми няма. */}
              {formsFailed && <LoadFailed card={false} onRetry={refetchForms} message={t("panels.formsFailed")} />}

              {mutError && (
                <p className="text-danger text-sm">
                  ❌ {mutError?.response?.data?.error || t("common.operationFailed")}
                </p>
              )}

              <div className="flex justify-end gap-3 pt-2">
                <button type="button" onClick={() => setEditing(null)} className="cs-btn-ghost">{t("common.cancel")}</button>
                <button type="submit" className="cs-btn-primary" disabled={isPending}>
                  {isPending ? t("common.saving") : editing === "new" ? t("common.createPanel") : t("common.saveChanges")}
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
