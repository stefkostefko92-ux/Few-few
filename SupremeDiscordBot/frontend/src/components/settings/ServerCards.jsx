// frontend/src/components/settings/ServerCards.jsx
// Картите на страницата „Настройки“: канали за тикетите, език на бота,
// разпределяне на тикети, срок на транскриптите и собствен бот. Всичко друго,
// което живееше тук до 12.11.2026, има своя страница (Посрещане и роли, Дневник).
import { useState } from "react";
import { useParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { Hash, Globe, RefreshCw, Bot, Clock, ChevronUp, ChevronDown, X } from "../icons";
import DiscordChannelSelect from "../DiscordPicker";
import SettingsCard from "./SettingsCard";
import { useT } from "../../contexts/I18nContext";
import { LANGUAGE_OPTIONS } from "../../i18n/dashboard";
import HelpTip from "../HelpTip";
import MemberName, { useMemberNames } from "../MemberName";
import { searchServerMembers } from "../../api";
import { RETENTION_FREE, RETENTION_PAID_EXTRA, RETENTION_FOREVER, ROUND_ROBIN_MAX, isStandardRetention } from "./fields";

export function TicketChannelsCard({ form, set }) {
  const { t } = useT();
  return (
    <SettingsCard icon={Hash} title={t("settings.general")} description={t("settings.general.desc")}>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <label className="block">
          <span className="cs-label">{t("settings.logChannel")}<HelpTip k="help.server.logChannel" /></span>
          <DiscordChannelSelect kind="text" value={form.logChannelId} onChange={(v) => set("logChannelId", v)} />
        </label>
        <label className="block">
          <span className="cs-label">{t("settings.archiveChannel")}<HelpTip k="help.server.archiveChannel" /></span>
          <DiscordChannelSelect kind="text" value={form.archiveChannelId} onChange={(v) => set("archiveChannelId", v)} />
        </label>
      </div>
    </SettingsCard>
  );
}

export function BotLanguageCard({ form, set }) {
  const { t } = useT();
  return (
    <SettingsCard icon={Globe} title={t("language.botForServer")} description={t("language.botForServer.hint")}>
      <label className="block max-w-xs">
        <span className="cs-label">{t("language.label")}<HelpTip k="help.server.language" /></span>
        <select className="cs-input" value={form.language} onChange={(e) => set("language", e.target.value)}>
          {LANGUAGE_OPTIONS.map((o) => (
            <option key={o.code} value={o.code}>{o.label}</option>
          ))}
        </select>
      </label>
    </SettingsCard>
  );
}

export function RoundRobinCard({ form, set, isPremium }) {
  const { t } = useT();
  return (
    <SettingsCard
      icon={RefreshCw}
      iconClass="text-blue-400"
      title={t("settings.rr.title")}
      lockedLabel={isPremium ? null : t("verify.premiumOnly")}
    >
      <label className="flex flex-wrap items-center gap-3 cursor-pointer">
        <input
          type="checkbox"
          className="w-4 h-4 rounded accent-discord-500"
          checked={form.roundRobinEnabled}
          onChange={(e) => set("roundRobinEnabled", e.target.checked)}
          disabled={!isPremium}
          tabIndex={isPremium ? undefined : -1}
        />
        <span className="flex-1 min-w-0 text-sm text-cs-text">{t("settings.rr.toggle")}<HelpTip k="help.server.roundRobin" /></span>
      </label>

      {form.roundRobinEnabled && (
        <StaffList ids={form.roundRobinStaffIds} legacyRole={form.roundRobinLegacyRole} onChange={(v) => set("roundRobinStaffIds", v)} disabled={!isPremium} />
      )}
    </SettingsCard>
  );
}

// Р3.2 (3.17.0): хората, които поемат тикетите на ред. Търсене по име през
// бота (до 10 резултата), без списък на всички членове; пазят се само ID-та.
function StaffList({ ids, legacyRole, onChange, disabled }) {
  const { t } = useT();
  const { serverId } = useParams();
  const [query, setQuery] = useState("");
  const [searchFor, setSearchFor] = useState("");
  const names = useMemberNames(ids);
  const people = useQuery({
    queryKey: ["memberSearch", serverId, searchFor],
    queryFn: () => searchServerMembers(serverId, searchFor),
    enabled: searchFor.length >= 2 && !disabled,
    retry: false,
  });
  const full = ids.length >= ROUND_ROBIN_MAX;
  const add = (id) => { if (!ids.includes(id) && !full) onChange([...ids, id]); };
  const remove = (id) => onChange(ids.filter((x) => x !== id));
  const move = (i, d) => {
    const j = i + d;
    if (j < 0 || j >= ids.length) return;
    const next = [...ids];
    [next[i], next[j]] = [next[j], next[i]];
    onChange(next);
  };

  return (
    <div className="space-y-3">
      <span className="cs-label">{t("settings.rr.staff")}<HelpTip k="help.server.roundRobinRole" /></span>
      {/* К10.3: тикети получават само хора с поддръжна роля на панела/формата. */}
      <p className="text-xs text-cs-muted">{t("settings.rr.supportOnly")}</p>
      {legacyRole && ids.length === 0 && (
        <p role="status" className="text-sm text-warning bg-warning/10 border border-warning/30 rounded-lg p-3">{t("settings.rr.migrate")}</p>
      )}
      {ids.length === 0 ? (
        <p className="text-sm text-cs-muted">{t("settings.rr.empty")}</p>
      ) : (
        <ol className="space-y-1.5">
          {ids.map((id, i) => (
            <li key={id} className="flex items-center gap-2 rounded-lg border border-cs-border px-3 py-2 min-w-0">
              <span className="text-xs text-cs-dim w-6 flex-none tabular-nums">{i + 1}.</span>
              <MemberName id={id} names={names} className="flex-1 min-w-0 truncate text-sm text-cs-text" />
              <button type="button" className="cs-btn-ghost !p-1.5" onClick={() => move(i, -1)} disabled={disabled || i === 0} aria-label={`${t("settings.rr.up")} ${names[id] || id}`}><ChevronUp className="w-4 h-4" aria-hidden="true" /></button>
              <button type="button" className="cs-btn-ghost !p-1.5" onClick={() => move(i, 1)} disabled={disabled || i === ids.length - 1} aria-label={`${t("settings.rr.down")} ${names[id] || id}`}><ChevronDown className="w-4 h-4" aria-hidden="true" /></button>
              <button type="button" className="cs-btn-ghost !p-1.5 text-danger" onClick={() => remove(id)} disabled={disabled} aria-label={`${t("tickets.manage.remove")} ${names[id] || id}`}><X className="w-4 h-4" aria-hidden="true" /></button>
            </li>
          ))}
        </ol>
      )}
      {full ? (
        <p className="text-xs text-cs-muted">{t("settings.rr.full")}</p>
      ) : (
        <div className="flex flex-wrap gap-2">
          <input
            className="cs-input flex-1 min-w-[10rem]"
            aria-label={t("tickets.manage.searchLabel")}
            placeholder={t("tickets.manage.searchLabel")}
            maxLength={32}
            value={query}
            disabled={disabled}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); setSearchFor(query.trim()); } }}
          />
          <button type="button" className="cs-btn-secondary" disabled={disabled || query.trim().length < 2} onClick={() => setSearchFor(query.trim())}>{t("tickets.manage.search")}</button>
        </div>
      )}
      {!full && searchFor.length >= 2 && (
        <ul className="divide-y divide-cs-border" aria-live="polite">
          {people.isLoading && <li className="py-2 text-sm text-cs-muted">{t("common.loading")}</li>}
          {people.isError && <li className="py-2 text-sm text-danger">{t("tickets.manage.error")}</li>}
          {people.data && people.data.members.length === 0 && <li className="py-2 text-sm text-cs-muted">{t("tickets.manage.noResults")}</li>}
          {(people.data?.members || []).map((m) => (
            <li key={m.id} className="py-2 flex items-center gap-3 min-w-0">
              <span className="flex-1 min-w-0 truncate text-sm text-cs-text">
                {m.name}{m.username && m.username !== m.name ? <span className="text-cs-muted"> · @{m.username}</span> : null}
              </span>
              <button type="button" className="cs-btn-secondary !py-1" disabled={disabled || ids.includes(m.id)} onClick={() => add(m.id)}>{t("tickets.manage.add")}</button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

// Р3.3 (3.17.0): колко дълго затворените тикети пазят транскрипта си.
export function TranscriptRetentionCard({ form, set, isPremium }) {
  const { t } = useT();
  const days = (n) => t("settings.retention.days", { n });
  const paid = [...RETENTION_PAID_EXTRA.map((n) => ({ value: String(n), label: days(n) })), { value: RETENTION_FOREVER, label: t("settings.retention.forever") }];
  return (
    <SettingsCard icon={Clock} title={t("settings.retention.title")} description={t("settings.retention.desc")}>
      <label className="block max-w-xs">
        <span className="cs-label">{t("settings.retention.label")}<HelpTip k="help.server.retention" /></span>
        <select className="cs-input" value={form.archiveRetentionDays} onChange={(e) => set("archiveRetentionDays", e.target.value)}>
          {/* KD2: срок, зададен от поддръжката (напр. 60), се вижда както е, вместо „7 дни“. */}
          {!isStandardRetention(form.archiveRetentionDays) && (
            <option value={form.archiveRetentionDays}>{days(form.archiveRetentionDays)}</option>
          )}
          {RETENTION_FREE.map((n) => <option key={n} value={String(n)}>{days(n)}</option>)}
          {paid.map((o) => (
            <option key={o.value} value={o.value} disabled={!isPremium}>
              {isPremium ? o.label : t("settings.retention.premium", { label: o.label })}
            </option>
          ))}
        </select>
      </label>
    </SettingsCard>
  );
}

// Заключваше се по плана Premium, а полетата се пращат (и бекендът ги приема)
// само при hasWhiteLabel — Premium клиент попълваше токен, виждаше „Saved“ и
// нищо не се записваше (одит 26.09.2026).
export function WhiteLabelCard({ form, set, hasWhiteLabel }) {
  const { t } = useT();
  const off = !hasWhiteLabel;
  return (
    <SettingsCard
      icon={Bot}
      iconClass="text-purple-400"
      title={t("settings.wl.title")}
      description={t("settings.wl.desc")}
      lockedLabel={off ? t("settings.wl.plan") : null}
    >
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <label className="block">
          <span className="cs-label">{t("settings.customBotName")}<HelpTip k="help.server.botName" /></span>
          <input
            className="cs-input"
            placeholder={t("ui.ph.botName")}
            value={form.customBotName}
            onChange={(e) => set("customBotName", e.target.value)}
            disabled={off}
            tabIndex={off ? -1 : undefined}
          />
        </label>
        <label className="block">
          <span className="cs-label">{t("settings.customBotAvatar")}<HelpTip k="help.server.botAvatar" /></span>
          <input
            className="cs-input"
            placeholder="https://example.com/avatar.png"
            value={form.customBotAvatar}
            onChange={(e) => set("customBotAvatar", e.target.value)}
            disabled={off}
            tabIndex={off ? -1 : undefined}
          />
        </label>
      </div>
      <label className="block">
        <span className="cs-label">{t("settings.customBotToken")}<HelpTip k="help.server.botToken" /></span>
        <input
          className="cs-input font-mono text-sm"
          type="password"
          placeholder={t("ui.ph.tokenUpdate")}
          value={form.customBotToken}
          onChange={(e) => set("customBotToken", e.target.value)}
          autoComplete="off"
          disabled={off}
          tabIndex={off ? -1 : undefined}
        />
      </label>
    </SettingsCard>
  );
}
