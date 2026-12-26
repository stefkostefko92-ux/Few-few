// frontend/src/components/MemberSearch.jsx
// Търсене на човек в сървъра по име (през бота, до 10 резултата) — без списък на всички членове.
// Общо за разпределянето на тикети („Настройки“) и „Временни роли“.
import { useState } from "react";
import { useParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { searchServerMembers } from "../api";
import { useT } from "../contexts/I18nContext";

/** `onPick({ id, name })` при избор; `isTaken(id)` → бутонът му е изключен; `labelId` — видимият надпис. */
export default function MemberSearch({ onPick, isTaken = () => false, disabled = false, labelId, actionLabel }) {
  const { t } = useT();
  const { serverId } = useParams();
  const [query, setQuery] = useState("");
  const [searchFor, setSearchFor] = useState("");
  const people = useQuery({
    queryKey: ["memberSearch", serverId, searchFor],
    queryFn: () => searchServerMembers(serverId, searchFor),
    enabled: searchFor.length >= 2 && !disabled,
    retry: false,
  });

  // Същото име не сменя ключа на заявката → след грешка „Търси“ не правеше нищо (3.22.1).
  const search = () => {
    const name = query.trim();
    if (name.length < 2) return;
    if (name === searchFor) people.refetch();
    else setSearchFor(name);
  };

  return (
    <>
      <div className="flex flex-wrap gap-2">
        <input
          className="cs-input flex-1 min-w-[10rem]"
          aria-label={labelId ? undefined : t("tickets.manage.searchLabel")}
          aria-labelledby={labelId}
          placeholder={t("tickets.manage.searchLabel")}
          maxLength={32}
          value={query}
          disabled={disabled}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); search(); } }}
        />
        <button type="button" className="cs-btn-secondary" disabled={disabled || query.trim().length < 2} onClick={search}>{t("tickets.manage.search")}</button>
      </div>
      {searchFor.length >= 2 && (
        <ul className="divide-y divide-cs-border" aria-live="polite">
          {people.isLoading && <li className="py-2 text-sm text-cs-muted">{t("common.loading")}</li>}
          {people.isError && <li className="py-2 text-sm text-danger">{t("tickets.manage.error")}</li>}
          {people.data && people.data.members.length === 0 && <li className="py-2 text-sm text-cs-muted">{t("tickets.manage.noResults")}</li>}
          {(people.data?.members || []).map((m) => (
            <li key={m.id} className="py-2 flex items-center gap-3 min-w-0">
              <span className="flex-1 min-w-0 truncate text-sm text-cs-text">
                {m.name}{m.username && m.username !== m.name ? <span className="text-cs-muted"> · @{m.username}</span> : null}
              </span>
              <button type="button" className="cs-btn-secondary !py-1" disabled={disabled || isTaken(m.id)} onClick={() => onPick(m)}
                      aria-label={`${actionLabel || t("tickets.manage.add")} ${m.name}`}>
                {actionLabel || t("tickets.manage.add")}
              </button>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
