// frontend/src/components/BaitCard.jsx
// v52 — канал-стръв за спам ботове (backend/src/routes/honeypot.js — вътрешното
// име остава от миграция v52). Каналът, в
// който хората са предупредени да не пишат; спам ботовете пишат навсякъде и
// се изваждат автоматично. Изпълнява ботът (bot/src/utils/bait.js).
import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Fish } from "./icons";
import DiscordChannelSelect from "./DiscordPicker";
import { getBait, updateBait } from "../api";
import { useT } from "../contexts/I18nContext";
import { useToast } from "../contexts/ToastContext";
import HelpTip from "./HelpTip";
import LoadFailed from "./LoadFailed";

const ACTIONS = ["softban", "ban", "timeout"];

export default function BaitCard({ serverId }) {
  const { data, isLoading, isLoadingError, refetch } = useQuery({
    queryKey: ["bait", serverId],
    queryFn: () => getBait(serverId),
  });
  if (isLoadingError) return <LoadFailed onRetry={refetch} />;
  if (isLoading || !data) return <div className="cs-card h-32 animate-pulse" />;
  // key: формата се попълва наново само когато сървърът върне друго състояние.
  return <BaitForm key={`${data.enabled}:${data.channelId}:${data.action}:${data.logChannelId}:${data.dmUser}`} serverId={serverId} data={data} />;
}

function BaitForm({ serverId, data }) {
  const { t } = useT();
  const toast = useToast();
  const qc = useQueryClient();
  const [form, setForm] = useState(() => ({
    // Липсващо поле (стар/непълен отговор) не бива да стига до екрана като
    // „bait.actionHint.undefined“ — подразбиращите се стойности са тези на backend-а.
    enabled: !!data.enabled, channelId: data.channelId || "", action: ACTIONS.includes(data.action) ? data.action : "softban",
    logChannelId: data.logChannelId || "", dmUser: data.dmUser === true,
  }));
  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }));

  const save = useMutation({
    mutationFn: () => updateBait(serverId, {
      enabled: !!form.enabled,
      channelId: form.channelId || null,
      action: form.action,
      logChannelId: form.logChannelId || null,
      dmUser: !!form.dmUser,
    }),
    onSuccess: () => { toast.success(t("bait.saved")); qc.invalidateQueries({ queryKey: ["bait", serverId] }); },
    onError: (err) => {
      const code = err?.response?.data?.code;
      toast.error(code ? t(`bait.err.${code}`) : (typeof err?.response?.data?.error === "string" ? err.response.data.error : t("bait.saveFailed")));
    },
  });

  return (
    <section className="cs-card space-y-4" aria-label={t("bait.title")}>
      {/* Заглавието и обяснението са в шапката на страницата (BaitPage). */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <label className="flex flex-wrap items-center gap-3 cursor-pointer">
          <input type="checkbox" className="accent-cs-cyan w-5 h-5" checked={!!form.enabled} onChange={(e) => set("enabled", e.target.checked)} />
          <span className="flex-1 min-w-0 text-sm text-cs-text font-medium flex flex-wrap items-center gap-2">
            <Fish className="w-4 h-4 text-cs-cyan" aria-hidden="true" /> {t("bait.enabled")}<HelpTip k="help.bait.enabled" />
          </span>
        </label>
        <div className="text-sm text-cs-dim shrink-0">
          {t("bait.caught")}: <span className="text-cs-text font-bold">{data.caughtCount ?? 0}</span>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <label className="block">
          <span className="cs-label">{t("bait.channel")}<HelpTip k="help.bait.channel" /></span>
          <DiscordChannelSelect kind="text" value={form.channelId} onChange={(v) => set("channelId", v)} />
        </label>
        <label className="block">
          <span className="cs-label">{t("bait.action")}<HelpTip k="help.bait.action" /></span>
          <select className="cs-select" value={form.action} onChange={(e) => set("action", e.target.value)}>
            {ACTIONS.map((a) => <option key={a} value={a}>{t(`bait.action.${a}`)}</option>)}
          </select>
          <p className="text-xs text-cs-dim mt-1">{t(`bait.actionHint.${form.action}`)}</p>
        </label>
        <label className="block">
          <span className="cs-label">{t("bait.log")}<HelpTip k="help.bait.log" /></span>
          <DiscordChannelSelect kind="text" value={form.logChannelId} onChange={(v) => set("logChannelId", v)} />
        </label>
        <label className="flex flex-wrap items-center gap-3 sm:pt-6">
          <input type="checkbox" className="accent-cs-cyan w-5 h-5" checked={!!form.dmUser} onChange={(e) => set("dmUser", e.target.checked)} />
          <span className="flex-1 min-w-0 text-sm text-cs-text">{t("bait.dm")}<HelpTip k="help.bait.dm" /></span>
        </label>
      </div>

      <p className="text-xs text-cs-dim">{t("bait.perms")}</p>

      <div className="flex justify-end">
        <button type="button" className="cs-btn-primary" onClick={() => save.mutate()} disabled={save.isPending}>
          {save.isPending ? t("bait.saving") : t("bait.save")}
        </button>
      </div>
    </section>
  );
}
