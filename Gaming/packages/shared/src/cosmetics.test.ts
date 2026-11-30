import { describe, expect, it } from "vitest";
import {
  COSMETIC_SCOPES,
  COSMETICS,
  equippedIn,
  isCosmeticScope,
  PROFILE_SCOPE,
  cosmeticById,
  cosmeticsForGame,
  gameHasCosmetics,
  isCustomCosmeticId,
  makeCustomCosmeticId,
  parseCosmetic,
  VIP_PERKS,
  VIP_RANK,
} from "./index.js";

describe("cosmetics catalog", () => {
  it("has unique, well-formed, game-scoped ids", () => {
    const ids = new Set(COSMETICS.map((c) => c.id));
    expect(ids.size).toBe(COSMETICS.length);
    for (const c of COSMETICS) {
      expect(c.id).toBe(`${c.game}.${c.type}.${c.id.split(".")[2]}`);
      expect(c.gemPrice).toBeGreaterThan(0);
    }
  });

  it("resolves by id and lists per game", () => {
    const first = COSMETICS[0]!;
    expect(cosmeticById(first.id)).toEqual(first);
    expect(cosmeticById("nope.NONE.x")).toBeUndefined();

    const belote = cosmeticsForGame("BELOTE");
    expect(belote.length).toBeGreaterThan(0);
    expect(belote.every((c) => c.game === "BELOTE")).toBe(true);
    expect(gameHasCosmetics("BELOTE")).toBe(true);
    expect(gameHasCosmetics("CHESS")).toBe(true);
  });

  it("offers some VIP-exclusive items", () => {
    expect(COSMETICS.some((c) => c.vipExclusive)).toBe(true);
  });
});

describe("custom palettes", () => {
  it("round-trips a custom id into colours (VIP perk)", () => {
    const id = makeCustomCosmeticId("BELOTE", "FELT", "#173A63", "#0b0f24");
    expect(id).toBe("BELOTE.FELT.custom-173a63-0b0f24");
    expect(isCustomCosmeticId(id)).toBe(true);
    const c = parseCosmetic(id)!;
    expect(c.game).toBe("BELOTE");
    expect(c.type).toBe("FELT");
    expect(c.colors).toEqual({ a: "#173a63", b: "#0b0f24" });
    expect(c.vipExclusive).toBe(true);
  });

  it("parseCosmetic resolves catalog ids too, and rejects junk", () => {
    expect(parseCosmetic(COSMETICS[0]!.id)).toEqual(COSMETICS[0]);
    expect(parseCosmetic("BELOTE.FELT.custom-zzzzzz-000000")).toBeUndefined();
    expect(parseCosmetic("NOPE.FELT.custom-111111-222222")).toBeUndefined();
    expect(isCustomCosmeticId("BELOTE.FELT.sapphire")).toBe(false);
  });
});

describe("VIP tiers", () => {
  it("entry tier (BRONZE) removes ads but has no gem stipend or exclusives", () => {
    expect(VIP_PERKS.BRONZE.adsRemoved).toBe(true);
    expect(VIP_PERKS.BRONZE.monthlyGems).toBe(0);
    expect(VIP_PERKS.BRONZE.exclusiveCosmetics).toBe(false);
  });

  it("higher tiers monotonically improve key perks", () => {
    const order = ["NONE", "BRONZE", "SILVER", "GOLD", "PLATINUM"] as const;
    for (let i = 1; i < order.length; i++) {
      const lo = VIP_PERKS[order[i - 1]!];
      const hi = VIP_PERKS[order[i]!];
      expect(VIP_RANK[order[i]!]).toBeGreaterThan(VIP_RANK[order[i - 1]!]);
      expect(hi.dailyChipMultiplier).toBeGreaterThanOrEqual(lo.dailyChipMultiplier);
      expect(hi.monthlyGems).toBeGreaterThanOrEqual(lo.monthlyGems);
    }
  });

  it("exclusive cosmetics begin at SILVER", () => {
    expect(VIP_PERKS.SILVER.exclusiveCosmetics).toBe(true);
  });
});

describe("козметика за камъни — профил и всички маси", () => {
  it("профилът има рамки и победна заря, всяка с цена в камъни и разумни цени", () => {
    const profile = cosmeticsForGame(PROFILE_SCOPE);
    const frames = profile.filter((c) => c.type === "FRAME");
    const winfx = profile.filter((c) => c.type === "WINFX");
    expect(frames.length).toBeGreaterThanOrEqual(8);
    expect(winfx.length).toBeGreaterThanOrEqual(5);
    for (const c of profile) {
      expect(c.id).toMatch(/^PROFILE\.(FRAME|WINFX)\.[a-z-]+$/);
      expect(c.gemPrice).toBeGreaterThanOrEqual(100);
      expect(c.gemPrice).toBeLessThanOrEqual(500);
      expect(c.colors.a).toMatch(/^#[0-9a-f]{6}$/);
      expect(c.colors.b).toMatch(/^#[0-9a-f]{6}$/);
    }
    // Има и безплатни за всички (не само VIP), и VIP-ексклузивни.
    expect(frames.some((c) => !c.vipExclusive)).toBe(true);
    expect(frames.some((c) => c.vipExclusive)).toBe(true);
  });

  it("сукна и за игрите на общата маса без карти (домино, бинго, морски бой, думи, зарове)", () => {
    for (const g of ["DOMINO", "BINGO", "BATTLESHIP", "WORDS", "DICE"] as const) {
      expect(cosmeticsForGame(g).some((c) => c.type === "FELT"), g).toBe(true);
      expect(cosmeticsForGame(g).some((c) => c.type === "CARDBACK"), g).toBe(false);
    }
  });

  it("обхватите за магазина: профилът е първи, без дубли", () => {
    expect(COSMETIC_SCOPES[0]).toBe(PROFILE_SCOPE);
    expect(new Set(COSMETIC_SCOPES).size).toBe(COSMETIC_SCOPES.length);
    expect(COSMETIC_SCOPES).toContain("DOMINO");
    expect(isCosmeticScope("PROFILE")).toBe(true);
    expect(isCosmeticScope("BELOTE")).toBe(true);
    expect(isCosmeticScope("NOPE")).toBe(false);
  });

  it("equippedIn намира сложения артикул в слота", () => {
    const eq = ["BELOTE.FELT.sapphire", "PROFILE.FRAME.ruby"];
    expect(equippedIn(eq, PROFILE_SCOPE, "FRAME")?.name).toBe("Рубинена рамка");
    expect(equippedIn(eq, PROFILE_SCOPE, "WINFX")).toBeUndefined();
    expect(equippedIn(eq, "BELOTE", "FELT")?.id).toBe("BELOTE.FELT.sapphire");
  });
});
