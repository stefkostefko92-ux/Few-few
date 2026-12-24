/**
 * Dev-only showcase fixtures. Drives every game's REAL engine to a lively
 * mid-game position, then redacts it for seat 0 — so the actual game views can
 * render a faithful table without a live server. Used by showcase.tsx via the
 * fake socket (socket.demo).
 */
import { getEngine, SeededRng } from "@aso/game-core";
import { seatsFor, type GameKey, type MatchPlayerInfo } from "@aso/shared";

export interface Fixture {
  matchId: string;
  game: GameKey;
  seat: number;
  players: MatchPlayerInfo[];
  state: unknown;
  legalActions: unknown[];
  turn: number | null;
}

/** How many half-moves to advance before presenting (a developed position). */
const MOVES: Partial<Record<GameKey, number>> = {
  CHESS: 8, DRAUGHTS: 6, BACKGAMMON: 2, LUDO: 6, DICE: 1,
  SANTASE: 5, BELOTE: 9, KENT: 3, BRIDGE: 6,
  WAR: 3, GOFISH: 4, DOMINO: 6, RUMMY: 4, SVARA: 3,
  BATTLESHIP: 7, BINGO: 6, WORDS: 3,
  EIGHTBALL: 0, NINEBALL: 0, SNOOKER: 0, MAGNAT: 30,
};

function actingSeat(engine: ReturnType<typeof getEngine>, state: unknown, seats: number): number {
  for (let s = 0; s < seats; s++) if (engine.legalActions(state, s).length > 0) return s;
  return -1;
}

export function buildFixture(game: GameKey): Fixture {
  const engine = getEngine(game);
  const seats = seatsFor(game);
  const rng = new SeededRng(`${game}-showcase`);
  let state = engine.init({ seats }, rng);
  // ?moves=N: друга позиция (напр. 0 = наддаването); нечисло → подразбиране.
  const asked = Number.parseInt(new URLSearchParams(globalThis.location?.search ?? "").get("moves") ?? "", 10);
  const target = Number.isNaN(asked) ? (MOVES[game] ?? 4) : asked;

  let moves = 0;
  while (moves < 60 && !engine.isTerminal(state)) {
    const s = actingSeat(engine, state, seats);
    if (s < 0) {
      // Server-driven engines (Бинго): advance with the host's timed action.
      const srv = engine.serverAction?.(state);
      if (!srv || moves >= target) break;
      state = engine.reduce(state, srv.action, rng).state;
      moves++;
      continue;
    }
    // Once enough moves are in, stop on seat 0's turn for an interactive look.
    if (moves >= target && s === 0) break;
    const legal = engine.legalActions(state, s);
    const pick = (engine.bot && engine.bot(state, s, rng)) || legal[0];
    state = engine.reduce(state, pick, rng).state;
    moves++;
  }

  // Showcase-only: the Магнат bot rarely completes a monopoly within the fixture
  // window, so seed a developed skyline (owners + house levels incl. a hotel)
  // purely so the 3D buildings are visible in screenshots. Dev harness only.
  if (game === "MAGNAT") {
    const st = state as { owner: number[]; houses: number[] };
    const props = [1, 3, 6, 8, 9, 11, 13, 14, 16, 18, 19, 21, 23, 24, 26, 27];
    const levels = [1, 2, 3, 4, 5, 2, 3, 4, 1, 5, 2, 3, 4, 5, 1, 3];
    props.forEach((t, k) => {
      st.owner[t] = k % 4;
      st.houses[t] = levels[k % levels.length]!;
    });
  }

  const seat = 0;
  const legalActions = engine.legalActions(state, seat);
  const redacted = engine.redact(state, seat) as Record<string, unknown>;
  const turn = typeof redacted.turn === "number" ? (redacted.turn as number) : 0;
  const players: MatchPlayerInfo[] = Array.from({ length: seats }, (_, i) => ({
    seat: i,
    displayName: i === 0 ? "Admin" : `Бот ${i}`,
    isBot: i !== 0,
  }));

  return { matchId: `demo-${game}`, game, seat, players, state: redacted, legalActions, turn };
}
