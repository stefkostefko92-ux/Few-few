import { z } from "zod";
import { isGameKey, type GameKey } from "./games.js";

/**
 * Cosmetics (§11.1). Bought with gems (premium currency acquired with euro, VIP
 * stipend or achievements) — never with money directly, and never affecting
 * gameplay. Most are scoped to one game (the same felt bought for Belote and
 * Santase are distinct items); PROFILE items follow the player everywhere — the
 * avatar frame every opponent sees, the confetti of a win. Some are VIP-exclusive
 * (require an active VIP subscription).
 *
 * cosmeticId format: `${SCOPE}.${TYPE}.${variant}` e.g. "BELOTE.FELT.sapphire",
 * "PROFILE.FRAME.ruby".
 */

export const COSMETIC_TYPES = ["FELT", "CARDBACK", "BOARD", "CUE", "ESTATE", "FRAME", "WINFX"] as const;
export type CosmeticType = (typeof COSMETIC_TYPES)[number];

/** Козметика за профила (не за една игра): рамка на аватара, победна заря. */
export const PROFILE_SCOPE = "PROFILE" as const;
export type CosmeticScope = GameKey | typeof PROFILE_SCOPE;
export const isCosmeticScope = (v: string): v is CosmeticScope => v === PROFILE_SCOPE || isGameKey(v);

export interface Cosmetic {
  id: string;
  game: CosmeticScope;
  type: CosmeticType;
  name: string;
  gemPrice: number;
  vipExclusive: boolean;
  /** Display + application colours; meaning depends on `type`. */
  colors: { a: string; b: string };
}

/** Games that play on the felt card table (support CARDBACK; FELT too). */
const CARD_GAMES: GameKey[] = [
  "BELOTE",
  "SANTASE",
  "SVARA",
  "KENT",
  "BRIDGE",
  "WAR",
  "RUMMY",
  "GOFISH",
];

/** Other games drawn on the same felt table (FeltTable) — FELT only. */
const FELT_ONLY_GAMES: GameKey[] = ["DOMINO", "BINGO", "BATTLESHIP", "WORDS", "DICE"];

/** Games on a checkered board (support BOARD square themes). */
const BOARD_GAMES: GameKey[] = ["CHESS", "DRAUGHTS"];

/** Cue-sport games (support CUE cloth themes). */
const CUE_GAMES: GameKey[] = ["EIGHTBALL", "NINEBALL", "SNOOKER"];

/** Property board game (supports ESTATE board-felt themes). */
const ESTATE_GAMES: GameKey[] = ["MAGNAT"];

interface Template {
  variant: string;
  name: string;
  a: string;
  b: string;
  gemPrice: number;
  vipExclusive: boolean;
}

const FELT_THEMES: Template[] = [
  { variant: "sapphire", name: "Сапфирено сукно", a: "#173a63", b: "#0b1f38", gemPrice: 150, vipExclusive: false },
  { variant: "bordeaux", name: "Бордо сукно", a: "#5a1f2a", b: "#2a0c12", gemPrice: 150, vipExclusive: false },
  { variant: "midnight", name: "Среднощно сукно", a: "#1b1d2e", b: "#0a0b14", gemPrice: 150, vipExclusive: false },
  { variant: "emerald", name: "Изумрудено сукно", a: "#0f5132", b: "#06281a", gemPrice: 150, vipExclusive: false },
  { variant: "graphite", name: "Графитено сукно", a: "#2b2f36", b: "#14171c", gemPrice: 150, vipExclusive: false },
  { variant: "amethyst", name: "Аметистово сукно", a: "#3d2a63", b: "#1a1030", gemPrice: 150, vipExclusive: false },
  { variant: "teal-abyss", name: "Тюркоазена бездна", a: "#0e4a4a", b: "#062424", gemPrice: 150, vipExclusive: false },
  { variant: "royal", name: "Кралско лилаво", a: "#3a1f5a", b: "#1a0c2a", gemPrice: 300, vipExclusive: true },
  { variant: "crimson-gold", name: "Алено със злато", a: "#6e1023", b: "#2a0a10", gemPrice: 350, vipExclusive: true },
  { variant: "cosmos", name: "Космическо сукно", a: "#141a38", b: "#070a18", gemPrice: 400, vipExclusive: true },
];

const CARDBACK_THEMES: Template[] = [
  { variant: "ruby", name: "Рубинен гръб", a: "#7a1f2a", b: "#3a0c12", gemPrice: 200, vipExclusive: false },
  { variant: "sapphire", name: "Сапфирен гръб", a: "#1f3a7a", b: "#0c1a3a", gemPrice: 200, vipExclusive: false },
  { variant: "malachite", name: "Малахитен гръб", a: "#1f5a40", b: "#0c2417", gemPrice: 200, vipExclusive: false },
  { variant: "obsidian", name: "Обсидианов гръб", a: "#23262d", b: "#0c0e12", gemPrice: 200, vipExclusive: false },
  { variant: "ivory", name: "Слонова кост", a: "#e9e0c8", b: "#b8a878", gemPrice: 250, vipExclusive: false },
  { variant: "brocade", name: "Брокатен гръб", a: "#d9b25f", b: "#8a6a35", gemPrice: 350, vipExclusive: true },
  { variant: "peacock", name: "Паунов гръб", a: "#0e6b6b", b: "#3a1f5a", gemPrice: 400, vipExclusive: true },
  { variant: "nebula", name: "Мъглявинен гръб", a: "#57cbe6", b: "#9a86e0", gemPrice: 250, vipExclusive: false },
  { variant: "carbon", name: "Карбонов гръб", a: "#2b2f3a", b: "#0c0e14", gemPrice: 200, vipExclusive: false },
  { variant: "aurum", name: "Ауреумен гръб", a: "#f4e3b6", b: "#a8791f", gemPrice: 450, vipExclusive: true },
];

const BOARD_THEMES: Template[] = [
  { variant: "marble", name: "Мраморна дъска", a: "#f0ece0", b: "#6a7a86", gemPrice: 200, vipExclusive: false },
  { variant: "walnut", name: "Орехова дъска", a: "#e8d0a8", b: "#6b4a2a", gemPrice: 200, vipExclusive: false },
  { variant: "ocean", name: "Океанска дъска", a: "#dce9f0", b: "#2f6f8f", gemPrice: 200, vipExclusive: false },
  { variant: "onyx", name: "Ониксова дъска", a: "#c8ccd0", b: "#2a2e34", gemPrice: 300, vipExclusive: true },
  { variant: "rose-gold", name: "Розово злато", a: "#f3dcd0", b: "#9c5a4a", gemPrice: 350, vipExclusive: true },
  { variant: "cobalt", name: "Кобалтова дъска", a: "#dbe6f0", b: "#1f3f6e", gemPrice: 200, vipExclusive: false },
  { variant: "verdant", name: "Смарагдова дъска", a: "#e6efe0", b: "#20502f", gemPrice: 200, vipExclusive: false },
];

const CUE_THEMES: Template[] = [
  { variant: "british-green", name: "Британско зелено", a: "#1a6e3a", b: "#0c3a1f", gemPrice: 200, vipExclusive: false },
  { variant: "tournament-blue", name: "Турнирно синьо", a: "#1b4f8a", b: "#0c2748", gemPrice: 200, vipExclusive: false },
  { variant: "burgundy", name: "Бордо сукно", a: "#6e1d2e", b: "#350c16", gemPrice: 200, vipExclusive: false },
  { variant: "charcoal", name: "Антрацит", a: "#33383f", b: "#181b20", gemPrice: 200, vipExclusive: false },
  { variant: "royal-purple", name: "Кралско лилаво", a: "#4a2670", b: "#23123a", gemPrice: 350, vipExclusive: true },
  { variant: "midnight-slate", name: "Среднощно синьо", a: "#16324f", b: "#0a1826", gemPrice: 200, vipExclusive: false },
  { variant: "carbon-cloth", name: "Карбоново сукно", a: "#2a2f38", b: "#0f1218", gemPrice: 250, vipExclusive: false },
];

const ESTATE_THEMES: Template[] = [
  { variant: "classic-green", name: "Класическо зелено", a: "#1a5a36", b: "#0c2c1c", gemPrice: 200, vipExclusive: false },
  { variant: "royal-blue", name: "Кралско синьо", a: "#1f4f8a", b: "#0c2348", gemPrice: 200, vipExclusive: false },
  { variant: "burgundy", name: "Бордо", a: "#6e1d2e", b: "#350c16", gemPrice: 200, vipExclusive: false },
  { variant: "slate", name: "Шистено сиво", a: "#36404a", b: "#181d22", gemPrice: 200, vipExclusive: false },
  { variant: "imperial-gold", name: "Имперско злато", a: "#7a5a1f", b: "#2e2008", gemPrice: 350, vipExclusive: true },
  { variant: "cosmos-estate", name: "Космическо поле", a: "#1e2750", b: "#0b0f24", gemPrice: 300, vipExclusive: true },
  { variant: "teal-estate", name: "Тюркоазено поле", a: "#0e4a4a", b: "#062424", gemPrice: 200, vipExclusive: false },
];

/** Рамки на аватара — виждат ги всички на масата, в хедъра и в класацията.
 *  `a` е светлият, `b` тъмният край на пръстена. */
const FRAME_THEMES: Template[] = [
  { variant: "brass", name: "Месингова рамка", a: "#f4e3b6", b: "#8a6a35", gemPrice: 100, vipExclusive: false },
  { variant: "silver", name: "Сребърна рамка", a: "#f2f4f7", b: "#7d8794", gemPrice: 150, vipExclusive: false },
  { variant: "obsidian", name: "Обсидианова рамка", a: "#7b8494", b: "#0b0d12", gemPrice: 150, vipExclusive: false },
  { variant: "ruby", name: "Рубинена рамка", a: "#ff7a87", b: "#7a0f1f", gemPrice: 200, vipExclusive: false },
  { variant: "emerald", name: "Изумрудена рамка", a: "#7ff0b4", b: "#0f5132", gemPrice: 200, vipExclusive: false },
  { variant: "sapphire", name: "Сапфирена рамка", a: "#8dbcff", b: "#173a63", gemPrice: 200, vipExclusive: false },
  { variant: "amethyst", name: "Аметистова рамка", a: "#cdb0ff", b: "#3d2a63", gemPrice: 200, vipExclusive: false },
  { variant: "aurora", name: "Аврора", a: "#57cbe6", b: "#c85cff", gemPrice: 350, vipExclusive: false },
  { variant: "phoenix", name: "Феникс", a: "#ffd34d", b: "#e0462a", gemPrice: 400, vipExclusive: true },
  { variant: "cosmos", name: "Космос", a: "#a99cf0", b: "#0b0f24", gemPrice: 450, vipExclusive: true },
  { variant: "royal", name: "Кралска рамка", a: "#f4e3b6", b: "#5a2a8a", gemPrice: 500, vipExclusive: true },
];

/** „Победна заря“ — цветовете на конфетите и сиянието при победа. */
const WINFX_THEMES: Template[] = [
  { variant: "gold", name: "Златна заря", a: "#f2cf7a", b: "#b8862f", gemPrice: 100, vipExclusive: false },
  { variant: "ruby", name: "Рубинен дъжд", a: "#ff7a87", b: "#c0241f", gemPrice: 150, vipExclusive: false },
  { variant: "emerald", name: "Изумрудени искри", a: "#7ff0b4", b: "#1f8a3a", gemPrice: 150, vipExclusive: false },
  { variant: "sapphire", name: "Сапфирен прах", a: "#8dbcff", b: "#1f4fb0", gemPrice: 150, vipExclusive: false },
  { variant: "aurora", name: "Северно сияние", a: "#57cbe6", b: "#c85cff", gemPrice: 250, vipExclusive: false },
  { variant: "royal", name: "Кралски фойерверк", a: "#f4e3b6", b: "#9a3aff", gemPrice: 350, vipExclusive: true },
];

function buildProfile(type: CosmeticType, themes: Template[]): Cosmetic[] {
  return themes.map((tpl) => ({
    id: `${PROFILE_SCOPE}.${type}.${tpl.variant}`,
    game: PROFILE_SCOPE,
    type,
    name: tpl.name,
    gemPrice: tpl.gemPrice,
    vipExclusive: tpl.vipExclusive,
    colors: { a: tpl.a, b: tpl.b },
  }));
}

function build(games: GameKey[], type: CosmeticType, themes: Template[]): Cosmetic[] {
  return games.flatMap((game) =>
    themes.map((tpl) => ({
      id: `${game}.${type}.${tpl.variant}`,
      game,
      type,
      name: tpl.name,
      gemPrice: tpl.gemPrice,
      vipExclusive: tpl.vipExclusive,
      colors: { a: tpl.a, b: tpl.b },
    })),
  );
}

export const COSMETICS: Cosmetic[] = [
  ...build([...CARD_GAMES, ...FELT_ONLY_GAMES], "FELT", FELT_THEMES),
  ...build(CARD_GAMES, "CARDBACK", CARDBACK_THEMES),
  ...build(BOARD_GAMES, "BOARD", BOARD_THEMES),
  ...build(CUE_GAMES, "CUE", CUE_THEMES),
  ...build(ESTATE_GAMES, "ESTATE", ESTATE_THEMES),
  ...buildProfile("FRAME", FRAME_THEMES),
  ...buildProfile("WINFX", WINFX_THEMES),
];

const BY_ID = new Map(COSMETICS.map((c) => [c.id, c]));

export const cosmeticById = (id: string): Cosmetic | undefined => BY_ID.get(id);

/**
 * Custom player palette (a VIP creative perk — colours only, never uploads, so
 * no moderation surface). Encoded self-describingly in the id so no catalog row
 * or DB column is needed: `GAME.TYPE.custom-aabbcc-ddeeff` (two 6-hex colours).
 */
const CUSTOM_RE = /^([A-Z]+)\.(FELT|CARDBACK|BOARD|CUE|ESTATE)\.custom-([0-9a-f]{6})-([0-9a-f]{6})$/;

export const isCustomCosmeticId = (id: string): boolean => CUSTOM_RE.test(id);

const stripHash = (h: string): string => h.replace(/^#/, "").toLowerCase();

/** Build a custom cosmetic id from a game/type and two hex colours (#optional). */
export function makeCustomCosmeticId(game: GameKey, type: CosmeticType, a: string, b: string): string {
  return `${game}.${type}.custom-${stripHash(a)}-${stripHash(b)}`;
}

/**
 * Resolve any cosmetic id — catalog OR custom palette — to a Cosmetic with
 * colours. Views should use this instead of `cosmeticById` so custom palettes
 * render everywhere the catalog ones do.
 */
export function parseCosmetic(id: string): Cosmetic | undefined {
  const cat = BY_ID.get(id);
  if (cat) return cat;
  const m = CUSTOM_RE.exec(id);
  if (!m) return undefined;
  const game = m[1]!;
  const type = m[2]! as CosmeticType;
  const a = m[3]!;
  const b = m[4]!;
  if (!isGameKey(game)) return undefined;
  return {
    id,
    game,
    type,
    name: "Собствена палитра",
    gemPrice: 0,
    vipExclusive: true, // custom palettes are a VIP creative perk
    colors: { a: `#${a}`, b: `#${b}` },
  };
}

export const cosmeticsForGame = (game: CosmeticScope): Cosmetic[] =>
  COSMETICS.filter((c) => c.game === game);

/** True if the game (or the profile) has any cosmetics to customise. */
export const gameHasCosmetics = (game: CosmeticScope): boolean => COSMETICS.some((c) => c.game === game);

/** Every scope with cosmetics, profile first — the shop's „Облици“ chips. */
export const COSMETIC_SCOPES: CosmeticScope[] = [
  PROFILE_SCOPE,
  ...new Set(COSMETICS.filter((c) => c.game !== PROFILE_SCOPE).map((c) => c.game)),
];

/** The player's equipped item in a slot, from an equipped-id list. */
export function equippedIn(equipped: readonly string[], scope: CosmeticScope, type: CosmeticType): Cosmetic | undefined {
  const prefix = `${scope}.${type}.`;
  const id = equipped.find((e) => e.startsWith(prefix));
  return id ? parseCosmetic(id) : undefined;
}

export const buyCosmeticSchema = z.object({ id: z.string().min(3).max(64) });
export const equipCosmeticSchema = z.object({ id: z.string().min(3).max(64) });
export type BuyCosmeticInput = z.infer<typeof buyCosmeticSchema>;
export type EquipCosmeticInput = z.infer<typeof equipCosmeticSchema>;
