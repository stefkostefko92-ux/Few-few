import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useLocation } from "react-router-dom";
import { COSMETIC_SCOPES, PROFILE_SCOPE, isCosmeticScope, type CosmeticScope } from "@aso/shared";
import { Panel, cn } from "../../ui";
import { gameTitle } from "../lobby/games";
import { CosmeticsCatalog } from "./CosmeticsModal";

/**
 * „Облици“ в магазина: всичко, което се купува с камъни, на едно място —
 * рамки на аватара и победна заря за профила, сукна, гърбове, дъски и маси за
 * всяка игра. `/shop#cosmetics` (или `#cosmetics-<ИГРА>`) отваря раздела.
 */
export function CosmeticsSection() {
  const { t } = useTranslation();
  const { hash } = useLocation();
  const ref = useRef<HTMLElement>(null);
  const fromHash = hash.startsWith("#cosmetics-") ? hash.slice("#cosmetics-".length).toUpperCase() : "";
  const [scope, setScope] = useState<CosmeticScope>(isCosmeticScope(fromHash) ? fromHash : PROFILE_SCOPE);

  useEffect(() => {
    if (hash === "#cosmetics" || hash.startsWith("#cosmetics-")) {
      ref.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  }, [hash]);

  const label = (s: CosmeticScope) => (s === PROFILE_SCOPE ? t("cosmetics.profile") : gameTitle(t, s));

  return (
    <section id="cosmetics" ref={ref} className="mb-8 scroll-mt-24" aria-labelledby="cosmetics-title">
      <h2 id="cosmetics-title" className="mb-1 text-xl text-ink-300">
        {t("cosmetics.shopTitle")}
      </h2>
      <p className="mb-3 text-sm text-ink-muted">{t("cosmetics.shopHint")}</p>
      <div className="-mx-1 mb-4 flex gap-2 overflow-x-auto px-1 pb-1" role="tablist" aria-label={t("cosmetics.shopTitle")}>
        {COSMETIC_SCOPES.map((s) => (
          <button
            key={s}
            type="button"
            role="tab"
            aria-selected={s === scope}
            data-scope={s}
            onClick={() => setScope(s)}
            className={cn(
              "shrink-0 rounded-full border px-3 py-1.5 text-sm transition-colors",
              s === scope
                ? "border-brass-300 bg-brass-400/15 text-brass-100"
                : "border-brass-400/20 text-ink-300 hover:border-brass-300/60 hover:text-ink-100",
            )}
          >
            {s === PROFILE_SCOPE ? "✨ " : ""}
            {label(s)}
          </button>
        ))}
      </div>
      <Panel role="tabpanel" aria-label={label(scope)}>
        <CosmeticsCatalog key={scope} game={scope} />
      </Panel>
    </section>
  );
}
