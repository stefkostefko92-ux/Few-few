// frontend/src/components/TicketSettingsFields.jsx
// v60 — настройките на тикета живеят във ФОРМАТА (docs/FORM_TICKET_SETTINGS_SPEC.md).
// Заявка на собственика (15.12.2026): „тези неща трябва да са във всяка една forms, не в
// панелите, защото различна форма може да трябва да тагва различни роли.“
//
// Секциите са преместени едно към едно от редактора на панела. `value` е обектът от
// components/ticketSettings.js (TICKET_UI_DEFAULTS); `onChange` получава функция
// (стари → нови), за да не губи бързи поредни промени.
import DiscordChannelSelect, { RoleField } from "./DiscordPicker";
import { AlertTriangle } from "./icons";
import { PremiumBadge } from "./PremiumBadge";
import { useT } from "../contexts/I18nContext";
import HelpTip from "./HelpTip";
import { PRIORITY_LEVELS, ROLE_LIMITS, gateRoleOverlap, priorityPingOutside } from "./ticketSettings";

const PING_MODES = ["SUPPORT", "CUSTOM", "NONE"];
const csvIds = (s) => (s || "").split(",").map((x) => x.trim()).filter(Boolean);

function PingWarn({ children }) {
  return (
    <p className="text-xs text-warning flex items-start gap-1.5" role="status">
      <AlertTriangle className="w-3.5 h-3.5 flex-shrink-0 mt-0.5" aria-hidden="true" />
      <span>{children}</span>
    </p>
  );
}

/**
 * „Екип и тагване“ — кой вижда тикета и кого ботът тагва при отваряне.
 * Тагът НЕ дава достъп: роля извън поддръжката/наблюдателите няма да вижда
 * тикета, затова се предупреждава, вместо достъпът да се разширява тихо.
 * В панел с нишки ботът тагва само ролите за поддръжка. Формата може да е в няколко
 * панела с различен вид, затова случаят „само наблюдател“ получава отделна бележка.
 */
function TeamPingSection({ value, set, t }) {
  const support = csvIds(value.supportRoleIds);
  const observers = csvIds(value.observerRoleIds);
  const custom = csvIds(value.pingRoleIds);
  const mode = PING_MODES.includes(value.pingMode) ? value.pingMode : "SUPPORT";
  const outside = mode === "CUSTOM"
    && custom.some((id) => !support.includes(id) && !observers.includes(id));
  // Само наблюдател: вижда канала, но в панел с нишки не е вътре и не се тагва.
  const observerOnly = mode === "CUSTOM" && !outside
    && custom.some((id) => !support.includes(id));

  return (
    <details open className="cs-card !p-4 !bg-cs-panel">
      <summary className="cursor-pointer text-xs text-cs-cyan">{t("panels.sec.team")}</summary>
      <div className="pt-4 space-y-4">
        <RoleField label={t("ui.supportRolesFull")} help="help.ticket.supportRoles" multi max={ROLE_LIMITS.list} value={value.supportRoleIds} onChange={(v) => set({ supportRoleIds: v })}
          requireAssignable={false} requireMentionable={mode === "SUPPORT"} />
        <RoleField label={t("ui.observerRoles")} help="help.ticket.observerRoles" multi max={ROLE_LIMITS.list} value={value.observerRoleIds} onChange={(v) => set({ observerRoleIds: v })} requireAssignable={false} />

        <fieldset className="space-y-2">
          <legend className="cs-label">{t("panels.ping.label")}<HelpTip k="help.ticket.pingMode" /></legend>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            {PING_MODES.map((m) => {
              const checked = mode === m;
              return (
                <label key={m}
                  className={`relative block cursor-pointer rounded border px-3 py-2 transition-[border-color,box-shadow] ${
                    checked ? "border-cs-cyan shadow-[0_0_14px_rgba(143,230,0,0.25)]" : "border-cs-border hover:border-cs-cyan/50"
                  }`}>
                  <input type="radio" className="sr-only peer" name="form-ticket-ping-mode" value={m}
                    checked={checked} onChange={() => set({ pingMode: m })} />
                  <span className={`block text-sm font-semibold ${checked ? "text-cs-cyan" : "text-cs-text"}`}>{t(`panels.ping.mode.${m}`)}</span>
                  <span className="block text-xs text-cs-dim mt-0.5">{t(`panels.ping.modeHint.${m}`)}</span>
                  <span className="pointer-events-none absolute inset-0 rounded peer-focus-visible:ring-2 peer-focus-visible:ring-cs-cyan" aria-hidden="true" />
                </label>
              );
            })}
          </div>

          {mode === "CUSTOM" && (
            <RoleField className="block pt-1" label={t("panels.ping.roles")} help="help.ticket.pingRoles" multi max={ROLE_LIMITS.ping} value={value.pingRoleIds} onChange={(v) => set({ pingRoleIds: v })}
              requireAssignable={false} requireMentionable />
          )}

          {mode === "SUPPORT" && support.length === 0 && <PingWarn>{t("panels.ping.noSupport")}</PingWarn>}
          {mode === "CUSTOM" && custom.length === 0 && <PingWarn>{t("panels.ping.customEmpty")}</PingWarn>}
          {outside && <PingWarn>{t("panels.ping.outside")}</PingWarn>}
          {observerOnly && <PingWarn>{t("panels.ping.outsideThread")}</PingWarn>}
        </fieldset>
      </div>
    </details>
  );
}

/** „Приоритет и роли“ (3.24.0): ролята дава приоритет при отваряне, приоритетът тагва роля. */
function PriorityRolesSection({ value, set, t, isPremium }) {
  return (
    <details className="cs-card !p-4 !bg-cs-panel">
      <summary className="cursor-pointer text-xs text-cs-cyan">{t("panels.sec.priorityRoles")}</summary>
      <div className="pt-4 space-y-4">
        <p className="text-xs text-cs-dim">{t("panels.prio.intro")}</p>
        {PRIORITY_LEVELS.map((p) => (
          <fieldset key={p.value} className="space-y-3 border-t border-cs-border pt-3">
            <legend className="text-sm font-semibold text-cs-text pr-2">{t(`priority.${p.value.toLowerCase()}`)}</legend>
            <RoleField label={t("panels.prio.autoFor")} help="help.ticket.autoPriority" max={ROLE_LIMITS.ping} multi value={value[p.autoKey]}
              onChange={(v) => set({ [p.autoKey]: v })} requireAssignable={false} />
            <RoleField label={t("panels.prio.pingFor")} help="help.ticket.priorityPing" max={ROLE_LIMITS.ping} multi value={value[p.pingKey]}
              onChange={(v) => set({ [p.pingKey]: v })} requireAssignable={false} requireMentionable />
            <label className="block">
              <span className="cs-label">{t("panels.prio.moveTo")}<HelpTip k="help.ticket.priorityCategory" /> {!isPremium && <PremiumBadge small />}</span>
              <DiscordChannelSelect kind="category" value={value[p.categoryKey]} emptyLabel={t("panels.prio.noMove")}
                onChange={(v) => set({ [p.categoryKey]: v })} />
            </label>
          </fieldset>
        ))}
        {priorityPingOutside(value, { isPremium }).length > 0 && <PingWarn>{t("panels.prio.outside")}</PingWarn>}
      </div>
    </details>
  );
}

function VerifyGateSection({ value, set, t, open = false }) {
  return (
    <details open={open} className="cs-card !p-4 !bg-cs-panel">
      <summary className="cursor-pointer text-xs text-cs-cyan">{t("panels.sec.verifyGate")}</summary>
      <div className="pt-4 space-y-3">
        <RoleField label={t("ui.requiredRolesAll")} help="help.ticket.requiredRoles" multi max={ROLE_LIMITS.list} value={value.requireVerifiedRoleIds} onChange={(v) => set({ requireVerifiedRoleIds: v })} requireAssignable={false} />
        <RoleField label={t("ui.blockedRolesAny")} help="help.ticket.blockedRoles" multi max={ROLE_LIMITS.list} value={value.blockedRoleIds} onChange={(v) => set({ blockedRoleIds: v })} requireAssignable={false} />
        {gateRoleOverlap(value).length > 0 && <PingWarn>{t("panels.gate.overlap")}</PingWarn>}
        <label className="block">
          <span className="cs-label">{t("ui.customDeniedMsg")}<HelpTip k="help.ticket.deniedMessage" /></span>
          <textarea className="cs-textarea" rows={3} value={value.verificationDeniedMessage}
            onChange={(e) => set({ verificationDeniedMessage: e.target.value })}
            placeholder={t("panels.ph.verifyGate")} />
        </label>
      </div>
    </details>
  );
}

/**
 * @param {object}   props
 * @param {object}   props.value     полетата (TICKET_UI_DEFAULTS)
 * @param {Function} props.onChange  получава (стари) => нови
 * @param {boolean}  props.isPremium
 * @param {"gate"}   [props.only]    "gate" — само вратата за верификация (кандидатури)
 */
export default function TicketSettingsFields({ value, onChange, isPremium, only }) {
  const { t } = useT();
  const set = (patch) => onChange((v) => ({ ...v, ...patch }));

  if (only === "gate") {
    return (
      <section className="space-y-3" aria-labelledby="form-ticket-settings-title">
        <h3 id="form-ticket-settings-title" className="font-semibold text-cs-text">{t("forms.ticket.title")}</h3>
        <p className="text-xs text-cs-dim">{t("forms.ticket.gateOnlyHint")}</p>
        <VerifyGateSection value={value} set={set} t={t} />
      </section>
    );
  }

  return (
    <section className="space-y-4" aria-labelledby="form-ticket-settings-title">
      <div>
        <h3 id="form-ticket-settings-title" className="font-semibold text-cs-text">{t("forms.ticket.title")}<HelpTip k="help.ticket.settings" /></h3>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <label className="block">
          <span className="cs-label">{t("panels.namingTemplate")}<HelpTip k="help.ticket.namingTemplate" /></span>
          <input className="cs-input" maxLength={100} value={value.namingTemplate}
            onChange={(e) => set({ namingTemplate: e.target.value })}
            placeholder={t("panels.ph.namingTemplate")} />
        </label>
        <label className="block">
          <span className="cs-label">{t("ui.maxOpenPerUser")}<HelpTip k="help.ticket.maxOpenPerUser" /></span>
          <input type="number" className="cs-input" min={1} max={10}
            value={value.maxOpenPerUser}
            onChange={(e) => set({ maxOpenPerUser: e.target.value })} />
        </label>
        <label className="block">
          <span className="cs-label">{t("ui.defaultPriority")}<HelpTip k="help.ticket.defaultPriority" /></span>
          <select className="cs-input" value={value.defaultPriority}
            onChange={(e) => set({ defaultPriority: e.target.value })}>
            <option value="LOW">{t("priority.low")}</option>
            <option value="NORMAL">{t("priority.normal")}</option>
            <option value="HIGH">{t("priority.high")}</option>
            <option value="URGENT">{t("priority.urgent")}</option>
          </select>
        </label>
        <label className="block">
          <span className="cs-label">{t("forms.ticket.maxPerForm")}<HelpTip k="help.ticket.maxPerForm" /></span>
          <input type="number" className="cs-input" min={0} max={100} value={value.maxOpenPerUserPanel}
            onChange={(e) => set({ maxOpenPerUserPanel: e.target.value })}
            placeholder={t("panels.ph.limit")} />
        </label>
      </div>

      {/* Отворено: без него никой не вижда и не научава за новия тикет (заявка 15.12.2026). */}
      <TeamPingSection value={value} set={set} t={t} />

      <PriorityRolesSection value={value} set={set} t={t} isPremium={isPremium} />

      <details className="cs-card !p-4 !bg-cs-panel">
        <summary className="cursor-pointer text-xs text-cs-cyan">{t("panels.sec.channels")}</summary>
        <div className="pt-4 space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="block">
              <span className="cs-label">{t("panels.openCategory")}<HelpTip k="help.ticket.openCategory" /></span>
              <DiscordChannelSelect kind="category" value={value.categoryOpenId}
                onChange={(v) => set({ categoryOpenId: v })} />
            </label>
            <label className="block">
              <span className="cs-label">{t("panels.closedCategory")}<HelpTip k="help.ticket.closedCategory" /> {!isPremium && <PremiumBadge small />}</span>
              <DiscordChannelSelect kind="category" value={value.categoryClosedId}
                onChange={(v) => set({ categoryClosedId: v })} />
            </label>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="block">
              <span className="cs-label">{t("panels.logChannel")}<HelpTip k="help.ticket.logChannel" /></span>
              <DiscordChannelSelect kind="text" value={value.logChannelId}
                onChange={(v) => set({ logChannelId: v })}
                placeholder={t("panels.ph.staffLog")} />
            </label>
            <label className="block">
              <span className="cs-label">{t("panels.transcriptChannel")}<HelpTip k="help.ticket.transcriptChannel" /></span>
              <DiscordChannelSelect kind="text" value={value.transcriptChannelId}
                onChange={(v) => set({ transcriptChannelId: v })}
                placeholder={t("panels.ph.htmlTranscripts")} />
            </label>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <label className="block">
              <span className="cs-label">{t("panels.channelPrefix")}<HelpTip k="help.ticket.channelPrefix" /></span>
              <input className="cs-input" maxLength={30} value={value.channelNamePrefix}
                onChange={(e) => set({ channelNamePrefix: e.target.value })}
                placeholder={t("panels.ph.prefix")} />
            </label>
            <label className="block">
              <span className="cs-label">{t("panels.counterPadding")}<HelpTip k="help.ticket.counterPadding" /></span>
              <input type="number" className="cs-input" min={1} max={8} value={value.counterPadding}
                onChange={(e) => set({ counterPadding: e.target.value })} />
            </label>
          </div>
        </div>
      </details>

      <details className="cs-card !p-4 !bg-cs-panel">
        <summary className="cursor-pointer text-xs text-cs-cyan">{t("panels.sec.welcome")}</summary>
        <div className="pt-4 space-y-3">
          <label className="block">
            <span className="cs-label">{t("ui.welcomeMsgMd")}<HelpTip k="help.ticket.welcomeMessage" /></span>
            <textarea className="cs-textarea" rows={4} value={value.welcomeMessage}
              onChange={(e) => set({ welcomeMessage: e.target.value })}
              placeholder={t("panels.ph.welcomeDm")} />
          </label>
          <label className="block sm:w-1/2">
            <span className="cs-label">{t("panels.welcomeEmbedColor")}<HelpTip k="help.ticket.welcomeColor" /></span>
            <input type="color" className="cs-input h-10" value={value.welcomeEmbedColor}
              onChange={(e) => set({ welcomeEmbedColor: e.target.value })} />
          </label>
        </div>
      </details>

      <details className="cs-card !p-4 !bg-cs-panel">
        <summary className="cursor-pointer text-xs text-cs-cyan">{t("panels.sec.close")} {!isPremium && <PremiumBadge small />}</summary>
        <div className="pt-4 space-y-3">
          <label className="flex flex-wrap items-center gap-2">
            <input type="checkbox" checked={value.closeAskEnabled}
              onChange={(e) => set({ closeAskEnabled: e.target.checked })}
              className="accent-cs-cyan" />
            <span className="flex-1 min-w-0 text-sm text-cs-text">{t("panels.twoStepClose")}<HelpTip k="help.ticket.twoStepClose" /></span>
          </label>
          {value.closeAskEnabled && (
            <label className="block">
              <span className="cs-label">{t("panels.closeConfirm")}<HelpTip k="help.ticket.closeConfirm" /></span>
              <textarea className="cs-textarea" rows={2} value={value.closeAskMessage}
                onChange={(e) => set({ closeAskMessage: e.target.value })}
                placeholder={t("panels.ph.closeConfirm")} />
            </label>
          )}
        </div>
      </details>

      <details className="cs-card !p-4 !bg-cs-panel">
        <summary className="cursor-pointer text-xs text-cs-cyan">{t("panels.sec.dm")} {!isPremium && <PremiumBadge small />}</summary>
        <div className="pt-4 space-y-3">
          <label className="flex flex-wrap items-center gap-2">
            <input type="checkbox" checked={value.dmOnOpen}
              onChange={(e) => set({ dmOnOpen: e.target.checked })}
              className="accent-cs-cyan" />
            <span className="flex-1 min-w-0 text-sm text-cs-text">{t("panels.dmOnOpen")}<HelpTip k="help.ticket.dmOnOpen" /></span>
          </label>
          {value.dmOnOpen && (
            <label className="block">
              <span className="cs-label">{t("panels.openDm")}<HelpTip k="help.ticket.openDm" /></span>
              <textarea className="cs-textarea" rows={3} value={value.dmOnOpenMessage}
                onChange={(e) => set({ dmOnOpenMessage: e.target.value })}
                placeholder={t("panels.ph.openDm")} />
            </label>
          )}
          <label className="flex flex-wrap items-center gap-2">
            <input type="checkbox" checked={value.dmOnClose}
              onChange={(e) => set({ dmOnClose: e.target.checked })}
              className="accent-cs-cyan" />
            <span className="flex-1 min-w-0 text-sm text-cs-text">{t("panels.dmOnClose")}<HelpTip k="help.ticket.dmOnClose" /></span>
          </label>
          {value.dmOnClose && (
            <label className="block">
              <span className="cs-label">{t("panels.closeDm")}<HelpTip k="help.ticket.closeDm" /></span>
              <textarea className="cs-textarea" rows={3} value={value.dmOnCloseMessage}
                onChange={(e) => set({ dmOnCloseMessage: e.target.value })}
                placeholder={t("panels.ph.closeDm")} />
            </label>
          )}
        </div>
      </details>

      <details className="cs-card !p-4 !bg-cs-panel">
        <summary className="cursor-pointer text-xs text-cs-cyan">{t("nav.automation")} {!isPremium && <PremiumBadge small />}</summary>
        <div className="pt-4 space-y-3">
          <label className="block">
            <span className="cs-label">{t("ui.inactivityAutoClose")}<HelpTip k="help.ticket.inactivity" /></span>
            <input type="number" className="cs-input" min={1} max={720} value={value.inactivityCloseHours}
              onChange={(e) => set({ inactivityCloseHours: e.target.value })}
              placeholder={t("panels.ph.inactivity")} />
          </label>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="block">
              <span className="cs-label">{t("ui.slaFirstResponse")}<HelpTip k="help.ticket.slaFirstResponse" /></span>
              <input type="number" className="cs-input" min={1} max={20160} value={value.slaFirstResponseMinutes}
                onChange={(e) => set({ slaFirstResponseMinutes: e.target.value })} />
            </label>
            <label className="block">
              <span className="cs-label">{t("ui.slaResolution")}<HelpTip k="help.ticket.slaResolution" /></span>
              <input type="number" className="cs-input" min={1} max={20160} value={value.slaResolutionMinutes}
                onChange={(e) => set({ slaResolutionMinutes: e.target.value })} />
            </label>
          </div>
          <label className="flex flex-wrap items-center gap-2">
            <input type="checkbox" checked={value.autoCloseOnLeave}
              onChange={(e) => set({ autoCloseOnLeave: e.target.checked })}
              className="accent-cs-cyan" />
            <span className="flex-1 min-w-0 text-sm text-cs-text">{t("panels.autoCloseOnLeave")}<HelpTip k="help.ticket.autoCloseOnLeave" /></span>
          </label>
          <label className="flex flex-wrap items-center gap-2">
            <input type="checkbox" checked={value.feedbackEnabled}
              onChange={(e) => set({ feedbackEnabled: e.target.checked })}
              className="accent-cs-cyan" />
            <span className="flex-1 min-w-0 text-sm text-cs-text">{t("panels.feedbackDm")}<HelpTip k="help.ticket.feedback" /></span>
          </label>
        </div>
      </details>

      <VerifyGateSection value={value} set={set} t={t} />
    </section>
  );
}
