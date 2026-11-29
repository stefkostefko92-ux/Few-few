import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";
import { Button } from "../../../ui";
import { playCue } from "../../../lib/sound";
import { getSocket } from "../../../lib/socket";
import { useLobbyStore, useMatchStore } from "../../../lib/store";
import { WinConfetti } from "./WinConfetti";
import { fitOverlap } from "./handLayout";
import { PlayingCard } from "../cards/PlayingCard";
import { RulesButton } from "../GameHelp";
import { MatchPills } from "../MatchStatus";
import { ChatHeaderButton } from "../chat/ChatDock";
import { SOCKET_EVENTS, type GameOverMsg, type MatchFoundMsg } from "@aso/shared";
import "../cards/cards.css";

type Phase = "searching" | "playing" | "over";

/** Title bar + leave button shared by every game scene. Leaving mid-match is
 *  a forfeit, so the button arms first ("Сигурен?") and disarms after 3s. */
export function SceneHeader({ title }: { title: string }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [armed, setArmed] = useState(false);
  useEffect(() => {
    if (!armed) return;
    const id = setTimeout(() => setArmed(false), 3000);
    return () => clearTimeout(id);
  }, [armed]);
  const live = useMatchStore((s) => s.phase) === "playing";
  return (
    // The live status (turn clock, timeout warning, „take your seat back“) sits
    // in this row — between the title and the buttons on wide screens, on its
    // own line under them on phones — instead of floating over the table.
    <div className="mb-4 flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
      <h1 className="text-3xl text-brass-300">{title}</h1>
      <div className={`order-last flex w-full justify-center sm:order-none sm:w-auto sm:flex-1 ${live ? "min-h-8" : ""}`}>
        <MatchPills />
      </div>
      <div className="flex items-center gap-2">
      <ChatHeaderButton />
      <RulesButton />
      <Button
        variant="ghost"
        className={armed ? "!text-loss-ink" : undefined}
        onClick={() => {
          if (live && !armed) {
            setArmed(true);
            return;
          }
          // Leaving mid-match is a real forfeit: tell the server to resign this
          // seat NOW so a bot substitute can't finish (and win) in our place.
          const { matchId, phase } = useMatchStore.getState();
          if (matchId && phase === "playing") {
            getSocket().emit(SOCKET_EVENTS.GAME_RESIGN, { matchId });
          }
          navigate("/");
        }}
      >
        {armed ? t("game.leaveConfirm") : t("game.leave")}
      </Button>
      </div>
    </div>
  );
}

/** Centered searching spinner with elapsed time + the bot-fallback hint. */
export function Searching() {
  const { t } = useTranslation();
  const [secs, setSecs] = useState(0);
  useEffect(() => {
    const id = setInterval(() => setSecs((v) => v + 1), 1000);
    return () => clearInterval(id);
  }, []);
  return (
    <div className="flex flex-col items-center gap-4 rounded-panel border border-brass-400/15 bg-felt-800/80 px-10 py-12">
      <span className="size-8 animate-spin rounded-full border-2 border-brass-300 border-t-transparent" />
      <p className="text-ink-300">
        {t("game.searching")} <span className="tnum text-ink-muted">{secs}s</span>
      </p>
      {secs >= 3 ? <p className="text-xs text-ink-muted">{t("game.botsSoon")}</p> : null}
    </div>
  );
}

/** Win/Loss/Draw card with MMR delta + sound; rendered on game over. */
export function GameOverPanel({ seat, result }: { seat: number; result: GameOverMsg }) {
  const { t, i18n } = useTranslation();
  const cardRef = useRef<HTMLDivElement>(null);
  // Модален диалог: фокусът влиза в картата, Tab обикаля само бутоните ѝ,
  // при затваряне се връща там, откъдето е дошъл.
  useEffect(() => {
    const card = cardRef.current;
    if (!card) return;
    const restore = document.activeElement as HTMLElement | null;
    const focusables = () => [...card.querySelectorAll<HTMLElement>("button:not([disabled]), a[href]")];
    (focusables()[0] ?? card).focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Tab") return;
      const els = focusables();
      if (els.length === 0) return;
      const first = els[0]!;
      const last = els[els.length - 1]!;
      if (e.shiftKey && (document.activeElement === first || !card.contains(document.activeElement))) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && (document.activeElement === last || !card.contains(document.activeElement))) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      if (restore && document.contains(restore)) restore.focus?.();
    };
  }, []);
  const navigate = useNavigate();
  const mine = result.score.find((s) => s.seat === seat)?.result;
  // Games that rank every seat (Не се сърди човече) report the final place.
  const rank = result.score.find((s) => s.seat === seat)?.rank;
  const delta = result.ratingDeltas[seat] ?? 0;
  const reward = result.rewards?.[seat];
  const won = mine === "win";
  // A regrouped party room for THIS game waits (an unrelated parked lobby must
  // not swallow the "play again" button).
  const game = useMatchStore((s) => s.game);
  const lobbyWaiting = useLobbyStore((s) => s.lobby !== null && s.lobby.game === game);
  // Реми (равен резултат, winner null) не е загуба — неутрален звук, не „загубил си“.
  useEffect(() => {
    playCue(won ? "win" : mine === "loss" ? "loss" : "deal");
  }, [won, mine]);
  // Portal: the overlay is `position: fixed` and must cover the VIEWPORT — inside
  // the game stage it was laid out against the stage box and the verdict card
  // (with „Играй пак“ / „Към лобито“) could sit below the fold.
  return createPortal(
    <div className="cine-over" role="dialog" aria-modal="true" aria-labelledby="aso-gameover-verdict">
      {won ? <WinConfetti /> : null}
      <div ref={cardRef} tabIndex={-1} className={`cine-over__card cine-over__card--${mine ?? "draw"}`}>
        {won ? (
          <div className="cine-over__sparks" aria-hidden>
            {Array.from({ length: 14 }).map((_, i) => (
              <span key={i} style={{ ["--i" as string]: i }} />
            ))}
          </div>
        ) : null}
        <p className="cine-over__kicker">{t("game.gameOver")}</p>
        <h2 className="cine-over__verdict" id="aso-gameover-verdict">
          {won ? t("game.youWin") : mine === "loss" ? t("game.youLose") : t("game.draw")}
        </h2>
        {rank ? (
          <p className="cine-over__kicker tnum">{t("game.finalPlace", { n: rank, total: result.score.length })}</p>
        ) : null}
        <p className="cine-over__mmr tnum">
          MMR {delta >= 0 ? "+" : ""}
          {delta}
        </p>
        {reward && (reward.chips !== 0 || reward.xp > 0) ? (
          <p className="cine-over__reward tnum" aria-live="polite">
            {reward.chips !== 0 ? (
              <span className={reward.chips > 0 ? "text-brass-300" : "text-loss-ink"}>
                {reward.chips > 0 ? "+" : ""}
                {reward.chips.toLocaleString(i18n.language)} {t("wallet.chips")}
              </span>
            ) : null}
            {reward.xp > 0 ? (
              <span className="text-cyan-300">
                {reward.chips !== 0 ? " · " : ""}+{reward.xp} XP
              </span>
            ) : null}
          </p>
        ) : null}
        {lobbyWaiting ? (
          <Button className="mt-6 w-full" onClick={() => navigate("/rooms")}>
            {t("game.backToRoom")}
          </Button>
        ) : (
          <Button className="mt-6 w-full" onClick={() => useMatchStore.getState().playAgain()}>
            {t("game.playAgain")}
          </Button>
        )}
        <Button variant="ghost" className="mt-2 w-full" onClick={() => navigate("/")}>
          {t("game.backToLobby")}
        </Button>
      </div>
    </div>,
    document.body,
  );
}

/** Brass-bordered score pill. */
export function ScorePill({ label, value, highlight }: { label: string; value: ReactNode; highlight?: boolean }) {
  return (
    <div
      className="rounded-full border px-4 py-1.5 text-sm"
      style={{
        borderColor: highlight ? "var(--brass-300)" : "rgba(217,178,95,.2)",
        background: "rgba(11,14,13,.5)",
        color: highlight ? "var(--brass-100)" : "var(--ink-300)",
      }}
    >
      {label}
      {value !== "" && value !== null && value !== undefined ? (
        <>
          : <span className="tnum font-bold">{value}</span>
        </>
      ) : null}
    </div>
  );
}

/** Hand fan geometry lives in handLayout.ts (pure, unit-tested). */
export { fitOverlap };

/** A hand card that captures its DOM node so the scene can animate the play.
 *  Pass `count` (hand size) for an auto-fit overlap, or a fixed `overlap`. */
export function HandCard({
  card,
  index,
  count,
  overlap = 28,
  playable,
  size = "md",
  onPlay,
}: {
  card: string;
  index: number;
  count?: number;
  overlap?: number;
  playable: boolean;
  size?: "sm" | "md" | "lg";
  onPlay: (card: string, node: HTMLElement | null) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const ov = count !== undefined ? fitOverlap(count, size) : overlap;
  return (
    <div ref={ref} style={{ marginLeft: index ? -ov : 0 }}>
      <PlayingCard
        card={card}
        size={size}
        dimmed={!playable}
        interactive
        onClick={playable ? () => onPlay(card, ref.current) : undefined}
      />
    </div>
  );
}

/** Standard wrapper: header + (searching | children | game over). */
export function Scene({
  title,
  phase,
  ready,
  seat,
  result,
  children,
  wide,
}: {
  title: string;
  phase: Phase;
  /** True once state has arrived and the table can render. */
  ready: boolean;
  seat: number;
  result: GameOverMsg | null;
  children: ReactNode;
  /** Wide tables (e.g. Магнат) get the full viewport instead of max-w-4xl. */
  wide?: boolean;
}) {
  return (
    <div className={wide ? "mx-auto w-full max-w-[min(96vw,1500px)]" : "mx-auto w-full max-w-[min(94vw,1240px)]"}>
      <SceneHeader title={title} />
      {!ready || phase === "searching" ? (
        <div className="mx-auto max-w-md text-center">
          {phase === "over" && result ? <GameOverPanel seat={seat} result={result} /> : <Searching />}
        </div>
      ) : (
        <>
          {children}
          {phase === "over" && result ? <GameOverPanel seat={seat} result={result} /> : null}
        </>
      )}
    </div>
  );
}

/** Relative seat position helper for N-handed tables. */
export type { MatchFoundMsg };
