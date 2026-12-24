import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "../../../ui";
import { useAuthStore } from "../../../lib/store";
import { playCue } from "../../../lib/sound";
import { PlayingCard } from "../cards/PlayingCard";
import { sortBelote } from "../cards/sortHand";
import { SuitGlyph, type SuitChar } from "../cards/suits";
import { TrumpIndicator } from "../cards/TrumpIndicator";
import { FeltTable, Seat } from "../table/FeltTable";
import { beloteSeatPos as relativePos } from "./seats";
import { useNarrowTable } from "../table/useNarrowTable";
import { SeatCount } from "../trick/SeatCount";
import { useCardAnimations } from "../anim/useCardAnimations";
import { useTableFx, Announcements } from "../anim/useTableFx";
import { useTrickDisplay, TrickCardSlot } from "../anim/useTrickDisplay";
import { useMatch } from "../useMatch";
import { GameOverPanel, SceneHeader, fitOverlap } from "../scene/SceneShell";
import { DecisionPrompt } from "../scene/DecisionPrompt";
import "../cards/cards.css";

interface Play {
  seat: number;
  card: string;
}
interface Decl {
  seat: number;
  kind: "tierce" | "fifty" | "hundred" | "carre" | "belote";
  value: number;
}
type Contract = "S" | "H" | "D" | "C" | "NT" | "AT";
interface DealSummary {
  dealNo: number;
  contract: Contract;
  declarer: number;
  doubling: 1 | 2 | 4;
  raw: [number, number];
  awarded: [number, number];
  inside: boolean;
  hung: number;
  valat: number | null;
}
interface BeloteState {
  phase: "BID" | "PLAY";
  hands: string[][];
  trump: string | null;
  contract: Contract | null;
  doubling: 1 | 2 | 4;
  declarer: number | null;
  turn: number;
  trick: Play[];
  teamPoints: [number, number];
  declPoints: [number, number];
  declarations: Decl[];
  /** Обявените белоти в раздаването (публично): кой, в коя боя, изиграни фигури. */
  belotePairs?: { seat: number; suit: string; played: number }[];
  matchPoints: [number, number];
  hanging: number;
  dealNo: number;
  lastDeal: DealSummary | null;
}
type BeloteAction =
  | { type: "PASS" }
  | { type: "BID"; contract: Contract }
  | { type: "CONTRA" }
  | { type: "RECONTRA" }
  | { type: "PLAY"; card: string; belote?: boolean };

const SUIT_GLYPH: Record<string, string> = { S: "♠", H: "♥", D: "♦", C: "♣" };
/** Bid ladder for the auction panel (♣ < ♦ < ♥ < ♠ < БК < ВК). */
const BID_LADDER: Contract[] = ["C", "D", "H", "S", "NT", "AT"];
/** Ink on the ivory bid tile, per suit (four-colour deck aware). It was
 *  --ink-100 for ♣/♠/БК/ВК — near-white on ivory, so those bids were blank. */
const BID_INK: Record<Contract, string> = {
  C: "var(--suit-club)",
  D: "var(--suit-diamond)",
  H: "var(--suit-heart)",
  S: "var(--suit-spade)",
  NT: "var(--suit-black)",
  AT: "var(--suit-black)",
};
const contractGlyph = (c: Contract | null, t: (k: string) => string): string =>
  c === null ? "A" : c === "NT" ? t("belote.noTrump") : c === "AT" ? t("belote.allTrump") : SUIT_GLYPH[c]!;

export function BeloteView({ title }: { title: string }) {
  const { t } = useTranslation();
  const user = useAuthStore((s) => s.user);
  const m = useMatch<BeloteState, BeloteAction>("BELOTE");
  const { state, legal, seat, phase, result, players } = m;

  const tableRef = useRef<HTMLDivElement>(null);
  const { dealIn } = useCardAnimations(tableRef);
  const narrow = useNarrowTable();
  const nameFor = (s: number) => players.find((p) => p.seat === s)?.displayName ?? `#${s}`;

  // Event-buffered trick centre: played cards fly in from their seats, the
  // full trick holds a beat, then flies to the winner.
  const { displayTrick, registerHandOrigin, originFor, flight } = useTrickDisplay({
    matchId: m.matchId,
    seat,
    scopeRef: tableRef,
    stateTrick: state?.trick ?? null,
    posOf: relativePos,
  });

  // Event-driven banners: the WHOLE auction is narrated (bids, passes, the
  // closed contract) + declarations/contra/valat/deal report.
  const { banners } = useTableFx({
    matchId: m.matchId,
    seat,
    scopeRef: tableRef,
    toBanner: (ev) => {
      if (ev.type === "BID" && typeof ev.seat === "number")
        return { text: `${nameFor(ev.seat)}: ${contractGlyph(ev.contract as Contract, t)}`, tone: "brass" };
      if (ev.type === "PASS" && typeof ev.seat === "number")
        return { text: `${nameFor(ev.seat)}: ${t("belote.pass")}`, tone: "brass" };
      if (ev.type === "CONTRACT" && typeof ev.declarer === "number")
        return {
          text: `${t("belote.contract")}: ${contractGlyph(ev.contract as Contract, t)} · ${nameFor(ev.declarer)}`,
          tone: "win",
        };
      if (ev.type === "REDEAL") return { text: t("belote.redeal"), tone: "brass" };
      if (ev.type === "DECLARATIONS") {
        const decls = (ev.declarations as Array<{ kind: string; value: number }>) ?? [];
        return decls.map((d) => ({ text: `${t(`belote.decl.${d.kind}`)} +${d.value}`, tone: "brass" as const }));
      }
      if (ev.type === "BELOTE" && typeof ev.seat === "number") {
        const suit = SUIT_GLYPH[String(ev.suit)] ?? "";
        return ev.half === "rebelote"
          ? { text: `${nameFor(ev.seat)}: ${t("belote.rebelote")} ${suit}`, tone: "brass" }
          : { text: `${nameFor(ev.seat)}: ${t("belote.beloteCall")} ${suit} +20`, tone: "win" };
      }
      if (ev.type === "CONTRA") return { text: t("belote.contra") + "!", tone: "loss" };
      if (ev.type === "RECONTRA") return { text: t("belote.recontra") + "!", tone: "win" };
      if (ev.type === "DEAL_END") {
        const s = ev.summary as { valat: number | null; inside: boolean; awarded?: [number, number] } | undefined;
        const out: Array<{ text: string; tone: "brass" | "win" | "loss" }> = [];
        if (typeof s?.valat === "number") out.push({ text: t("belote.valat"), tone: "win" });
        if (s?.inside) out.push({ text: t("belote.inside") + "!", tone: "loss" });
        if (s?.awarded)
          out.push({ text: `${t("belote.dealPoints")}: ${s.awarded[seat % 2]}:${s.awarded[(seat + 1) % 2]}`, tone: "brass" });
        return out.length ? out : null;
      }
      return null;
    },
  });

  const myTurn = !!state && state.turn === seat && legal.length > 0;
  // Ръката е подредена по боя и сила (само показване). Договорът е окончателен
  // чак във фаза PLAY — по време на наддаването: без коз, некозов ред.
  const dealtHand = state?.hands[seat];
  const playContract = state?.phase === "PLAY" ? state.contract : null;
  const myHand = useMemo(() => sortBelote(dealtHand ?? [], playContract), [dealtHand, playContract]);
  const playMap = useMemo(
    () =>
      new Map(
        // Обикновеният ход на картата (= с обява на белот, ако е първата фигура);
        // вариантът „Без обява“ (`belote: false`) се праща само от прозореца.
        legal
          .filter((a) => a.type === "PLAY" && (a as { belote?: boolean }).belote === undefined)
          .map((a) => [(a as { card: string }).card, a]),
      ),
    [legal],
  );
  const bidFor = (contract: Contract) =>
    legal.find((a): a is Extract<BeloteAction, { type: "BID" }> => a.type === "BID" && a.contract === contract);
  const passAction = legal.find((a) => a.type === "PASS");
  const contraAction = legal.find((a) => a.type === "CONTRA");
  const recontraAction = legal.find((a) => a.type === "RECONTRA");

  // Deal animation whenever a new deal's hand appears (multi-deal match).
  const dealtRef = useRef(0);
  useEffect(() => {
    if (state && dealtRef.current !== state.dealNo && (state.hands[seat]?.length ?? 0) > 0) {
      dealtRef.current = state.dealNo;
      requestAnimationFrame(() => dealIn(".aso-myhand .aso-card"));
      playCue("deal");
    }
  }, [state, seat, dealIn]);

  // My call in the auction: the choices come up as a popup over the (empty)
  // centre of the table — no hunting for a bar under the table.
  const bidding = !!state && state.phase === "BID" && myTurn;

  // „Белот“: първата фигура (поп или дама) коз, докато другата е в ръката ми →
  // прозорец „Обявяваш ли белот?“ (както наддаването), не тихо начисляване.
  const [beloteCard, setBeloteCard] = useState<{ card: string; node: HTMLElement | null; key: string } | null>(null);
  useEffect(() => {
    if (!myTurn) setBeloteCard(null);
  }, [myTurn]);

  if (!state) {
    return <SearchingOrOver title={title} phase={phase} seat={seat} result={result} />;
  }

  const myTeam = seat % 2;
  const seats = [0, 1, 2, 3];

  /** Първата фигура от белот (K/Q коз с другата в ръката, още необявен) — иска избор. */
  function beloteChoice(card: string): boolean {
    // Сървърът изброява „Без обява“ точно за първата фигура от белот (K/Q коз с
    // другата в ръката, още необявен) — същото правило, един източник.
    return legal.some((a) => a.type === "PLAY" && a.card === card && a.belote === false);
  }

  function send(card: string, node: HTMLElement | null, belote?: boolean) {
    // „Без обява“ е отделен позволен ход; „Обяви“ и обикновената карта са едно и също.
    const action =
      belote === false
        ? legal.find((a) => a.type === "PLAY" && a.card === card && a.belote === false)
        : playMap.get(card);
    if (!action) return;
    // the card will fly from this exact hand node when my PLAY event lands
    registerHandOrigin(card, node);
    playCue("flip");
    m.send(action);
  }

  function onPlay(card: string, node: HTMLElement | null) {
    if (!playMap.has(card)) return;
    if (beloteChoice(card)) {
      setBeloteCard({ card, node, key: `belote-${state!.dealNo}-${card}` });
      return;
    }
    send(card, node);
  }

  function answerBelote(announce: boolean) {
    if (!beloteCard) return;
    const { card, node } = beloteCard;
    setBeloteCard(null);
    send(card, node, announce);
  }

  return (
    <div className="mx-auto w-full max-w-[min(94vw,1240px)]">
      {/* Shared header: leaving mid-match resigns the seat (no bot finishing for us). */}
      <SceneHeader title={title} />

      <div ref={tableRef} style={{ position: "relative" }}>
        <Announcements banners={banners} />
        <FeltTable crest={contractGlyph(state.contract, t)} className="aso-table--compact">
          {seats
            .filter((s) => s !== seat)
            .map((s) => {
              const pos = relativePos(s, seat);
              const count = state.hands[s]?.length ?? 0;
              return (
                <Seat
                  key={s}
                  pos={pos}
                  name={nameFor(s)}
                  active={state.turn === s}
                  badge={<TeamDot team={s % 2} myTeam={myTeam} />}
                >
                  {/* Phones: side seats show a count, the top fan tightens. */}
                  {narrow && pos !== "top" ? (
                    <SeatCount count={count} />
                  ) : (
                    <div style={{ display: "flex" }}>
                      {Array.from({ length: count }).map((_, i) => (
                        <PlayingCard key={i} card="?" size="sm" style={{ marginLeft: i ? (narrow ? -44 : -24) : 0 }} />
                      ))}
                    </div>
                  )}
                </Seat>
              );
            })}

          <div className="aso-table__center" data-zone="trick">
            {displayTrick.length === 0 ? (
              <span className="text-sm text-ink-muted">
                {state.phase === "BID" ? t("belote.auction") : t("belote.emptyTrick")}
              </span>
            ) : (
              displayTrick.map((p) => (
                <TrickCardSlot
                  key={`${p.seat}-${p.card}`}
                  play={p}
                  originFor={originFor}
                  flight={flight}
                  size={narrow ? "sm" : "md"}
                />
              ))
            )}
          </div>

          <Seat
            pos="bottom"
            name={user?.displayName ?? t("game.you")}
            active={myTurn}
            badge={<TeamDot team={myTeam} myTeam={myTeam} />}
          >
            <div className="aso-myhand" data-zone="hand" style={{ display: "flex" }}>
              {myHand.map((card, i) => {
                const playable = myTurn && state.phase === "PLAY" && playMap.has(card);
                return (
                  // key by the card alone (cards are unique) — an index key
                  // remounted the hand's tail and replayed the deal-in on every play
                  <CardSlot
                    key={card}
                    index={i}
                    count={myHand.length}
                    card={card}
                    playable={playable}
                    onPlay={onPlay}
                  />
                );
              })}
            </div>
          </Seat>

          {state.trump ? <TrumpIndicator suit={state.trump as SuitChar} label={t("belote.contract")} /> : null}
        </FeltTable>
      </div>

      {/* Match scoreboard: игра до 151 + текущо раздаване. */}
      <div
        className="mt-4 flex flex-wrap items-center justify-center gap-3"
        data-zone="score"
        data-match={`${state.matchPoints[myTeam] ?? 0}:${state.matchPoints[myTeam === 0 ? 1 : 0] ?? 0}`}
        data-deal={state.dealNo}
        data-phase={state.phase}
        data-contract={state.contract ?? ""}
        data-doubling={state.doubling}
      >
        <ScorePill
          label={`${t("belote.match")} · ${t("belote.yourTeam")}`}
          value={state.matchPoints[myTeam] ?? 0}
          highlight
        />
        <ScorePill
          label={t("belote.theirTeam")}
          value={state.matchPoints[myTeam === 0 ? 1 : 0] ?? 0}
        />
        <span className="text-xs text-ink-muted">
          {t("belote.deal")} {state.dealNo} · {t("belote.target")} 151
          {state.hanging > 0 ? ` · ${t("belote.hanging")}: ${state.hanging}` : ""}
        </span>
      </div>
      <div className="mt-2 flex flex-wrap items-center justify-center gap-3">
        <ScorePill label={t("belote.dealPoints")} value={state.teamPoints[myTeam] ?? 0} highlight />
        <ScorePill label={t("belote.theirTeam")} value={state.teamPoints[myTeam === 0 ? 1 : 0] ?? 0} />
        {state.contract ? (
          <span className="rounded-full border border-brass-400/30 bg-felt-900/60 px-3 py-1 text-xs text-brass-100">
            {t("belote.contract")}: {contractGlyph(state.contract, t)}
            {state.doubling === 2 ? ` · ${t("belote.contra")}` : state.doubling === 4 ? ` · ${t("belote.recontra")}` : ""}
          </span>
        ) : null}
      </div>

      {state.declarations.length > 0 ? (
        <div className="mt-3 flex flex-wrap items-center justify-center gap-2">
          {state.declarations.map((d, i) => (
            <span
              key={i}
              className="rounded-full border px-3 py-1 text-xs"
              style={{
                borderColor: d.seat % 2 === myTeam ? "var(--brass-300)" : "rgba(217,178,95,.2)",
                background: "rgba(11,14,13,.5)",
                color: d.seat % 2 === myTeam ? "var(--brass-100)" : "var(--ink-muted)",
              }}
            >
              {t(`belote.decl.${d.kind}`)} +{d.value}
            </span>
          ))}
        </div>
      ) : null}

      {(state.belotePairs ?? []).length > 0 ? (
        <div className="mt-2 flex flex-wrap items-center justify-center gap-2" data-zone="belote-calls">
          {(state.belotePairs ?? []).map((p) => (
            <span
              key={`${p.seat}-${p.suit}`}
              className="rounded-full border px-3 py-1 text-xs"
              style={{
                borderColor: p.seat % 2 === myTeam ? "var(--brass-300)" : "rgba(217,178,95,.2)",
                background: "rgba(11,14,13,.5)",
                color: p.seat % 2 === myTeam ? "var(--brass-100)" : "var(--ink-muted)",
              }}
            >
              {t("belote.decl.belote")} {SUIT_GLYPH[p.suit] ?? ""} +20 · {nameFor(p.seat)}
            </span>
          ))}
        </div>
      ) : null}

      {/* „Белот“: избор при първата фигура — обяви (+20) или не. */}
      <DecisionPrompt
        open={!!beloteCard && myTurn && phase === "playing"}
        promptKey={beloteCard?.key ?? "belote"}
        title={t("belote.belotePrompt")}
        hint={t("belote.beloteHint", { suit: beloteCard ? (SUIT_GLYPH[beloteCard.card[1]!] ?? "") : "" })}
        testId="belote-belote"
        placement="top"
      >
        <div data-zone="belote-choice" className="flex flex-wrap items-center justify-center gap-2">
          <Button className="!py-2" data-action="belote-announce" onClick={() => answerBelote(true)}>
            {t("belote.announceBelote")}
          </Button>
          <Button variant="ghost" className="!py-2" data-action="belote-skip" onClick={() => answerBelote(false)}>
            {t("belote.noAnnounce")}
          </Button>
          <Button variant="ghost" className="!py-2" data-action="belote-cancel" onClick={() => setBeloteCard(null)}>
            {t("belote.otherCard")}
          </Button>
        </div>
      </DecisionPrompt>

      {/* The auction: a popup the moment it is my call. */}
      <DecisionPrompt
        open={bidding && phase === "playing"}
        promptKey={`bid-${state.dealNo}-${state.contract ?? "-"}-${state.doubling}-${state.declarer ?? "-"}`}
        title={t("belote.auction")}
        hint={
          state.contract
            ? `${t("belote.contract")}: ${contractGlyph(state.contract, t)} · ${nameFor(state.declarer ?? 0)}${
                state.doubling === 2 ? ` · ${t("belote.contra")}` : state.doubling === 4 ? ` · ${t("belote.recontra")}` : ""
              }`
            : t("belote.noBidYet")
        }
        testId="belote-bidding"
      >
        <div data-zone="bidding" className="flex flex-wrap items-center justify-center gap-2">
          {BID_LADDER.map((c) => {
            const bid = bidFor(c);
            return (
              <button
                key={c}
                type="button"
                disabled={!bid}
                onClick={() => bid && m.send(bid)}
                data-action="bid"
                data-contract={c}
                className="aso-bid"
                style={{
                  color: BID_INK[c],
                  width: 48,
                  height: 48,
                  opacity: bid ? 1 : 0.3,
                  fontSize: c === "NT" || c === "AT" ? "0.75rem" : undefined,
                }}
                title={c === "NT" ? t("belote.noTrumpFull") : c === "AT" ? t("belote.allTrumpFull") : undefined}
                aria-label={c === "NT" ? t("belote.noTrumpFull") : c === "AT" ? t("belote.allTrumpFull") : contractGlyph(c, t)}
              >
                {c === "NT" || c === "AT" ? contractGlyph(c, t) : <SuitGlyph suit={c} size={30} />}
              </button>
            );
          })}
          {contraAction ? (
            <Button variant="ghost" className="!py-2" data-action="contra" onClick={() => m.send(contraAction)}>
              {t("belote.contra")}
            </Button>
          ) : null}
          {recontraAction ? (
            <Button variant="ghost" className="!py-2" data-action="recontra" onClick={() => m.send(recontraAction)}>
              {t("belote.recontra")}
            </Button>
          ) : null}
          {passAction ? (
            <Button variant="ghost" className="!py-2" data-action="pass" onClick={() => m.send(passAction)}>
              {t("belote.pass")}
            </Button>
          ) : null}
        </div>
      </DecisionPrompt>

      {/* Последно раздаване (между раздаванията). */}
      {state.lastDeal && state.dealNo > state.lastDeal.dealNo ? (
        <p className="mt-3 text-center text-xs text-ink-muted">
          {t("belote.lastDeal")} #{state.lastDeal.dealNo}: {contractGlyph(state.lastDeal.contract, t)}
          {state.lastDeal.valat !== null ? ` · ${t("belote.valat")}` : ""}
          {state.lastDeal.inside ? ` · ${t("belote.inside")}` : ""}
          {" · "}
          {state.lastDeal.awarded[myTeam]}:{state.lastDeal.awarded[myTeam === 0 ? 1 : 0]}
        </p>
      ) : null}

      {phase === "over" && result ? <GameOverPanel seat={seat} result={result} /> : null}
    </div>
  );
}

function CardSlot({
  index,
  count,
  card,
  playable,
  onPlay,
}: {
  index: number;
  count: number;
  card: string;
  playable: boolean;
  onPlay: (card: string, node: HTMLElement | null) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  return (
    <div ref={ref} style={{ marginLeft: index ? -fitOverlap(count, "md") : 0 }}>
      <PlayingCard
        card={card}
        size="md"
        dimmed={!playable}
        interactive
        onClick={playable ? () => onPlay(card, ref.current) : undefined}
      />
    </div>
  );
}

function TeamDot({ team, myTeam }: { team: number; myTeam: number }) {
  return (
    <span
      style={{
        width: 8,
        height: 8,
        borderRadius: "50%",
        background: team === myTeam ? "var(--win)" : "var(--loss)",
        display: "inline-block",
      }}
    />
  );
}


function ScorePill({ label, value, highlight }: { label: string; value: number; highlight?: boolean }) {
  return (
    <div
      className="rounded-full border px-4 py-1.5 text-sm"
      style={{
        borderColor: highlight ? "var(--brass-300)" : "rgba(217,178,95,.2)",
        background: "rgba(11,14,13,.5)",
        color: highlight ? "var(--brass-100)" : "var(--ink-300)",
      }}
    >
      {label}: <span className="tnum font-bold">{value}</span>
    </div>
  );
}

function SearchingOrOver({
  title,
  phase,
  seat,
  result,
}: {
  title: string;
  phase: string;
  seat: number;
  result: ReturnType<typeof useMatch>["result"];
}) {
  const { t } = useTranslation();
  return (
    <div className="mx-auto max-w-md text-center">
      <SceneHeader title={title} />
      {phase === "over" && result ? (
        <GameOverPanel seat={seat} result={result} />
      ) : (
        <div className="flex flex-col items-center gap-4 rounded-panel border border-brass-400/15 bg-felt-800/80 px-10 py-12">
          <span className="size-8 animate-spin rounded-full border-2 border-brass-300 border-t-transparent" />
          <p className="text-ink-300">{t("game.searching")}</p>
        </div>
      )}
    </div>
  );
}

