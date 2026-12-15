// frontend/src/components/settings/ServerCards.jsx
// Картите на страницата „Настройки“: канали за тикетите, език на бота,
// разпределяне на тикети и собствен бот. Всичко друго, което живееше тук до
// 12.11.2026, има своя страница (Посрещане и роли, Дневник, AI отговори).
import { Hash, Globe, RefreshCw, Bot } from "../icons";
import DiscordChannelSelect, { RoleField } from "../DiscordPicker";
import SettingsCard from "./SettingsCard";
import { useT } from "../../contexts/I18nContext";
import { LANGUAGE_OPTIONS } from "../../i18n/dashboard";
import HelpTip from "../HelpTip";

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
        <RoleField className="block max-w-md" label={t("ui.supportRole")} help="help.server.roundRobinRole" value={form.roundRobinRoleId} onChange={(v) => set("roundRobinRoleId", v)} requireAssignable={false} />
      )}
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
