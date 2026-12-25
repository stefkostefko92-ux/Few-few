// frontend/src/pages/TempRolesPage.jsx
// 3.20.0 — временни роли: кой каква роля има, докога, и подреждане по роля или по оставащо време.
// Дали може да се даде или махне решава ботът (същият път като /tr); тук идва код, който се превежда.
// Правилата за сортиране и време са в lib/tempRoles.js. Критерии: docs/TEMP_ROLES_SPEC.md (ВР5).
import { useEffect, useId, useMemo, useState } from "react";
import { useParams } from "react-router-dom";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Plus, Trash2, Pencil, Clock, ChevronUp, ChevronDown, ChevronLeft, ChevronRight } from "../components/icons";
import { getTempRoles, giveTempRole, removeTempRole } from "../api";
import Modal from "../components/Modal";
import EmptyState from "../components/EmptyState";
import ConfirmDialog from "../components/ConfirmDialog";
import PageHeader from "../components/PageHeader";
import HelpTip from "../components/HelpTip";
import MemberName, { useMemberNames } from "../components/MemberName";
import MemberSearch from "../components/MemberSearch";
import { RoleDot, RoleField, useGuildDirectory } from "../components/DiscordPicker";
import { useT } from "../contexts/I18nContext";
import { useToast } from "../contexts/ToastContext";
import { dateTime } from "../utils/timeAgo";
import { sortTempRoles, nextSort, timeLeft, hoursLeft, hoursValid, DURATION_PRESETS, MAX_HOURS, PAGE_SIZE, TEMP_ROLE_CODES } from "../lib/tempRoles";

const TICK_MS = 30_000;
const SORTS = [["role", "temp.col.role"], ["left", "temp.col.left"]];
const KNOWN_ERRORS = new Set([...TEMP_ROLE_CODES, "NOT_FOUND"]);

/** Кодът от сървъра → изречение на езика на човека; непознат или без отговор → „опитайте пак“. */
const errorText = (t, code) => t(`temp.err.${KNOWN_ERRORS.has(code) ? code : "UNAVAILABLE"}`);
const codeOf = (err) => err?.response?.data?.code;

/** Часът, преизчисляван на половин минута — оставащото време тече без презареждане. */
function useNow() {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), TICK_MS);
    return () => clearInterval(id);
  }, []);
  return now;
}

/** Роля по име и цвят. Без каталог (ботът мълчи) не твърдим, че е изтрита — показваме краткото ID. */
function RoleLabel({ id, role, known }) {
  const { t } = useT();
  return (
    <span className="inline-flex items-center gap-2 min-w-0 max-w-full" title={id}>
      <RoleDot color={role?.color} />
      <span className="truncate">{role?.name || (known ? t("temp.deletedRole") : `@…${id.slice(-6)}`)}</span>
    </span>
  );
}

function TimeLeft({ item, now }) {
  const { t, lang } = useT();
  const left = timeLeft(new Date(item.expiresAt).getTime() - now, t);
  if (!left && item.lastError) {
    return <span className="text-sm text-warning">{t("temp.stuck", { reason: errorText(t, item.lastError) })}</span>;
  }
  return (
    <span className="block">
      <span className="block text-cs-text font-semibold">{left || t("temp.removing")}</span>
      <span className="block text-xs text-cs-muted">{t("temp.ends", { date: dateTime(item.expiresAt, lang) })}</span>
      {left && !item.applied && <span className="block text-xs text-warning">{t("temp.unconfirmed")}</span>}
    </span>
  );
}

function SortIcon({ active, dir }) {
  const Icon = active && dir === "desc" ? ChevronDown : ChevronUp;
  return <Icon className={`w-3.5 h-3.5 ${active ? "text-cs-cyan" : "opacity-30"}`} aria-hidden="true" />;
}

function RowActions({ item, name, roleName, onChange, onRemove }) {
  const { t } = useT();
  const who = `${name || item.userId}, ${roleName || item.roleId}`;
  return (
    <span className="inline-flex items-center gap-1">
      <button type="button" className="cs-btn-ghost !p-2" onClick={() => onChange(item)} title={t("temp.change")} aria-label={`${t("temp.change")}: ${who}`}>
        <Pencil className="w-4 h-4" aria-hidden="true" />
      </button>
      <button type="button" className="cs-btn-ghost !p-2 text-danger" onClick={() => onRemove(item)} title={t("temp.remove")} aria-label={`${t("temp.remove")}: ${who}`}>
        <Trash2 className="w-4 h-4" aria-hidden="true" />
      </button>
    </span>
  );
}

function HoursField({ hours, onChange, now }) {
  const { t, lang } = useT();
  const id = useId();
  const noteId = `${id}-note`;
  const valid = hoursValid(hours);
  return (
    <div>
      <label htmlFor={id} className="cs-label">{t("temp.hours")}<HelpTip k="help.temp.hours" /></label>
      <input id={id} type="number" inputMode="numeric" min={1} max={MAX_HOURS} step={1} className="cs-input"
             value={hours} aria-describedby={noteId} aria-invalid={!valid} onChange={(e) => onChange(e.target.value)} />
      <div className="flex flex-wrap items-center gap-2 mt-2">
        {DURATION_PRESETS.map((p) => (
          <button key={p.hours} type="button" aria-pressed={Number(hours) === p.hours}
                  className={Number(hours) === p.hours ? "cs-btn-secondary cs-btn-sm" : "cs-btn-ghost cs-btn-sm"}
                  onClick={() => onChange(String(p.hours))}>
            {t(p.label)}
          </button>
        ))}
      </div>
      <p id={noteId} className={`text-xs mt-1.5 ${valid ? "text-cs-muted" : "text-danger"}`}>
        {valid
          ? t("temp.until", { date: dateTime(now + Number(hours) * 3_600_000, lang) })
          : t("temp.hours.range", { max: MAX_HOURS })}
      </p>
    </div>
  );
}

/** Даване (`item` = null) и смяна на времето — един и същ запис: времето се брои от запазването. */
function GrantModal({ item, itemName, roleLabel, onClose, onSaved }) {
  const { serverId } = useParams();
  const { t } = useT();
  const now = useNow();
  const memberLabel = useId();
  const [member, setMember] = useState(null);
  const [roleId, setRoleId] = useState("");
  const [hours, setHours] = useState(() => String(item ? hoursLeft(item.expiresAt, Date.now()) : 24));
  const userId = item?.userId || member?.id;
  const role = item?.roleId || roleId;
  const save = useMutation({
    mutationFn: () => giveTempRole(serverId, { userId, roleId: role, hours: Number(hours) }),
    onSuccess: onSaved,
  });

  return (
    <Modal open title={t(item ? "temp.modal.change" : "temp.modal.give")} onClose={onClose}>
      <form className="space-y-5" onSubmit={(e) => { e.preventDefault(); save.mutate(undefined, { onSuccess: onClose }); }}>
        {item ? (
          <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-cs-text min-w-0">
            <span className="font-semibold truncate">{itemName}</span>{roleLabel}
          </p>
        ) : (
          <>
            <div className="space-y-2">
              <span id={memberLabel} className="cs-label">{t("temp.member")}<HelpTip k="help.temp.member" /></span>
              {member ? (
                <div className="flex items-center gap-3 rounded-lg border border-cs-border px-3 py-2 min-w-0">
                  <span className="flex-1 min-w-0 truncate text-sm text-cs-text" title={member.id}>{member.name}</span>
                  <button type="button" className="cs-btn-ghost cs-btn-sm" onClick={() => setMember(null)}>{t("temp.member.change")}</button>
                </div>
              ) : (
                <MemberSearch onPick={setMember} labelId={memberLabel} />
              )}
            </div>
            <RoleField label={t("temp.role")} help="help.temp.role" value={roleId} onChange={setRoleId} />
          </>
        )}
        <HoursField hours={hours} onChange={setHours} now={now} />
        {save.isError && <p className="text-sm text-danger" role="alert">{errorText(t, codeOf(save.error))}</p>}
        <div className="flex justify-end gap-3">
          <button type="button" className="cs-btn-secondary" onClick={onClose}>{t("common.cancel")}</button>
          <button type="submit" className="cs-btn-primary" disabled={save.isPending || !userId || !role || !hoursValid(hours)}>
            {save.isPending ? t("common.working") : t(item ? "common.save" : "temp.give")}
          </button>
        </div>
      </form>
    </Modal>
  );
}

export default function TempRolesPage() {
  const { serverId } = useParams();
  const { t, lang } = useT();
  const toast = useToast();
  const qc = useQueryClient();
  const now = useNow();
  const filterId = useId();
  const [sort, setSort] = useState({ key: "left", dir: "asc" });
  const [roleFilter, setRoleFilter] = useState("");
  const [page, setPage] = useState(1);
  const [editing, setEditing] = useState(null); // null | "new" | ред
  const [removing, setRemoving] = useState(null);

  const queryKey = ["temp-roles", serverId];
  const list = useQuery({ queryKey, queryFn: () => getTempRoles(serverId), refetchInterval: 60_000 });
  const directory = useGuildDirectory();
  const roles = useMemo(() => new Map((directory.data?.roles || []).map((r) => [r.id, r])), [directory.data]);
  const rolesKnown = !!directory.data?.roles;
  const roleName = (id) => roles.get(id)?.name;

  const items = useMemo(() => list.data?.items || [], [list.data]);
  const roleIds = useMemo(() => [...new Set(items.map((i) => i.roleId))], [items]);
  // Последният ред на избраната роля си е отишъл → филтърът пада сам, вместо да скрие всичко.
  const filter = roleIds.includes(roleFilter) ? roleFilter : "";
  const sorted = useMemo(
    () => sortTempRoles(filter ? items.filter((i) => i.roleId === filter) : items, sort, (id) => roles.get(id)?.name, lang),
    [items, filter, sort, roles, lang],
  );
  const pages = Math.max(1, Math.ceil(sorted.length / PAGE_SIZE));
  const current = Math.min(page, pages);
  const shown = useMemo(() => sorted.slice((current - 1) * PAGE_SIZE, current * PAGE_SIZE), [sorted, current]);
  const nameIds = useMemo(() => shown.flatMap((i) => [i.userId, i.grantedById]), [shown]);
  const names = useMemberNames(nameIds);
  const nameOf = (id) => names[id] || `@…${String(id).slice(-6)}`;

  const refresh = () => qc.invalidateQueries({ queryKey });
  const sortBy = (key) => { setSort((s) => nextSort(s, key)); setPage(1); };
  const remove = useMutation({
    mutationFn: (item) => removeTempRole(serverId, item.id),
    onSuccess: () => toast.success(t("temp.removed")),
    onError: (err) => toast.error(errorText(t, codeOf(err))),
    onSettled: () => { setRemoving(null); refresh(); },
  });
  const saved = (r) => {
    refresh();
    toast.success(t(r.extended ? "temp.changed" : r.hadRole ? "temp.givenHad" : "temp.given"));
  };

  const roleCell = (id) => <RoleLabel id={id} role={roles.get(id)} known={rolesKnown} />;
  const actions = (item) => (
    <RowActions item={item} name={names[item.userId]} roleName={roleName(item.roleId)} onChange={setEditing} onRemove={setRemoving} />
  );
  const sortButton = ([key, label], className) => (
    <button type="button" className={className} onClick={() => sortBy(key)}>
      {t(label)} <SortIcon active={sort.key === key} dir={sort.dir} />
    </button>
  );

  return (
    <div className="p-4 sm:p-6 lg:p-8 max-w-6xl">
      <PageHeader
        title={t("temp.title")}
        subtitle={t("temp.subtitle")}
        actions={(
          <button type="button" onClick={() => setEditing("new")} className="cs-btn-primary cs-btn-sm flex items-center gap-2">
            <Plus className="w-4 h-4" aria-hidden="true" /> {t("temp.give")}
          </button>
        )}
      />

      {list.isLoading ? (
        <div className="space-y-2">{Array.from({ length: 4 }).map((_, i) => (
          <div key={i} className="cs-card h-16 animate-pulse bg-cs-panel" />))}
        </div>
      ) : list.isError && !list.data ? (
        <EmptyState icon={Clock} title={t("temp.loadFailed")} ctaLabel={t("common.retry")} onCtaClick={() => list.refetch()} />
      ) : items.length === 0 ? (
        <EmptyState icon={Clock} title={t("temp.empty.title")} description={t("temp.empty.body")} ctaLabel={t("temp.give")} onCtaClick={() => setEditing("new")} />
      ) : (
        <>
          <div className="flex flex-wrap items-end justify-between gap-4 mb-4">
            <div className="w-full sm:w-72">
              <label htmlFor={filterId} className="cs-label">{t("temp.filter")}<HelpTip k="help.temp.filter" /></label>
              <select id={filterId} className="cs-select" value={filter} onChange={(e) => { setRoleFilter(e.target.value); setPage(1); }}>
                <option value="">{t("temp.filter.all")}</option>
                {[...roleIds].sort((a, b) => (roleName(a) || "\uffff").localeCompare(roleName(b) || "\uffff", lang)).map((id) => (
                  <option key={id} value={id}>{roleName(id) || (rolesKnown ? t("temp.deletedRole") : `@…${id.slice(-6)}`)}</option>
                ))}
              </select>
            </div>
            <p className="text-sm text-cs-muted" role="status">{t("temp.count", { n: sorted.length })}</p>
          </div>

          {/* Телефон: картички със същото подреждане — таблица с пет колони там реже имената. */}
          <div className="md:hidden">
            <div className="flex flex-wrap gap-2 mb-3">
              {SORTS.map((s) => (
                <span key={s[0]}>{sortButton(s, `${sort.key === s[0] ? "cs-btn-secondary" : "cs-btn-ghost"} cs-btn-sm inline-flex items-center gap-1`)}</span>
              ))}
            </div>
            <ul className="space-y-2">
              {shown.map((item) => (
                <li key={item.id} className="cs-card !p-4 flex items-start justify-between gap-3">
                  <div className="min-w-0 flex-1 space-y-1.5 text-sm">
                    <MemberName id={item.userId} names={names} className="block truncate font-semibold text-cs-text" />
                    <div className="text-cs-muted min-w-0">{roleCell(item.roleId)}</div>
                    <TimeLeft item={item} now={now} />
                    {item.grantedById && (
                      <p className="text-xs text-cs-muted truncate">{t("temp.col.by")}: <MemberName id={item.grantedById} names={names} /></p>
                    )}
                  </div>
                  {actions(item)}
                </li>
              ))}
            </ul>
          </div>

          <div className="hidden md:block cs-card !p-0 overflow-x-auto">
            <table className="cs-table">
              <thead>
                <tr>
                  <th scope="col">{t("temp.col.member")}</th>
                  {SORTS.map((s) => (
                    <th key={s[0]} scope="col" aria-sort={sort.key === s[0] ? (sort.dir === "asc" ? "ascending" : "descending") : "none"}>
                      {sortButton(s, "inline-flex items-center gap-1 min-h-[32px] uppercase tracking-[inherit] hover:text-cs-text")}
                    </th>
                  ))}
                  <th scope="col">{t("temp.col.by")}</th>
                  <th scope="col" className="!text-right">{t("temp.col.actions")}</th>
                </tr>
              </thead>
              <tbody>
                {shown.map((item) => (
                  <tr key={item.id}>
                    <td className="max-w-[14rem]"><MemberName id={item.userId} names={names} className="block truncate text-cs-text font-semibold" /></td>
                    <td className="max-w-[14rem]">{roleCell(item.roleId)}</td>
                    <td className="max-w-[18rem]"><TimeLeft item={item} now={now} /></td>
                    <td className="max-w-[12rem]">{item.grantedById ? <MemberName id={item.grantedById} names={names} className="block truncate text-cs-muted" /> : "—"}</td>
                    <td className="text-right whitespace-nowrap">{actions(item)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {pages > 1 && (
            <div className="flex items-center justify-between mt-6 text-sm text-cs-muted">
              <span>{t("common.pageOf", { page: current, total: pages })}</span>
              <div className="flex gap-2">
                <button type="button" onClick={() => setPage(current - 1)} disabled={current === 1} className="cs-btn-ghost py-1 px-3 disabled:opacity-40 flex items-center gap-1">
                  <ChevronLeft className="w-4 h-4" aria-hidden="true" /> {t("common.prev")}
                </button>
                <button type="button" onClick={() => setPage(current + 1)} disabled={current === pages} className="cs-btn-ghost py-1 px-3 disabled:opacity-40 flex items-center gap-1">
                  {t("common.next")} <ChevronRight className="w-4 h-4" aria-hidden="true" />
                </button>
              </div>
            </div>
          )}
        </>
      )}

      {editing && (
        <GrantModal
          item={editing === "new" ? null : editing}
          itemName={editing === "new" ? "" : nameOf(editing.userId)}
          roleLabel={editing === "new" ? null : roleCell(editing.roleId)}
          onClose={() => setEditing(null)}
          onSaved={saved}
        />
      )}
      {removing && (
        <ConfirmDialog
          open
          title={t("temp.confirm.title")}
          message={t("temp.confirm.body", { name: nameOf(removing.userId), role: roleName(removing.roleId) || t("temp.deletedRole") })}
          confirmLabel={t("temp.remove")}
          destructive
          loading={remove.isPending}
          onConfirm={() => remove.mutate(removing)}
          onCancel={() => setRemoving(null)}
        />
      )}
    </div>
  );
}
