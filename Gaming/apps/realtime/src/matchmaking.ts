import { randomUUID } from "node:crypto";
import type { Server } from "socket.io";
import { prisma, type GameKey } from "@aso/db";
import { GAME_ENGINES, generateSeed, type AnyEngine } from "@aso/game-core";
import {
  DEFAULT_BOT_DIFFICULTY,
  MAGNAT_PRESETS,
  PROFILE_SCOPE,
  SOCKET_EVENTS,
  STARTING_MMR,
  buyInFor,
  isBotDifficulty,
  isGameKey,
  seatsFor,
  type BotDifficulty,
} from "@aso/shared";
import { GameRoom, type RoomSeat, type RoomSnapshot } from "./room.js";
import type { Lobby, LobbyReturnInfo } from "./lobby.js";
import { RandomBot } from "./bot.js";
import { redis } from "./redis.js";
import { env } from "./env.js";
import { logger } from "./logger.js";
import { notifyBlocked, playBlockedAmong } from "./responsible.js";
import { botName } from "./lobby.js";

/** Слотът „рамка на аватара“ в инвентара (козметика за профила). */
const FRAME_PREFIX = `${PROFILE_SCOPE}.FRAME.`;

/** Резултат от влизане в опашка. */
export type JoinQueueResult = "joined" | "no_engine" | "self_excluded" | "daily_limit" | "insufficient_chips";

interface QueueDesc {
  game: GameKey;
  mode: string;
}

/** Per-session engine config derived from the queue mode (e.g. Магнат presets). */
function configFor(q: QueueDesc): unknown {
  if (q.game === "MAGNAT") return MAGNAT_PRESETS[q.mode] ?? MAGNAT_PRESETS.classic;
  return undefined;
}

/** Fresh match seed: cryptographically random — except the e2e stack's fixed
 *  per-game seed (E2E_SEEDS, honoured ONLY with NODE_ENV=test). */
const matchSeed = (game: GameKey): string => env.e2eSeeds.get(game) ?? generateSeed();

const queueKey = (q: QueueDesc): string => `mm:${q.game}:${q.mode}`;
const joinedField = (q: QueueDesc, userId: string): string => `${q.game}:${q.mode}:${userId}`;
const JOINED_HASH = "mm:joined";
// Redis-backed so any node's joins are visible to whichever node is matching.
const ACTIVE_SET = "mm:active"; // set of active queue keys
/** Отказ от маса със залог — същият код като входната проверка в index.ts. */
const INSUFFICIENT_CHIPS_MSG = { code: "insufficient_chips", message: "Нямаш достатъчно чипове за тази маса" };
const DIFFICULTY_HASH = "mm:difficulty"; // userId → preferred bot difficulty (for bot-filled seats)
const LEADER_KEY = "mm:leader"; // single-matcher lease
const LEADER_TTL_MS = 3000;

/** Parse a queue key (`mm:GAME:MODE`) back into a QueueDesc. */
function parseQueueKey(key: string): QueueDesc | null {
  const parts = key.split(":");
  if (parts.length !== 3 || parts[0] !== "mm") return null;
  const game = parts[1]!;
  if (!isGameKey(game)) return null;
  return { game, mode: parts[2]! };
}

interface QueuedPlayer {
  userId: string;
  mmr: number;
  waitedMs: number;
}

/** MMR tolerance widens the longer a player waits. */
const mmrWindow = (waitedMs: number): number => 100 + Math.floor(waitedMs / 1000) * 60;

/**
 * Matchmaker. Game state (rooms) lives in THIS node's memory; the queues,
 * active-queue set, player names, and the matcher lease live in Redis so the
 * server scales horizontally: every node can seat connections and own some
 * matches, but only the node holding the Redis leader lease forms new matches
 * (so players are never double-matched). Cross-node room operations are
 * forwarded by the server (see index.ts) via the Socket.IO cluster adapter.
 */
export class Matchmaker {
  private readonly rooms = new Map<string, GameRoom>();
  /** matchId → party snapshot, so the lobby layer can regroup after the match. */
  private readonly lobbyReturns = new Map<string, LobbyReturnInfo>();
  /** Set by index.ts: called when a lobby-started match is reaped. */
  onLobbyMatchEnded?: (info: LobbyReturnInfo) => void;
  private readonly nodeId = randomUUID();
  private timer?: NodeJS.Timeout;

  constructor(private readonly io: Server) {}

  start(): void {
    this.timer = setInterval(() => void this.tick(), 1000);
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
  }

  /** Finalize every in-flight match this node owns (graceful shutdown). */
  async drain(): Promise<void> {
    await Promise.allSettled([...this.rooms.values()].map((r) => r.abortForShutdown()));
  }

  getRoom(matchId: string): GameRoom | undefined {
    return this.rooms.get(matchId);
  }

  /** Count of live (unfinished) matches this node owns — for metrics. */
  activeRoomCount(): number {
    let n = 0;
    for (const r of this.rooms.values()) if (!r.isDone) n++;
    return n;
  }

  /**
   * Snapshot every live match owned by THIS node, for the admin live-tables view
   * (§14). Multi-node caveat: game state lives in the owning node's memory, so a
   * single node only sees its own rooms — the admin endpoint aggregates by
   * querying each realtime node (or, single-node, this is the full picture).
   */
  listActiveRooms(): RoomSnapshot[] {
    const out: RoomSnapshot[] = [];
    for (const r of this.rooms.values()) if (!r.isDone) out.push(r.snapshot());
    // Longest-running first — that's what staff scan for (stuck / abandoned tables).
    return out.sort((a, b) => b.ageMs - a.ageMs);
  }

  /** The active (unfinished) room a user is seated in ON THIS NODE, if any.
   *  Стая, където мястото му е оттеглено (бот го замества без връщане), не се брои. */
  activeRoomForUser(userId: string): GameRoom | undefined {
    for (const room of this.rooms.values()) {
      if (!room.isDone && room.hasLiveSeat(userId)) return room;
    }
    return undefined;
  }

  activeMatchIdForUser(userId: string): string | undefined {
    return this.activeRoomForUser(userId)?.matchId;
  }

  /** Launch a match from an assembled lobby (host pressed start). Returns id. */
  async startFromLobby(lobby: Lobby): Promise<string> {
    const members = lobby.slots.flatMap((s) => (s.userId && !s.isBot ? [s.userId] : []));
    // Отговорна игра: никой самоизключен или стигнал дневния си лимит не сяда на
    // маса (хостът научава само, че някой от групата не може).
    const excluded = await playBlockedAmong(members);
    if (excluded.size > 0) {
      notifyBlocked(this.io, excluded, [lobby.hostUserId]);
      throw new Error("blocked member (self-excluded or daily limit)");
    }
    if (!(await this.allAffordBuyIn(members, lobby.game, [lobby.hostUserId]))) {
      throw new Error("buy-in not covered");
    }
    const seed = matchSeed(lobby.game);
    const match = await prisma.match.create({
      data: { game: lobby.game, mode: lobby.mode, seed },
    });
    const seats = await this.withFrames(lobby.toRoomSeats(seed));
    // No member may be double-seated in another live match on this node.
    for (const s of seats) if (s.userId) this.activeRoomForUser(s.userId)?.resign(s.userId);
    const room = new GameRoom(this.io, match.id, lobby.game, seats, seed, lobby.config);
    this.rooms.set(match.id, room);
    // Snapshot the party so the lobby can be recreated when the match ends.
    this.lobbyReturns.set(match.id, {
      game: lobby.game,
      mode: lobby.mode,
      visibility: lobby.visibility,
      hostUserId: lobby.hostUserId,
      members: seats.map((s) => ({
        userId: s.userId,
        displayName: s.displayName,
        seat: s.seat,
        isBot: s.isBot,
      })),
      config: lobby.config,
    });
    room.start();
    logger.info(
      { matchId: match.id, game: lobby.game, lobbyId: lobby.id, seats: seats.length },
      "match created from lobby",
    );
    return match.id;
  }

  private engineFor(game: GameKey): AnyEngine | undefined {
    return GAME_ENGINES[game];
  }

  async joinQueue(
    userId: string,
    game: GameKey,
    mode = "ranked",
    difficulty?: BotDifficulty,
  ): Promise<JoinQueueResult> {
    if (!this.engineFor(game)) return "no_engine";
    // Отговорна игра: при самоизключване или достигнат дневен лимит опашките са затворени.
    const excluded = await playBlockedAmong([userId]);
    const block = excluded.get(userId);
    if (block) {
      notifyBlocked(this.io, excluded);
      return block.code;
    }
    // Масата със залог приема само играч с пълен залог в портфейла (сървърът
    // решава — не клиентът, нито само входната точка в index.ts).
    if (!(await this.affordsBuyIn(userId, game))) {
      this.io.to(`u:${userId}`).emit(SOCKET_EVENTS.ERROR, INSUFFICIENT_CHIPS_MSG);
      return "insufficient_chips";
    }
    const q: QueueDesc = { game, mode };
    // Remember this player's preferred bot strength for any bot-filled seats.
    if (difficulty) await redis.hset(DIFFICULTY_HASH, userId, difficulty);
    // A user may sit in exactly ONE queue at a time. Without this a client can
    // QUEUE_JOIN repeatedly with different (game,mode) pairs and be matched into
    // several live matches at once → results/chips/XP credited multiple times.
    await this.leaveAllQueues(userId);
    const rating = await prisma.ratingPerGame.findUnique({
      where: { userId_game: { userId, game } },
    });
    const mmr = rating?.mmr ?? STARTING_MMR;
    await redis.zadd(queueKey(q), mmr, userId);
    await redis.hset(JOINED_HASH, joinedField(q, userId), Date.now().toString());
    await redis.sadd(ACTIVE_SET, queueKey(q));
    return "joined";
  }

  /** Server-authoritative buy-in gate: can this user cover the wallet stake for
   *  a betting game (§11.4)? Non-betting games are always affordable. The client
   *  gates too, but a crafted client must not sit at a table it can't pay for. */
  async affordsBuyIn(userId: string, game: GameKey): Promise<boolean> {
    const buyIn = buyInFor(game);
    if (buyIn === undefined) return true;
    const u = await prisma.user.findUnique({ where: { id: userId }, select: { chips: true } });
    return Number(u?.chips ?? 0n) >= buyIn;
  }

  /**
   * Buy-in gate for EVERY way onto a betting table, not just the ranked queue:
   * lobby starts and friend invites used to seat players without it, and with
   * the wallet clamp a 0-chip account played Свара with no downside (minting
   * chips). Returns true if everyone can cover the stake; otherwise tells each
   * affected player (and `notify` extras, e.g. the host) and returns false.
   */
  private async allAffordBuyIn(userIds: string[], game: GameKey, notify: string[] = []): Promise<boolean> {
    const short: string[] = [];
    for (const id of userIds) if (!(await this.affordsBuyIn(id, game))) short.push(id);
    if (short.length === 0) return true;
    const msg = { code: "insufficient_chips", message: "Някой на масата няма достатъчно чипове за залога" };
    for (const id of new Set([...short, ...notify])) this.io.to(`u:${id}`).emit(SOCKET_EVENTS.ERROR, msg);
    logger.info({ game, short: short.length }, "betting table refused: buy-in not covered");
    return false;
  }

  /** True if the user currently sits in any matchmaking queue. */
  async isQueued(userId: string): Promise<boolean> {
    const keys = await redis.smembers(ACTIVE_SET);
    for (const key of keys) {
      if ((await redis.zscore(key, userId)) !== null) return true;
    }
    return false;
  }

  async leaveAllQueues(userId: string): Promise<void> {
    const keys = await redis.smembers(ACTIVE_SET);
    for (const key of keys) {
      const q = parseQueueKey(key);
      if (!q) continue;
      await redis.zrem(queueKey(q), userId);
      await redis.hdel(JOINED_HASH, joinedField(q, userId));
    }
  }

  /** Acquire/refresh the single-matcher lease. Only the holder forms matches. */
  private async isLeader(): Promise<boolean> {
    try {
      const got = await redis.set(LEADER_KEY, this.nodeId, "PX", LEADER_TTL_MS, "NX");
      if (got) return true;
      const cur = await redis.get(LEADER_KEY);
      if (cur === this.nodeId) {
        await redis.set(LEADER_KEY, this.nodeId, "PX", LEADER_TTL_MS);
        return true;
      }
    } catch {
      // If Redis is unreachable, fall back to acting as leader (single-node dev).
      return true;
    }
    return false;
  }

  private async tick(): Promise<void> {
    // Reap finished local rooms on every node (regrouping lobby parties).
    for (const [id, room] of this.rooms) {
      if (!room.isDone) continue;
      this.rooms.delete(id);
      const back = this.lobbyReturns.get(id);
      if (back) {
        this.lobbyReturns.delete(id);
        try {
          this.onLobbyMatchEnded?.(back);
        } catch (err) {
          logger.warn({ err, matchId: id }, "lobby regroup failed");
        }
      }
    }

    // Only the leader forms matches (avoids double-matching across nodes).
    if (!(await this.isLeader())) return;
    const keys = await redis.smembers(ACTIVE_SET);
    for (const key of keys) {
      const q = parseQueueKey(key);
      if (!q) {
        await redis.srem(ACTIVE_SET, key);
        continue;
      }
      try {
        await this.matchQueue(q);
      } catch (err) {
        logger.error({ err, q }, "matchmaking tick failed");
      }
    }
  }

  private async matchQueue(q: QueueDesc): Promise<void> {
    const required = seatsFor(q.game);
    const raw = await redis.zrange(queueKey(q), 0, -1, "WITHSCORES");
    if (raw.length === 0) {
      await redis.srem(ACTIVE_SET, queueKey(q)); // empty — stop scanning it
      return;
    }

    const now = Date.now();
    const players: QueuedPlayer[] = [];
    for (let i = 0; i < raw.length; i += 2) {
      const userId = raw[i];
      if (!userId) continue;
      const mmr = Number(raw[i + 1] ?? STARTING_MMR);
      const joinedRaw = await redis.hget(JOINED_HASH, joinedField(q, userId));
      players.push({ userId, mmr, waitedMs: now - Number(joinedRaw || now) });
    }

    // Самоизключил се или стигнал лимита, докато чака → изваждаме го от опашката.
    const excluded = await playBlockedAmong(players.map((p) => p.userId));
    if (excluded.size > 0) {
      await this.dequeue(q, [...excluded.keys()]);
      notifyBlocked(this.io, excluded);
      for (let i = players.length - 1; i >= 0; i--) if (excluded.has(players[i]!.userId)) players.splice(i, 1);
      if (players.length === 0) return;
    }

    // Маса със залог: портфейлът се проверява пак при сядане — докато е чакал,
    // играчът може да е паднал под залога (друга маса, админ дебит, clawback).
    if (buyInFor(q.game) !== undefined) {
      const short = new Set<string>();
      for (const p of players) if (!(await this.affordsBuyIn(p.userId, q.game))) short.add(p.userId);
      if (short.size > 0) {
        await this.dequeue(q, [...short]);
        for (const id of short) this.io.to(`u:${id}`).emit(SOCKET_EVENTS.ERROR, INSUFFICIENT_CHIPS_MSG);
        for (let i = players.length - 1; i >= 0; i--) if (short.has(players[i]!.userId)) players.splice(i, 1);
        if (players.length === 0) return;
      }
    }

    // Form full human matches: a contiguous (mmr-sorted) window of `required`
    // players whose spread fits the (wait-widened) tolerance.
    while (players.length >= required) {
      const group = players.slice(0, required);
      const spread = group[group.length - 1]!.mmr - group[0]!.mmr;
      const window = mmrWindow(Math.max(...group.map((p) => p.waitedMs)));
      if (spread <= window) {
        const ids = group.map((p) => p.userId);
        await this.dequeue(q, ids);
        await this.createMatch(q, ids, 0);
        players.splice(0, required);
      } else {
        break;
      }
    }

    // Bot fallback: once the longest-waiting player passes the threshold, seat
    // whoever is still queued and fill the remaining seats with bots.
    const longestWait = players.reduce((m, p) => Math.max(m, p.waitedMs), 0);
    if (players.length > 0 && longestWait >= env.BOT_FALLBACK_SECONDS * 1000) {
      const humans = players.slice(0, required).map((p) => p.userId);
      await this.dequeue(q, humans);
      await this.createMatch(q, humans, required - humans.length);
    }
  }

  private async dequeue(q: QueueDesc, userIds: string[]): Promise<void> {
    for (const id of userIds) {
      await redis.zrem(queueKey(q), id);
      await redis.hdel(JOINED_HASH, joinedField(q, id));
    }
  }

  /**
   * Сложените рамки на аватара (козметика за камъни) за човешките места —
   * едно четене за цялата маса. Грешка в четенето не спира мача: без рамки.
   */
  private async withFrames(seats: RoomSeat[]): Promise<RoomSeat[]> {
    const ids = seats.flatMap((s) => (s.userId && !s.isBot ? [s.userId] : []));
    if (ids.length === 0) return seats;
    let rows: Array<{ userId: string; cosmeticId: string }> = [];
    try {
      rows = await prisma.inventoryItem.findMany({
        where: { userId: { in: ids }, equipped: true, cosmeticId: { startsWith: FRAME_PREFIX } },
        select: { userId: true, cosmeticId: true },
      });
    } catch (err) {
      logger.warn({ err }, "frames lookup failed — seating without frames");
    }
    const byUser = new Map(rows.map((r) => [r.userId, r.cosmeticId]));
    return seats.map((s) => {
      const frame = s.userId ? byUser.get(s.userId) : undefined;
      return frame ? { ...s, frame } : s;
    });
  }

  /** Display names from the DB (node-agnostic), keyed by id. */
  private async namesFor(userIds: string[]): Promise<Map<string, string>> {
    if (userIds.length === 0) return new Map();
    const users = await prisma.user.findMany({
      where: { id: { in: userIds } },
      select: { id: true, displayName: true },
    });
    return new Map(users.map((u) => [u.id, u.displayName]));
  }

  /**
   * Seat invited friends into a private match immediately, filling any
   * remaining seats with bots (so any game works for a 1:1 invite). Returns the
   * matchId. Skips users already in an active match on this node.
   */
  async createPrivateMatch(userIds: string[], game: GameKey): Promise<string | null> {
    if (!this.engineFor(game)) return null;
    const free = userIds.filter((id) => !this.activeRoomForUser(id));
    if (free.length === 0) return null;
    const seats = Math.max(2, seatsFor(game));
    const humans = free.slice(0, seats);
    const excluded = await playBlockedAmong(humans);
    if (excluded.size > 0) {
      notifyBlocked(this.io, excluded, humans);
      return null;
    }
    if (!(await this.allAffordBuyIn(humans, game))) return null;
    const q: QueueDesc = { game, mode: "private" };
    // Pull each invitee out of EVERY queue (not just `private`) so the leader
    // can't also match them from the ranked queue into a second live match.
    for (const id of humans) await this.leaveAllQueues(id);
    return this.createMatch(q, humans, seats - humans.length);
  }

  /** Create a match: human seats first, then `botFill` bot seats. Returns id. */
  private async createMatch(q: QueueDesc, userIds: string[], botFill: number): Promise<string> {
    // Belt-and-suspenders against double-seating: end any live match a player is
    // still in before seating them into a new one (mirrors startFromLobby).
    for (const id of userIds) this.activeRoomForUser(id)?.resign(id);
    const seed = matchSeed(q.game);
    const [match, names] = await Promise.all([
      prisma.match.create({ data: { game: q.game, mode: q.mode, seed } }),
      this.namesFor(userIds),
    ]);
    const seats: RoomSeat[] = userIds.map((userId, seat) => ({
      seat,
      userId,
      isBot: false,
      displayName: names.get(userId) ?? "Играч",
    }));
    // Bot strength follows the first human seat's preference (bots only fill
    // seats a human queued for); defaults to NORMAL for legacy/host paths.
    const pref = userIds.length > 0 ? await redis.hget(DIFFICULTY_HASH, userIds[0]!) : null;
    const difficulty: BotDifficulty = isBotDifficulty(pref) ? pref : DEFAULT_BOT_DIFFICULTY;
    for (let b = 0; b < botFill; b++) {
      const seat = userIds.length + b;
      seats.push({
        seat,
        userId: null,
        isBot: true,
        displayName: botName(b + 1),
        bot: new RandomBot(`${seed}:bot:${seat}`, difficulty),
      });
    }
    const config = configFor(q);
    const room = new GameRoom(this.io, match.id, q.game, await this.withFrames(seats), seed, config);
    this.rooms.set(match.id, room);
    room.start();
    logger.info(
      { matchId: match.id, game: q.game, humans: userIds.length, bots: botFill },
      "match created",
    );
    return match.id;
  }
}
