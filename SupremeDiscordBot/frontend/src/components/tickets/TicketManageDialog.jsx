// frontend/src/components/tickets/TicketManageDialog.jsx
// „Управлявай тикет“ — всичко, което персоналът прави с команди в канала на тикета, и от таблото
// (собственикът, 28.11.2026: „каквото може ботът, да го има в web панела“):
// приоритет (/ticket priority), освобождаване (/ticket unclaim), име (/rename),
// друг панел (/escalate), друга категория (/ticket move), добави/махни човек (/ticket add|remove).
import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Modal from "../Modal";
import { setTicketPriority, unclaimTicket, renameTicket, moveTicket, moveTicketCategory, ticketMember, searchServerMembers, getPanels } from "../../api";
import { useT } from "../../contexts/I18nContext";
import { useToast } from "../../contexts/ToastContext";
import HelpTip from "../HelpTip";
import DiscordChannelSelect from "../DiscordPicker";
import LoadFailed from "../LoadFailed";

const PRIORITIES = ["LOW", "NORMAL", "HIGH", "URGENT"];

function refusalText(code, t) {
  if (code === "PREMIUM_REQUIRED") return t("tickets.manage.premium");
  if (code === "BOT_ACTION_FAILED") return t("tickets.manage.botFailed");
  if (code === "TICKET_NOT_OPEN") return t("tickets.manage.closed");
  if (code === "NOT_A_MEMBER") return t("tickets.manage.noResults");
  if (code === "THREAD") return t("tickets.manage.categoryThread");
  if (code === "BAD_CATEGORY") return t("tickets.manage.categoryBad");
  if (code === "CATEGORY_FULL") return t("tickets.manage.categoryFull");
  if (code === "MOVE_NOT_SAVED") return t("tickets.manage.categoryNotSaved");
  if (code === "MOVED_CLOSED") return t("tickets.manage.categoryClosed");
  if (code === "BOT_TIMEOUT") return t("tickets.manage.slow");
  return t("tickets.manage.error");
}
const manageError = (err, t) => refusalText(err?.response?.data?.code, t);

/** Какво да знае човекът след местенето в друга категория: бележките на бота и дали има кой да управлява. */
function categoryNotes(result, t) {
  const warnings = Array.isArray(result?.warnings) ? result.warnings : [];
  const notes = ["people", "private", "partial", "nobody"].filter((w) => warnings.includes(w)).map((w) => t(`tickets.manage.warn.${w}`));
  if (!result?.teamRoleIds?.length && !warnings.includes("nobody")) notes.push(t("tickets.manage.categoryNoTeam"));
  return notes;
}

function Notes({ notes }) {
  return (
    <div role="status">
      {notes.length > 0 && (
        <ul className="mt-3 space-y-2">
          {notes.map((note) => <li key={note} className="text-sm text-warning">{note}</li>)}
        </ul>
      )}
    </div>
  );
}

export default function TicketManageDialog({ serverId, ticket, onClose }) {
  const { t } = useT();
  const toast = useToast();
  const qc = useQueryClient();
  const open = useRef(false);
  useEffect(() => { open.current = true; return () => { open.current = false; }; }, []);
  const refresh = () => qc.invalidateQueries({ queryKey: ["tickets", serverId] });
  // `ticket` е снимка от реда в таблицата. Записаното след отварянето се помни тук: иначе „Запази“
  // оставаше изключено точно за стария приоритет, а преместеният тикет не можеше да се върне в панела си.
  const [savedPriority, setSavedPriority] = useState(ticket.priority || "NORMAL");
  const [moved, setMoved] = useState(false);
  const [priority, setPriority] = useState(savedPriority);
  const [name, setName] = useState("");
  const [panelId, setPanelId] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [moveNotes, setMoveNotes] = useState([]);
  const [prioNotes, setPrioNotes] = useState([]);
  const [query, setQuery] = useState("");
  const [searchFor, setSearchFor] = useState("");

  const { data: panels = [], isLoadingError: panelsFailed, refetch: refetchPanels } = useQuery({ queryKey: ["panels", serverId], queryFn: () => getPanels(serverId) });
  const people = useQuery({
    queryKey: ["memberSearch", serverId, searchFor],
    queryFn: () => searchServerMembers(serverId, searchFor),
    enabled: searchFor.length >= 2,
    retry: false,
  });

  const onErr = (e) => toast.error(manageError(e, t));
  // Бележките остават в прозореца: известието изчезва след няколко секунди. Затворил ли го е човекът,
  // докато ботът мести, се казват като известие.
  const tell = (notes, show) => { if (open.current) show(notes); else if (notes.length) toast.error(notes.join(" ")); };
  const prio = useMutation({
    mutationFn: (value) => setTicketPriority(serverId, ticket.id, value),
    onMutate: () => setPrioNotes([]),
    onSuccess: (r, value) => {
      setSavedPriority(value);
      refresh();
      // 3.25.0: приоритетът може да има категория — тогава тикетът вече е там или отговорът казва защо не е.
      const to = r?.move;
      if (to?.ok) setMoved(true);
      toast.success(to?.ok ? t("tickets.manage.priorityMoved") : t("tickets.manage.prioritySaved"));
      if (to) tell(to.ok ? categoryNotes(to, t) : [`${t("tickets.manage.priorityNotMoved")} ${refusalText(to.code, t)}`], setPrioNotes);
    },
    onError: onErr,
  });
  const release = useMutation({ mutationFn: () => unclaimTicket(serverId, ticket.id), onSuccess: () => { toast.success(t("tickets.manage.released")); refresh(); onClose(); }, onError: onErr });
  const rename = useMutation({ mutationFn: () => renameTicket(serverId, ticket.id, name), onSuccess: (r) => { toast.success(t(r?.queued ? "tickets.manage.queued" : "tickets.manage.renamed")); setName(""); refresh(); }, onError: onErr });
  const move = useMutation({
    mutationFn: () => moveTicket(serverId, ticket.id, panelId),
    onSuccess: (r) => {
      if (r?.warnings?.length) toast.error(t("tickets.manage.movedWithWarnings"));
      else toast.success(t("tickets.manage.moved"));
      refresh();
      onClose();
    },
    onError: onErr,
  });
  const moveCategory = useMutation({
    mutationFn: () => moveTicketCategory(serverId, ticket.id, categoryId),
    onMutate: () => setMoveNotes([]),
    onSuccess: (r) => {
      toast.success(t("tickets.manage.categoryMoved"));
      setMoved(true);
      refresh();
      const notes = categoryNotes(r, t);
      if (notes.length) tell(notes, setMoveNotes);
      else onClose();
    },
    onError: onErr,
  });
  const member = useMutation({
    mutationFn: ({ userId, action }) => ticketMember(serverId, ticket.id, userId, action),
    onSuccess: (_d, v) => toast.success(t(v.action === "add" ? "tickets.manage.added" : "tickets.manage.removed", { name: v.name })),
    onError: onErr,
  });

  // Преместен в друга категория тикет може да се върне в собствения си панел.
  const otherPanels = (Array.isArray(panels) ? panels : []).filter((p) => p.id !== ticket.panelId || !!ticket.movedCategoryId || moved);
  const number = ticket.number != null ? String(ticket.number).padStart(4, "0") : ticket.id.slice(0, 6);
  const section = "border-t border-cs-border pt-4 mt-4";

  return (
    <Modal open onClose={onClose} title={t("tickets.manage.title", { number })} maxWidth="max-w-xl">
      <div>
        <label className="cs-label" htmlFor="tm-priority">{t("tickets.manage.priority")}<HelpTip k="help.ticketManage.priority" /></label>
        <div className="flex flex-wrap gap-2">
          <select id="tm-priority" className="cs-input flex-1 min-w-[10rem]" value={priority} onChange={(e) => setPriority(e.target.value)}>
            {PRIORITIES.map((p) => <option key={p} value={p}>{t(`priority.${p.toLowerCase()}`)}</option>)}
          </select>
          <button type="button" className="cs-btn-secondary" disabled={prio.isPending || priority === savedPriority} onClick={() => prio.mutate(priority)}>
            {t("tickets.manage.savePriority")}
          </button>
        </div>
        <Notes notes={prioNotes} />
      </div>

      {ticket.status === "CLAIMED" && (
        <div className={section}>
          <p className="text-sm text-cs-muted mb-2">{t("tickets.manage.releaseHint", { name: ticket.assignee?.username || "—" })}</p>
          <button type="button" className="cs-btn-secondary" disabled={release.isPending} onClick={() => release.mutate()}>{t("tickets.manage.release")}</button>
        </div>
      )}

      <div className={section}>
        <label className="cs-label" htmlFor="tm-name">{t("tickets.manage.rename")}<HelpTip k="help.ticketManage.rename" /></label>
        <div className="flex flex-wrap gap-2">
          <input id="tm-name" className="cs-input flex-1 min-w-[10rem]" maxLength={100} value={name} onChange={(e) => setName(e.target.value)} autoComplete="off" />
          <button type="button" className="cs-btn-secondary" disabled={rename.isPending || !name.trim()} onClick={() => rename.mutate()}>{t("tickets.manage.renameSave")}</button>
        </div>
      </div>

      {panelsFailed && <div className={section}><LoadFailed card={false} onRetry={refetchPanels} message={t("tickets.manage.panelsFailed")} /></div>}
      {otherPanels.length > 0 && (
        <div className={section}>
          <label className="cs-label" htmlFor="tm-move">{t("tickets.manage.move")}<HelpTip k="help.ticketManage.move" /></label>
          <div className="flex flex-wrap gap-2">
            <select id="tm-move" className="cs-input flex-1 min-w-[10rem]" value={panelId} onChange={(e) => setPanelId(e.target.value)}>
              <option value="">{t("tickets.manage.movePick")}</option>
              {otherPanels.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
            <button type="button" className="cs-btn-secondary" disabled={move.isPending || !panelId} onClick={() => move.mutate()}>{t("tickets.manage.moveSave")}</button>
          </div>
        </div>
      )}

      <div className={section}>
        <label className="cs-label" htmlFor="tm-category">{t("tickets.manage.category")}<HelpTip k="help.ticketManage.category" /></label>
        <div className="flex flex-wrap gap-2">
          <div className="flex-1 min-w-[10rem]">
            <DiscordChannelSelect id="tm-category" kind="category" value={categoryId} onChange={setCategoryId} />
          </div>
          <button type="button" className="cs-btn-secondary self-start" disabled={moveCategory.isPending || !categoryId} onClick={() => moveCategory.mutate()}>{t("tickets.manage.categorySave")}</button>
        </div>
        <Notes notes={moveNotes} />
      </div>

      <div className={section}>
        <p className="cs-label">{t("tickets.manage.people")}<HelpTip k="help.ticketManage.people" /></p>
        <form className="flex flex-wrap gap-2" onSubmit={(e) => { e.preventDefault(); setSearchFor(query.trim()); }}>
          <input className="cs-input flex-1 min-w-[10rem]" aria-label={t("tickets.manage.searchLabel")} placeholder={t("tickets.manage.searchLabel")} maxLength={32} value={query} onChange={(e) => setQuery(e.target.value)} />
          <button type="submit" className="cs-btn-secondary" disabled={query.trim().length < 2}>{t("tickets.manage.search")}</button>
        </form>
        {searchFor.length >= 2 && (
          <ul className="mt-3 divide-y divide-cs-border" aria-live="polite">
            {people.isLoading && <li className="py-2 text-sm text-cs-muted">{t("common.loading")}</li>}
            {people.isError && <li className="py-2 text-sm text-danger">{t("tickets.manage.error")}</li>}
            {people.data && people.data.members.length === 0 && <li className="py-2 text-sm text-cs-muted">{t("tickets.manage.noResults")}</li>}
            {(people.data?.members || []).map((m) => (
              <li key={m.id} className="py-2 flex flex-wrap items-center justify-between gap-2">
                <span className="min-w-0 break-words text-sm text-cs-text">{m.name}{m.username && m.username !== m.name ? <span className="text-cs-dim"> @{m.username}</span> : null}</span>
                <span className="flex gap-2">
                  <button type="button" className="cs-btn-ghost cs-btn-sm" disabled={member.isPending} onClick={() => member.mutate({ userId: m.id, action: "add", name: m.name })}>{t("tickets.manage.add")}</button>
                  <button type="button" className="cs-btn-ghost cs-btn-sm text-danger" disabled={member.isPending} onClick={() => member.mutate({ userId: m.id, action: "remove", name: m.name })}>{t("tickets.manage.remove")}</button>
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="flex justify-end pt-4 mt-4 border-t border-cs-border">
        <button type="button" className="cs-btn-secondary" onClick={onClose}>{t("common.close")}</button>
      </div>
    </Modal>
  );
}
