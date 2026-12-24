import { useEffect } from "react";
import { useSettings } from "../../../lib/settings";
import { clearScroll } from "./clearScroll";

/**
 * Keep the parts of the table a decision is made by in view next to the
 * decision popup (DecisionPrompt). The popup is `fixed` to the viewport, the
 * table scrolls: on a 768px laptop the page is often scrolled to the controls
 * under the table, and the popup then sat right on top of the hand (Реми) or
 * of the tied cards (Война).
 *
 * When the popup for `key` comes up over any of `select()`'s elements, the
 * page is scrolled by the least amount that clears them ALL (clearScroll).
 * List them by importance: when they cannot all be cleared, the first covered
 * one wins; `side: "below"` then brings it below the popup. Once per decision.
 */
export function useClearOfDecision(
  select: () => HTMLElement | null | undefined | Array<HTMLElement | null | undefined>,
  open: boolean,
  key: string,
  side: "auto" | "below" = "auto",
): void {
  const reduced = useSettings((s) => s.reducedMotion);
  useEffect(() => {
    if (!open) return;
    // after the popup's entrance (260ms): its box is final then
    const id = setTimeout(() => {
      const prompt = document.querySelector<HTMLElement>(`[data-decision-key="${CSS.escape(key)}"]`);
      const parts = [select()].flat().filter((e): e is HTMLElement => !!e && e.getClientRects().length > 0);
      if (!prompt || parts.length === 0) return;
      const by = clearScroll({
        popup: prompt.getBoundingClientRect(),
        parts: parts.map((e) => e.getBoundingClientRect()),
        scrollY: window.scrollY,
        maxScroll: document.documentElement.scrollHeight - window.innerHeight,
        side,
      });
      if (by !== 0) window.scrollBy({ top: by, behavior: reduced ? "auto" : "smooth" });
    }, 300);
    return () => clearTimeout(id);
    // `select` is a fresh closure each render — the decision is `key`.
  }, [open, key, reduced, side]);
}
