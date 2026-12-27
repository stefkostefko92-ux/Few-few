// frontend/src/pages/PremiumPage.jsx
//
// v3.3 — плащанията са САМО през Discord (Premium Apps). Тази страница вече не
// продава нищо сама: тя показва състоянието на сървъра и води към Discord
// магазина, където Discord (препродавач в ЕС) показва крайната цена с ДДС,
// събира плащането, издава разписката и обработва възстановяванията.
//
// Затова тук НЯМА бутон „поръчка със задължение за плащане“ (чл. 8(2) Дир.
// 2011/83) и няма отметка за отказ от правото на отказ (чл. 16(а)) — и двете
// живеят в checkout-а на Discord, който е страната по продажбата. Линкът към
// магазина не е поръчка: той само отваря витрината.
//
// Stripe остава единствено за ЗАВАРЕНИ абонати: порталът за управление/отмяна
// се показва само когато сървърът е обезпечен от Stripe.
import { useState } from "react";
import { useParams } from "react-router-dom";
import { useQuery, useMutation } from "@tanstack/react-query";
import { Star, Zap, Check, ExternalLink, CreditCard, Download, Crown, AlertTriangle } from "../components/icons";
import {
  getBillingStatus, getBillingConfig, openPortal, exportTicketsCSV, exportApplicationsCSV,
} from "../api";
import { useT } from "../contexts/I18nContext";
import PageHeader from "../components/PageHeader";
import LoadFailed from "../components/LoadFailed";
import { useToast } from "../contexts/ToastContext";

const BASE_FEATURE_KEYS = [
  "premium.feat.base1",
  "premium.feat.base2",
  "premium.feat.base3",
  "premium.feat.base4",
  "premium.feat.base5",
];

// v3.0 — Premium no longer bundles white-label; it lives on its own plan.
const PREMIUM_FEATURE_KEYS = [
  "premium.feat.prem1",
  "premium.feat.prem2",
  "premium.feat.prem3",
  "premium.feat.prem4",
  "premium.feat.prem5",
  "premium.feat.prem7",
  "premium.feat.prem8",
];

const WHITELABEL_FEATURE_KEYS = [
  "premium.feat.wl1",
  "premium.feat.wl2",
  "premium.feat.wl3",
];

// Само етикети. ЦЕНИТЕ идват от /api/billing/config (едно определение —
// lib/billing.js) и са информативни „от …“: крайната сума с ДДС я показва
// Discord в своя checkout.
const PLAN_LABEL = {
  premium: "Premium",
  whitelabel: "White-label",
};

const fmtDate = (d) => (d ? new Date(d).toLocaleDateString() : "");

// KB (3.18.0): при 503 PORTAL_UNAVAILABLE (routes/stripe.js — конфигурацията „само за
// управление“ не може да се провери) backend-ът връща английски текст. Показваме го на езика
// на човека, с имейла за отказ като параметър. Другите грешки — както досега.
export const BILLING_EMAIL = "info@carbonstealth.eu";
export function portalErrorText(err, t) {
  const res = err?.response;
  if (res?.status === 503 && res?.data?.code === "PORTAL_UNAVAILABLE") {
    return t("premium.portalUnavailable", { email: BILLING_EMAIL });
  }
  return res?.data?.error || t("auto.actionFailed");
}

export default function PremiumPage() {
  const { t } = useT();
  const { serverId } = useParams();

  const { data: status, isLoading, isError, error } = useQuery({
    queryKey: ["billing", serverId],
    queryFn: () => getBillingStatus(serverId),
  });
  const { data: config, isLoadingError: configFailed, refetch: refetchConfig } = useQuery({
    queryKey: ["billing-config"],
    queryFn: getBillingConfig,
    staleTime: 1000 * 60 * 60,
  });

  // Избор на план само за витрината (premium | whitelabel) — месечно, друго няма.
  const [plan, setPlan] = useState("premium");

  // Порталът е САМО за заварени Stripe абонати; провалът се показва (клас
  // „лъжеща грешка", одит 10.08.2026).
  const toast = useToast();
  const portalMut = useMutation({
    mutationFn: () => openPortal(serverId),
    onSuccess: (data) => { window.location.href = data.url; },
    onError: (err) => toast.error(portalErrorText(err, t)),
  });

  const [exportError, setExportError] = useState(null);
  const [exporting, setExporting] = useState(null); // "tickets" | "applications" | null

  async function handleExport(type) {
    setExporting(type);
    setExportError(null);
    try {
      const blob = type === "tickets"
        ? await exportTicketsCSV(serverId)
        : await exportApplicationsCSV(serverId);

      // Trigger browser download
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${type}-${serverId}-${Date.now()}.csv`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    } catch (err) {
      setExportError(err?.response?.data?.error || t("premium.exportFailed"));
    } finally {
      setExporting(null);
    }
  }

  if (isLoading) {
    return (
      <div className="p-4 sm:p-6 lg:p-8">
        <div className="h-8 bg-cs-panel rounded w-48 animate-pulse mb-4" />
        <div className="grid grid-cols-2 gap-6">
          <div className="cs-card h-80 animate-pulse bg-cs-panel" />
          <div className="cs-card h-80 animate-pulse bg-cs-panel" />
        </div>
      </div>
    );
  }

  if (isError) {
    return (
      <div className="p-4 sm:p-6 lg:p-8">
        <PageHeader title={t("premium.badge")} />
        <div role="alert" className="cs-card bg-warning/10 border-warning/20 text-center py-10">
          <p className="text-warning font-semibold mb-2">{t("premium.statusLoadFailed")}</p>
          <p className="text-cs-muted text-sm">
            {error?.response?.data?.error || t("premium.genericError")}
          </p>
        </div>
      </div>
    );
  }

  const isPremium = status?.isPremium;
  const source = status?.source;
  const grant = status?.grant || null;
  const discord = status?.discord || {};
  const stripeLegacy = !!status?.stripe?.legacy;
  const portalAvailable = !!status?.stripe?.portalAvailable;
  const storeConfigured = !!config?.discord?.configured;
  const plans = config?.discord?.plans || {};
  const storeUrl = config?.discord?.storeUrl || null;
  const upgradeFeatureKeys = plan === "whitelabel" ? WHITELABEL_FEATURE_KEYS : PREMIUM_FEATURE_KEYS;
  const upgradePrice = plans[plan]?.monthlyEur ? `€${plans[plan].monthlyEur}` : null;
  const upgradeUrl = plans[plan]?.url || storeUrl;

  // Едно изречение за състоянието — по ИЗТОЧНИКА на правата, не по комбинация
  // от колони (класът „едно правило, N определения“).
  let statusLine = t("premium.activeSubscription");
  if (source === "grace" && status?.accessUntil) statusLine = t("premium.cancelsOn", { date: fmtDate(status.accessUntil) });
  else if (source === "discord") {
    if (discord.statusLabel === "ending" && discord.currentPeriodEnd) statusLine = t("premium.discord.ending", { date: fmtDate(discord.currentPeriodEnd) });
    else if (discord.currentPeriodEnd) statusLine = t("premium.discord.renews", { date: fmtDate(discord.currentPeriodEnd) });
    else statusLine = t("premium.discord.billedBy");
  } else if (source === "stripe") statusLine = t("premium.legacy.card");
  else if (source === "grant" && grant) statusLine = t("premium.grantFreeUntil", { date: fmtDate(grant.until) });

  return (
    <div className="p-4 sm:p-6 lg:p-8">
      <PageHeader title={t("premium.badge")} subtitle={t("premium.subtitle")} />

      {/* К15.3: Discord покупка върху жив стар Stripe абонамент — правото не се сменя,
          а собственикът трябва да отмени Stripe, за да не плаща два пъти. */}
      {status?.conflict && (
        <div role="alert" className="bg-warning/10 border border-warning/30 rounded-xl p-4 mb-6 flex items-start gap-3 min-w-0">
          <AlertTriangle className="w-5 h-5 text-warning flex-none mt-0.5" aria-hidden="true" />
          <p className="text-sm text-cs-text [overflow-wrap:anywhere] min-w-0">{t("premium.conflictStripe")}</p>
        </div>
      )}

      {/* Current Status Banner */}
      {isPremium && (
        <div className="bg-cs-gold/10 border border-cs-gold/20 rounded-xl p-5 mb-8 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <Star className="w-6 h-6 text-cs-gold fill-cs-gold" />
            <div>
              <p className="font-semibold text-cs-text">{t("premium.activeStatus")}</p>
              <p className="text-sm text-cs-gold/70">{statusLine}</p>
              {source === "discord" && (
                <p className="text-xs text-cs-dim mt-0.5">{t("premium.discord.manageHint")}</p>
              )}
              {source === "stripe" && (
                <p className="text-xs text-cs-dim mt-0.5">{t("premium.legacy.hint")}</p>
              )}
            </div>
          </div>
          {source === "discord" && discord.manageUrl && (
            <a
              href={discord.manageUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="cs-btn-ghost flex items-center gap-2 text-sm"
            >
              <ExternalLink className="w-4 h-4" />
              {t("premium.discord.manage")}
            </a>
          )}
          {stripeLegacy && portalAvailable && (
            <button
              onClick={() => portalMut.mutate()}
              disabled={portalMut.isPending}
              className="cs-btn-ghost flex items-center gap-2 text-sm"
            >
              <CreditCard className="w-4 h-4" />
              {portalMut.isPending ? t("premium.loading") : t("premium.manageBilling")}
            </button>
          )}
        </div>
      )}

      {/* Comparison Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6 max-w-3xl">
        {/* Base */}
        <div className={`cs-card flex flex-col ${!isPremium ? "border-cs-cyan/30" : ""}`}>
          <div className="mb-6">
            <p className="text-xs font-semibold text-cs-muted mb-2">{t("premium.basePlan")}</p>
            <p className="text-3xl font-bold text-cs-text">{t("premium.priceFree")}</p>
            <p className="text-sm text-cs-muted mt-1">{t("premium.forever")}</p>
          </div>
          <ul className="space-y-2 flex-1">
            {BASE_FEATURE_KEYS.map((k) => (
              <li key={k} className="flex items-start gap-2 text-sm text-cs-text">
                <Check className="w-4 h-4 text-success flex-shrink-0 mt-0.5" />
                {t(k)}
              </li>
            ))}
          </ul>
          {!isPremium && (
            <div className="mt-6 bg-cs-bg rounded-lg px-4 py-2 text-center text-sm text-cs-muted">
              {t("premium.currentPlan")}
            </div>
          )}
        </div>

        {/* Premium / White-label — витрина към Discord магазина */}
        <div className={`cs-card flex flex-col border-cs-gold/30 ${isPremium ? "ring-1 ring-cs-gold/20" : ""}`}>
          <div className="mb-4">
            <div className="flex items-center gap-2 mb-2">
              <p className="text-xs font-semibold text-cs-gold">{t("premium.paidPlans")}</p>
              <Star className="w-3 h-3 text-cs-gold fill-cs-gold" />
            </div>

            {!isPremium && (
              <div role="radiogroup" aria-label={t("premium.planPicker")} className="grid grid-cols-2 gap-2 mb-3">
                {[["premium", Star], ["whitelabel", Crown]].map(([value, Icon]) => {
                  const active = plan === value;
                  return (
                    <button
                      key={value}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      onClick={() => setPlan(value)}
                      className={`flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg border text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cs-cyan ${
                        active ? "border-cs-gold bg-cs-gold/10 text-cs-text" : "border-cs-border text-cs-muted hover:text-cs-text"
                      }`}
                    >
                      <Icon className={`w-4 h-4 ${active ? "text-cs-gold" : ""}`} />
                      {PLAN_LABEL[value]}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          <div className="mb-6" aria-live="polite">
            <p className="text-3xl font-bold text-cs-text">
              {isPremium
                ? (PLAN_LABEL[status?.plan] || "Premium")
                : (upgradePrice ? t("premium.discord.fromPrice", { price: upgradePrice }) : PLAN_LABEL[plan])}
            </p>
            <p className="text-sm text-cs-muted mt-1">
              {isPremium ? statusLine : `${PLAN_LABEL[plan]} · ${t("premium.discord.perServerMonth")}`}
            </p>
          </div>

          <ul className="space-y-2 flex-1">
            <li className="text-xs text-cs-muted font-semibold mb-1">
              {plan === "whitelabel" && !isPremium ? t("premium.everythingPremium") : t("premium.everythingBase")}
            </li>
            {(isPremium ? PREMIUM_FEATURE_KEYS : upgradeFeatureKeys).map((k) => (
              <li key={k} className="flex items-start gap-2 text-sm text-cs-text">
                <Zap className="w-4 h-4 text-cs-gold flex-shrink-0 mt-0.5" />
                {t(k)}
              </li>
            ))}
          </ul>

          <div className="mt-6">
            {isPremium ? (
              source === "discord" && discord.manageUrl ? (
                <a
                  href={discord.manageUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="w-full cs-btn-ghost flex items-center justify-center gap-2 border border-cs-gold/20"
                >
                  <ExternalLink className="w-4 h-4" />
                  {t("premium.discord.manage")}
                </a>
              ) : stripeLegacy && portalAvailable ? (
                <button
                  onClick={() => portalMut.mutate()}
                  disabled={portalMut.isPending}
                  className="w-full cs-btn-ghost flex items-center justify-center gap-2 border border-cs-gold/20"
                >
                  <ExternalLink className="w-4 h-4" />
                  {portalMut.isPending ? t("premium.loading") : t("premium.manageSubscription")}
                </button>
              ) : null
            ) : (
              <>
                {/* Преддоговорна информация: Discord е продавачът и показва
                    крайната цена с ДДС в своя checkout. Тук — само „от“. */}
                <p className="text-xs text-cs-muted mb-4">{t("premium.discord.storeHint")}</p>

                {configFailed ? (
                  <LoadFailed card={false} onRetry={refetchConfig} />
                ) : storeConfigured && upgradeUrl ? (
                  <a
                    href={upgradeUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="w-full bg-cs-gold hover:bg-cs-goldDim text-black font-semibold py-3 px-4 rounded-lg transition-colors flex items-center justify-center gap-2"
                  >
                    <Star className="w-4 h-4 fill-black" />
                    {t("premium.discord.openStore")}
                  </a>
                ) : (
                  <p role="alert" className="text-warning text-sm">{t("premium.discord.notConfigured")}</p>
                )}
                <p className="text-[11px] text-cs-dim mt-3">{t("premium.discord.cancelHint")}</p>
              </>
            )}
          </div>
        </div>
      </div>

      {/* Експорт — с Premium и 30 дни след края му (`exportUntil` от бекенда).
          Преди блокът се показваше само при isPremium: клиент, чийто план е
          свършил, нямаше откъде да свали данните си, макар Условията да му
          обещават 30 дни. */}
      {(isPremium || status?.exportUntil) && (
        <div className="mt-10 max-w-2xl">
          <h2 className="text-lg font-semibold text-cs-text mb-4">{t("premium.dataExport")}</h2>
          <div className="cs-card space-y-4">
            {!isPremium && status?.exportUntil && (
              <p className="text-sm text-warning" role="note">
                {t("premium.exportWindow", { date: fmtDate(status.exportUntil), days: status.freeRetentionDays ?? 30 })}
              </p>
            )}
            <p className="text-sm text-cs-muted">
              {t("premium.dataExportDesc")}
            </p>
            <div className="flex flex-wrap gap-3">
              <button
                onClick={() => handleExport("tickets")}
                disabled={exporting !== null}
                className="cs-btn-primary flex items-center gap-2"
              >
                <Download className="w-4 h-4" />
                {exporting === "tickets" ? t("premium.exporting") : t("premium.exportTickets")}
              </button>
              <button
                onClick={() => handleExport("applications")}
                disabled={exporting !== null}
                className="cs-btn-ghost flex items-center gap-2 border border-white/10"
              >
                <Download className="w-4 h-4" />
                {exporting === "applications" ? t("premium.exporting") : t("premium.exportApplications")}
              </button>
            </div>
            <p className="text-xs text-cs-muted">
              {t("premium.pdfNote")}
            </p>
            {exportError && (
              <p role="alert" className="text-danger text-sm">{exportError}</p>
            )}
          </div>
        </div>
      )}

      {/* FAQ */}
      <div className="mt-10 max-w-2xl space-y-4">
        <h2 className="text-lg font-semibold text-cs-text">{t("premium.faqTitle")}</h2>
        {[
          { q: t("premium.faq.payQ"), a: t("premium.faq.payA") },
          { q: t("premium.faq.cancelQ"), a: t("premium.faq.cancelA") },
          { q: t("premium.faq.multiServer"), a: t("premium.faq.multiServerA") },
          { q: t("premium.faq.whitelabelQ"), a: t("premium.faq.whitelabelA") },
          { q: t("premium.faq.refundQ"), a: t("premium.faq.refundA") },
        ].map(({ q, a }) => (
          <div key={q} className="cs-card">
            <p className="font-medium text-cs-text mb-1">{q}</p>
            <p className="text-sm text-cs-muted">{a}</p>
          </div>
        ))}
      </div>
    </div>
  );
}
