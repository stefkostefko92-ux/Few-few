import { rankOf, suitOf, type Card, type Suit } from "./cards.js";

/**
 * Белот declarations (обяви) — терца / петдесет / сто / каре / белот (§4.1).
 * Pure, deterministic detection + resolution so it can be unit-tested and
 * replayed. Sequences (терца/50/100) and carrés are compared SEPARATELY: the team
 * with the best sequence scores all its sequences, the team with the best carré
 * scores all its carrés; a carré does not eliminate a sequence (belot.bg „Правила“;
 * bg.wikipedia „Белот“ — default without a side agreement). Belote (K+Q of trump) is detected here for
 * reference, but it is NOT scored by possession: belote-rebelote is awarded by
 * the play engine when both trump figures are actually played (see belote.ts).
 *
 * Contract modes: a plain Suit (that suit is trump), "AT" (всичко коз — every
 * suit is trump, belote counts in all four suits), "NT" (без коз — NO
 * declarations of any kind score).
 */

export type DeclMode = Suit | "AT" | "NT";

export type DeclKind = "tierce" | "fifty" | "hundred" | "carre" | "belote";

export interface Declaration {
  seat: number;
  kind: DeclKind;
  value: number;
  /** Natural index of the top card (sequences) or the rank's place in CARRE_ORDER (carré). */
  top: number;
  suit?: Suit;
  trump: boolean;
}

/** Natural card order for sequences (not the belote trick-strength order). */
const NATURAL: Record<string, number> = { "7": 0, "8": 1, "9": 2, T: 3, J: 4, Q: 5, K: 6, A: 7 };

/**
 * Order of four-of-a-kind ranks (bg.wikipedia „Белот“, „Комбинации“): 7, 8, 10, Q, K, A, 9, J
 * ascending. Points dominate (J 200 > 9 150 > the rest 100); among the 100-point
 * carrés the higher rank wins: A > K > Q > 10.
 */
const CARRE_ORDER: Record<string, number> = { "7": 0, "8": 1, T: 2, Q: 3, K: 4, A: 5, "9": 6, J: 7 };

const CARRE_VALUE: Record<string, number> = { J: 200, "9": 150, A: 100, T: 100, K: 100, Q: 100 };

const ALL_SUITS = ["S", "H", "D", "C"] as const satisfies readonly Suit[];

/** Detect all sequences (len>=3), carrés, and belote in a single hand. */
export function detectHand(hand: Card[], mode: DeclMode, seat: number): Declaration[] {
  if (mode === "NT") return []; // без коз: никакви обяви
  const out: Declaration[] = [];
  const trumpSuits: readonly Suit[] = mode === "AT" ? ALL_SUITS : [mode];

  // ── Sequences: per suit, runs of consecutive natural ranks. ──
  for (const suit of ALL_SUITS) {
    const idxs = hand
      .filter((c) => suitOf(c) === suit)
      .map((c) => NATURAL[rankOf(c)] ?? -1)
      .sort((a, b) => a - b);
    let runStart = 0;
    for (let i = 1; i <= idxs.length; i++) {
      const broken = i === idxs.length || idxs[i] !== (idxs[i - 1] ?? -99) + 1;
      if (broken) {
        const len = i - runStart;
        if (len >= 3) {
          const top = idxs[i - 1]!;
          const value = len >= 5 ? 100 : len === 4 ? 50 : 20;
          const kind: DeclKind = len >= 5 ? "hundred" : len === 4 ? "fifty" : "tierce";
          out.push({ seat, kind, value, top, suit, trump: trumpSuits.includes(suit) });
        }
        runStart = i;
      }
    }
  }

  // ── Carrés: four of a kind across suits (J/9/A/T/K/Q only). ──
  const byRank = new Map<string, number>();
  for (const c of hand) byRank.set(rankOf(c), (byRank.get(rankOf(c)) ?? 0) + 1);
  for (const [rank, count] of byRank) {
    if (count === 4 && CARRE_VALUE[rank]) {
      out.push({ seat, kind: "carre", value: CARRE_VALUE[rank]!, top: CARRE_ORDER[rank] ?? 0, trump: false });
    }
  }

  // ── Belote: King + Queen of a trump suit (all four suits in „всичко коз"). ──
  for (const suit of trumpSuits) {
    if (hand.includes(`K${suit}`) && hand.includes(`Q${suit}`)) {
      out.push({ seat, kind: "belote", value: 20, top: NATURAL["K"] ?? 6, suit, trump: true });
    }
  }

  return out;
}

/** Comparison key within ONE class (sequences or carrés): value, then top card / carré rank, then trump. */
function strength(d: Declaration): number {
  return d.value * 1000 + d.top * 10 + (d.trump ? 1 : 0);
}

export interface ResolvedDeclarations {
  /** Declaration points per team [A={0,2}, B={1,3}]. */
  teamPoints: [number, number];
  /** Declarations that actually scored (for display), incl. belote. */
  scored: Declaration[];
}

/**
 * Resolve declarations across all four hands. Two independent comparisons:
 *  - sequences (tierce/fifty/hundred): the team with the strongest sequence scores
 *    ALL its sequences, the other team none; exact tie → nobody scores sequences;
 *  - carrés: the team with the strongest carré (value J 200 > 9 150 > A/K/Q/10 100)
 *    scores ALL its carrés, the other team none.
 * A carré never eliminates a sequence and vice versa. Belote (K+Q of trump) is
 * deliberately excluded — it is scored during play (belote-rebelote), not by
 * possession at deal time.
 */
export function resolveDeclarations(hands: Card[][], mode: DeclMode): ResolvedDeclarations {
  const teamOf = (seat: number) => seat % 2;
  const all = hands.flatMap((h, seat) => detectHand(h, mode, seat));

  const teamPoints: [number, number] = [0, 0];
  const scored: Declaration[] = [];

  for (const isCarre of [false, true]) {
    const group = all.filter((d) => d.kind !== "belote" && (d.kind === "carre") === isCarre);
    if (group.length === 0) continue;
    const bestOf = (t: number) =>
      group.filter((d) => teamOf(d.seat) === t).reduce((m, d) => Math.max(m, strength(d)), 0);
    const a = bestOf(0);
    const b = bestOf(1);
    const winner = a > b ? 0 : b > a ? 1 : -1; // -1 = exact tie, nobody scores this class
    if (winner < 0) continue;
    for (const d of group) {
      if (teamOf(d.seat) === winner) {
        teamPoints[winner as 0 | 1] += d.value;
        scored.push(d);
      }
    }
  }

  return { teamPoints, scored };
}
