import { describe, expect, it } from "vitest";
import { BOARD, MAGNAT_TRADE_OFFERS_PER_TURN, type MagnatEvent, type MagnatState, type MagnatAction } from "@aso/shared";
import { magnatEngine, magnatBot } from "./magnat.js";
import { IllegalActionError } from "../../kernel/contract.js";
import { SeededRng } from "../../kernel/rng.js";
import { playRandom } from "../../bots/playout.js";

const init = (seats = 4) => magnatEngine.init({ seats }, new SeededRng(`m-${seats}`));

describe("МАГНАТ — setup", () => {
  it("builds a 40-tile board with 28 ownable tiles", () => {
    expect(BOARD).toHaveLength(40);
    const ownable = BOARD.filter((t) => ["prop", "station", "utility"].includes(t.type));
    expect(ownable).toHaveLength(28);
  });

  it("starts every player on Старт with 1500 and nothing owned", () => {
    const s = init(4);
    expect(s.cash).toEqual([1500, 1500, 1500, 1500]);
    expect(s.pos.every((p) => p === 0)).toBe(true);
    expect(s.owner.every((o) => o === -1)).toBe(true);
    expect(s.phase).toBe("ROLL");
  });

  it("clamps seats to 2..6", () => {
    expect(magnatEngine.init({ seats: 1 }, new SeededRng("a")).seats).toBe(2);
    expect(magnatEngine.init({ seats: 9 }, new SeededRng("b")).seats).toBe(6);
  });
});

describe("МАГНАТ — buying & rent", () => {
  it("BUY transfers cash and sets ownership", () => {
    const s: MagnatState = { ...init(2), phase: "BUY", pendingBuy: 1, turn: 0 };
    const { state } = magnatEngine.reduce(s, { type: "BUY" }, new SeededRng("x"));
    expect(state.owner[1]).toBe(0);
    expect(state.cash[0]).toBe(1500 - BOARD[1]!.price);
    expect(state.phase).toBe("MANAGE");
  });

  it("DECLINE with auctions off leaves the tile unowned and moves to MANAGE", () => {
    const base = magnatEngine.init({ seats: 2, config: { auctions: false } }, new SeededRng("na"));
    const s: MagnatState = { ...base, phase: "BUY", pendingBuy: 1, turn: 0 };
    const { state } = magnatEngine.reduce(s, { type: "DECLINE" }, new SeededRng("x"));
    expect(state.owner[1]).toBe(-1);
    expect(state.phase).toBe("MANAGE");
  });

  it("DECLINE with auctions on opens an auction for the tile", () => {
    const s: MagnatState = { ...init(2), phase: "BUY", pendingBuy: 1, turn: 0 };
    const { state, events } = magnatEngine.reduce(s, { type: "DECLINE" }, new SeededRng("x"));
    expect(state.phase).toBe("AUCTION");
    expect(state.auction?.tile).toBe(1);
    expect(events.some((e) => e.type === "AUCTION_START")).toBe(true);
  });

  it("only offers BUY when the player can afford it", () => {
    const poor: MagnatState = { ...init(2), phase: "BUY", pendingBuy: 39, turn: 0, cash: [100, 1500] };
    const acts = magnatEngine.legalActions(poor, 0).map((a) => a.type);
    expect(acts).toContain("DECLINE");
    expect(acts).not.toContain("BUY");
  });
});

describe("МАГНАТ — building (even-build rule)", () => {
  function ownGroup0(): MagnatState {
    const s = init(2);
    const owner = s.owner.slice();
    owner[1] = 0;
    owner[3] = 0; // both brown properties (group 0)
    return { ...s, owner, phase: "MANAGE", turn: 0, cash: [1500, 1500] };
  }

  it("can build on a full monopoly, then enforces even build", () => {
    const s = ownGroup0();
    let acts = magnatEngine.legalActions(s, 0);
    expect(acts.some((a) => a.type === "BUILD" && a.tile === 1)).toBe(true);

    const after = magnatEngine.reduce(s, { type: "BUILD", tile: 1 }, new SeededRng("b")).state;
    expect(after.houses[1]).toBe(1);
    acts = magnatEngine.legalActions(after, 0);
    // tile 1 already has a house; even-build forbids a 2nd until tile 3 catches up.
    expect(acts.some((a) => a.type === "BUILD" && a.tile === 1)).toBe(false);
    expect(acts.some((a) => a.type === "BUILD" && a.tile === 3)).toBe(true);
  });

  it("cannot build without the full colour group", () => {
    const s = init(2);
    const owner = s.owner.slice();
    owner[1] = 0; // only one of the two brown tiles
    const partial: MagnatState = { ...s, owner, phase: "MANAGE", turn: 0 };
    expect(magnatEngine.legalActions(partial, 0).some((a) => a.type === "BUILD")).toBe(false);
  });
});

describe("МАГНАТ — building supply limit (32 houses / 12 hotels)", () => {
  /** Seat 0 owns the full brown group (tiles 1 & 3) in MANAGE with cash to spare. */
  function ownBrown(houses: number[]): MagnatState {
    const base = init(2);
    const owner = base.owner.slice();
    owner[1] = 0;
    owner[3] = 0;
    return { ...base, owner, houses, phase: "MANAGE", turn: 0, cash: [1500, 1500] };
  }

  it("cannot build a 33rd house once the bank's 32 are placed", () => {
    const houses = new Array<number>(40).fill(0);
    for (const i of [6, 8, 9, 11, 13, 14, 16, 18]) houses[i] = 4; // 8 × 4 = 32 houses
    const s = ownBrown(houses);
    expect(magnatEngine.legalActions(s, 0).some((a) => a.type === "BUILD")).toBe(false);
    expect(() => magnatEngine.reduce(s, { type: "BUILD", tile: 1 }, new SeededRng("x"))).toThrow(
      IllegalActionError,
    );
  });

  it("still allows a hotel (4→5) when houses are exhausted but hotels remain", () => {
    const houses = new Array<number>(40).fill(0);
    houses[1] = 4;
    houses[3] = 4; // 8 houses in the owned group
    for (const i of [6, 8, 9, 11, 13, 14]) houses[i] = 4; // +24 → 32 houses total
    const s = ownBrown(houses);
    // A hotel returns its four houses to the bank, so the upgrade is legal.
    expect(magnatEngine.legalActions(s, 0)).toContainEqual({ type: "BUILD", tile: 1 });
    const after = magnatEngine.reduce(s, { type: "BUILD", tile: 1 }, new SeededRng("h")).state;
    expect(after.houses[1]).toBe(5); // a hotel
  });

  it("cannot build a 13th hotel once twelve are placed", () => {
    const houses = new Array<number>(40).fill(0);
    houses[1] = 4;
    houses[3] = 4; // the owned group is ready to upgrade to hotels…
    for (const i of [6, 8, 9, 11, 13, 14, 16, 18, 19, 21, 23, 24]) houses[i] = 5; // …but 12 hotels exist
    const s = ownBrown(houses);
    expect(magnatEngine.legalActions(s, 0).some((a) => a.type === "BUILD")).toBe(false);
  });
});

describe("МАГНАТ — session config", () => {
  it("honours a custom starting cash", () => {
    const s = magnatEngine.init({ seats: 3, config: { startingCash: 4000 } }, new SeededRng("c"));
    expect(s.cash).toEqual([4000, 4000, 4000]);
    expect(s.config.startingCash).toBe(4000);
  });

  it("falls back to defaults when no config is given", () => {
    const s = init(2);
    expect(s.config.startingCash).toBe(1500);
    expect(s.config.auctions).toBe(true);
  });

  it("the Старт card pays the salary plus the configured goBonus", () => {
    // Land seat 0 on the chance tile (7) and force the "go to Старт" card
    // (CHANCE[7]) to be on top: cash must gain GO_SALARY + goBonus.
    for (let k = 0; k < 300; k++) {
      const base = magnatEngine.init({ seats: 2, config: { goBonus: 250 } }, new SeededRng("gob"));
      const s: MagnatState = { ...base, chance: [7], chancePtr: 0 };
      const { state, events } = magnatEngine.reduce(s, { type: "ROLL" }, new SeededRng(`go-${k}`));
      const move = events.find((e): e is Extract<MagnatEvent, { type: "MOVE" }> => e.type === "MOVE");
      if (move?.to !== 7) continue; // didn't land on Късмет — try another seed
      const card = events.find((e): e is Extract<MagnatEvent, { type: "CARD" }> => e.type === "CARD")!;
      expect(card.text).toContain("Старт"); // CARD event carries the card text
      expect(state.pos[0]).toBe(0);
      expect(state.cash[0]).toBe(1500 + 200 + 250);
      return;
    }
    throw new Error("no landing on Късмет (tile 7) in 300 seeds");
  });

  it("routes a tax fee into the free-parking pot", () => {
    // Find a roll that lands seat 0 on the income-tax tile (4), then assert the
    // 200 fee went into the pot rather than vanishing to the bank.
    for (let k = 0; k < 300; k++) {
      const base = magnatEngine.init({ seats: 2, config: { freeParkingPot: true } }, new SeededRng("pot"));
      const { state } = magnatEngine.reduce(base, { type: "ROLL" }, new SeededRng(`r-${k}`));
      if (state.pos[0] === 4) {
        expect(state.pot).toBe(BOARD[4]!.tax);
        return;
      }
    }
    throw new Error("no income-tax landing produced in 300 seeds");
  });
});

describe("МАГНАТ — auctions", () => {
  function auctionState(): MagnatState {
    const s: MagnatState = { ...init(3), phase: "BUY", pendingBuy: 5, turn: 0, cash: [1000, 1000, 1000] };
    return magnatEngine.reduce(s, { type: "DECLINE" }, new SeededRng("a")).state;
  }
  it("awards the tile to the last remaining bidder and charges them", () => {
    let s = auctionState();
    expect(s.phase).toBe("AUCTION");
    // current bidder bids, the others pass → bidder wins.
    const bidder = s.turn;
    s = magnatEngine.reduce(s, { type: "BID", amount: 120 }, new SeededRng("b")).state;
    // remaining seats pass until resolution
    let guard = 0;
    while (s.phase === "AUCTION" && guard++ < 10) {
      s = magnatEngine.reduce(s, { type: "PASS_BID" }, new SeededRng("p")).state;
    }
    expect(s.phase).toBe("MANAGE");
    expect(s.owner[5]).toBe(bidder);
    expect(s.cash[bidder]).toBe(1000 - 120);
  });

  it("leaves the tile unsold if everyone passes", () => {
    let s = auctionState();
    let guard = 0;
    while (s.phase === "AUCTION" && guard++ < 10) {
      s = magnatEngine.reduce(s, { type: "PASS_BID" }, new SeededRng("p")).state;
    }
    expect(s.owner[5]).toBe(-1);
    expect(s.phase).toBe("MANAGE");
  });

  it("BID emits AUCTION_BID with the tile and logs the raise", () => {
    const s = auctionState();
    const bidder = s.turn;
    const { state, events } = magnatEngine.reduce(s, { type: "BID", amount: 120 }, new SeededRng("b"));
    expect(events).toContainEqual({ type: "AUCTION_BID", seat: bidder, amount: 120, tile: 5 });
    expect(state.log.some((l) => l.includes(`наддава 120 за ${BOARD[5]!.name}`))).toBe(true);
  });

  it("rejects raises below high+10 — validate and reduce agree with legalActions", () => {
    const first = auctionState();
    const s = magnatEngine.reduce(first, { type: "BID", amount: 100 }, new SeededRng("b")).state;
    const next = s.turn;
    expect(magnatEngine.validate!(s, next, { type: "BID", amount: 101 })).toBe(false);
    expect(magnatEngine.validate!(s, next, { type: "BID", amount: 110 })).toBe(true);
    expect(() => magnatEngine.reduce(s, { type: "BID", amount: 101 }, new SeededRng("x"))).toThrow(
      IllegalActionError,
    );
  });
});

describe("МАГНАТ — trading", () => {
  it("transfers tiles + cash on an accepted offer", () => {
    const base = init(2);
    const owner = base.owner.slice();
    owner[1] = 0; // seat 0 owns Дупница
    owner[6] = 1; // seat 1 owns Монтана
    const s: MagnatState = { ...base, owner, phase: "MANAGE", turn: 0, cash: [1000, 1000] };
    const offered = magnatEngine.reduce(
      s,
      { type: "TRADE_OFFER", to: 1, give: { cash: 50, tiles: [1] }, want: { cash: 0, tiles: [6] } },
      new SeededRng("t"),
    ).state;
    expect(offered.phase).toBe("TRADE");
    expect(offered.turn).toBe(1); // recipient responds
    const done = magnatEngine.reduce(offered, { type: "TRADE_ACCEPT" }, new SeededRng("t")).state;
    expect(done.owner[1]).toBe(1);
    expect(done.owner[6]).toBe(0);
    expect(done.cash[0]).toBe(950);
    expect(done.cash[1]).toBe(1050);
    expect(done.phase).toBe("MANAGE");
    expect(done.turn).toBe(0); // back to the offerer
  });

  it("най-много MAGNAT_TRADE_OFFERS_PER_TURN предложения в един ход; новият ход ги нулира", () => {
    const base = init(2);
    const owner = base.owner.slice();
    owner[1] = 0;
    let s: MagnatState = { ...base, owner, phase: "MANAGE", turn: 0, cash: [1000, 1000] };
    const offer: MagnatAction = { type: "TRADE_OFFER", to: 1, give: { cash: 0, tiles: [1] }, want: { cash: 10, tiles: [] } };
    for (let i = 0; i < MAGNAT_TRADE_OFFERS_PER_TURN; i++) {
      expect(magnatEngine.validate!(s, 0, offer)).toBe(true);
      s = magnatEngine.reduce(s, offer, new SeededRng("t")).state;
      s = magnatEngine.reduce(s, { type: "TRADE_DECLINE" }, new SeededRng("t")).state;
      expect(s.phase).toBe("MANAGE");
    }
    expect(magnatEngine.validate!(s, 0, offer)).toBe(false);
    expect(magnatEngine.legalActions(s, 0).some((a) => a.type === "TRADE_OFFER")).toBe(false);
    expect(() => magnatEngine.reduce(s, offer, new SeededRng("t"))).toThrow(IllegalActionError);
    // След края на хода броячът започва отначало.
    s = magnatEngine.reduce(s, { type: "END" }, new SeededRng("t")).state;
    expect(s.tradeOffers).toBe(0);
  });

  it("strips extra fields from the stored trade bundles", () => {
    const base = init(2);
    const owner = base.owner.slice();
    owner[1] = 0;
    const s: MagnatState = { ...base, owner, phase: "MANAGE", turn: 0, cash: [1000, 1000] };
    const action = {
      type: "TRADE_OFFER",
      to: 1,
      give: { cash: 10, tiles: [1], evil: "payload" },
      want: { cash: 0, tiles: [] },
    } as unknown as MagnatAction;
    const { state } = magnatEngine.reduce(s, action, new SeededRng("t"));
    expect(state.trade?.give).toEqual({ cash: 10, tiles: [1] });
    expect(state.trade?.want).toEqual({ cash: 0, tiles: [] });
  });

  it("rejects an offer of a property with houses in its group", () => {
    const base = init(2);
    const owner = base.owner.slice();
    owner[1] = 0;
    owner[3] = 0; // full brown group
    const houses = base.houses.slice();
    houses[1] = 1; // a house exists in the group
    const s: MagnatState = { ...base, owner, houses, phase: "MANAGE", turn: 0 };
    expect(
      magnatEngine.validate!(s, 0, { type: "TRADE_OFFER", to: 1, give: { cash: 0, tiles: [3] }, want: { cash: 0, tiles: [] } }),
    ).toBe(false);
  });
});

describe("МАГНАТ — malformed input hardening (P0)", () => {
  /** MANAGE state where seat 0 owns tile 1 and seat 1 owns tile 6. */
  const tradeState = (): MagnatState => {
    const base = init(3);
    const owner = base.owner.slice();
    owner[1] = 0;
    owner[6] = 1;
    return { ...base, owner, phase: "MANAGE", turn: 0, cash: [1000, 1000, 1000] };
  };
  const rejects = (action: unknown, label: string) => {
    const s = tradeState();
    let verdict: boolean | undefined;
    expect(() => {
      verdict = magnatEngine.validate!(s, 0, action as MagnatAction);
    }, label).not.toThrow();
    expect(verdict, label).toBe(false);
    expect(() => magnatEngine.reduce(s, action as MagnatAction, new SeededRng("r")), label).toThrow(
      IllegalActionError,
    );
  };

  it("rejects non-action payloads without crashing", () => {
    for (const junk of [null, undefined, 42, "TRADE_OFFER", true, [], {}, { type: 5 }, { type: null }]) {
      rejects(junk, JSON.stringify(junk));
    }
  });

  it("rejects malformed TRADE_OFFER payloads without crashing", () => {
    const cases: unknown[] = [
      { type: "TRADE_OFFER" }, // no fields at all
      { type: "TRADE_OFFER", to: 1 }, // missing bundles
      { type: "TRADE_OFFER", to: 1, give: null, want: null },
      { type: "TRADE_OFFER", to: 1, give: "x", want: 5 },
      { type: "TRADE_OFFER", to: 1, give: {}, want: {} },
      { type: "TRADE_OFFER", to: 1, give: { cash: 10 }, want: { cash: 0, tiles: [] } }, // no tiles array
      { type: "TRADE_OFFER", to: 1, give: { cash: 10, tiles: {} }, want: { cash: 0, tiles: [] } },
      { type: "TRADE_OFFER", to: 1, give: { cash: 10, tiles: [999] }, want: { cash: 0, tiles: [] } }, // off-board
      { type: "TRADE_OFFER", to: 1, give: { cash: 10, tiles: [-1] }, want: { cash: 0, tiles: [] } },
      { type: "TRADE_OFFER", to: 1, give: { cash: 10, tiles: [1.5] }, want: { cash: 0, tiles: [] } },
      { type: "TRADE_OFFER", to: 1, give: { cash: 10, tiles: ["1"] }, want: { cash: 0, tiles: [] } },
      { type: "TRADE_OFFER", to: 1, give: { cash: 10, tiles: [1, 1] }, want: { cash: 0, tiles: [] } }, // dup
      { type: "TRADE_OFFER", to: 1, give: { cash: 10, tiles: [6] }, want: { cash: 0, tiles: [] } }, // theirs, not mine
      { type: "TRADE_OFFER", to: 1, give: { cash: 0, tiles: [] }, want: { cash: 0, tiles: [1] } }, // mine, not theirs
      { type: "TRADE_OFFER", to: 1, give: { cash: 0, tiles: [0] }, want: { cash: 0, tiles: [] } }, // unownable tile
      { type: "TRADE_OFFER", to: 1, give: { cash: -5, tiles: [] }, want: { cash: 0, tiles: [] } },
      { type: "TRADE_OFFER", to: 1, give: { cash: Number.NaN, tiles: [] }, want: { cash: 0, tiles: [] } },
      { type: "TRADE_OFFER", to: 1, give: { cash: Infinity, tiles: [] }, want: { cash: 0, tiles: [] } },
      { type: "TRADE_OFFER", to: 1, give: { cash: "50", tiles: [] }, want: { cash: 0, tiles: [] } },
      { type: "TRADE_OFFER", to: 1, give: { cash: 5000, tiles: [] }, want: { cash: 0, tiles: [] } }, // > cash
      { type: "TRADE_OFFER", to: 1, give: { cash: 0, tiles: [] }, want: { cash: 0, tiles: [] } }, // empty offer
      { type: "TRADE_OFFER", to: 0, give: { cash: 10, tiles: [] }, want: { cash: 0, tiles: [] } }, // self
      { type: "TRADE_OFFER", to: 99, give: { cash: 10, tiles: [] }, want: { cash: 0, tiles: [] } },
      { type: "TRADE_OFFER", to: -1, give: { cash: 10, tiles: [] }, want: { cash: 0, tiles: [] } },
      { type: "TRADE_OFFER", to: 1.5, give: { cash: 10, tiles: [] }, want: { cash: 0, tiles: [] } },
      { type: "TRADE_OFFER", to: "1", give: { cash: 10, tiles: [] }, want: { cash: 0, tiles: [] } },
      { type: "TRADE_OFFER", give: { cash: 10, tiles: [] }, want: { cash: 0, tiles: [] } }, // no `to`
      {
        type: "TRADE_OFFER",
        to: 1,
        give: { cash: 0, tiles: Array.from({ length: 500 }, (_, i) => i % 40) },
        want: { cash: 0, tiles: [] },
      }, // oversized tiles array
    ];
    for (const c of cases) rejects(c, JSON.stringify(c));
  });

  it("survives 500 fuzzed TRADE_OFFER payloads (validate ⇒ reduce agreement)", () => {
    const rng = new SeededRng("fuzz-trade");
    const junk: unknown[] = [
      undefined, null, 0, 1, 2, -1, 1.5, Number.NaN, Infinity, "", "1", "x", true, false,
      [], {}, [1], [999], [-3, 2.5], [1, "6"], { cash: 1 }, () => 0,
    ];
    const pick = (): unknown => junk[rng.int(junk.length)];
    const bundle = (): unknown => (rng.int(4) === 0 ? pick() : { cash: pick(), tiles: pick() });
    for (let k = 0; k < 500; k++) {
      const s = tradeState();
      const action = { type: "TRADE_OFFER", to: pick(), give: bundle(), want: bundle() } as unknown as MagnatAction;
      let ok = false;
      expect(() => {
        ok = magnatEngine.validate!(s, 0, action);
      }).not.toThrow();
      // The contract: reduce succeeds iff validate approved; any rejection is a
      // clean IllegalActionError — never a TypeError that could crash the node.
      try {
        magnatEngine.reduce(s, action, new SeededRng(`fz-${k}`));
        expect(ok).toBe(true);
      } catch (err) {
        expect(err).toBeInstanceOf(IllegalActionError);
        expect(ok).toBe(false);
      }
    }
  });
});

describe("МАГНАТ — jail", () => {
  it("paying bail frees the player and keeps them in the roll phase", () => {
    const s: MagnatState = { ...init(2), turn: 0, phase: "ROLL", inJail: [true, false] };
    const acts = magnatEngine.legalActions(s, 0).map((a) => a.type);
    expect(acts).toContain("JAIL_PAY");
    const { state } = magnatEngine.reduce(s, { type: "JAIL_PAY" }, new SeededRng("j"));
    expect(state.inJail[0]).toBe(false);
    expect(state.cash[0]).toBe(1500 - 50);
    expect(magnatEngine.legalActions(state, 0)).toEqual([{ type: "ROLL" }]);
  });

  it("a failed doubles attempt emits JAIL_STAY, logs it and passes the turn", () => {
    for (let k = 0; k < 100; k++) {
      const s: MagnatState = { ...init(2), turn: 0, phase: "ROLL", inJail: [true, false], jailTurns: [0, 0] };
      const { state, events } = magnatEngine.reduce(s, { type: "ROLL" }, new SeededRng(`js-${k}`));
      const roll = events.find((e): e is Extract<MagnatEvent, { type: "ROLL" }> => e.type === "ROLL")!;
      if (roll.dice[0] === roll.dice[1]) continue; // doubles — try another seed
      const stay = events.find((e) => e.type === "JAIL_STAY");
      expect(stay).toEqual({ type: "JAIL_STAY", seat: 0, dice: roll.dice, attempt: 1 });
      expect(state.inJail[0]).toBe(true);
      expect(state.jailTurns[0]).toBe(1);
      expect(state.turn).toBe(1); // turn passed
      expect(state.log.some((l) => l.includes("остава в затвора (1/3)"))).toBe(true);
      return;
    }
    throw new Error("no non-doubles roll in 100 seeds");
  });

  it("the third failed attempt pays the fine (JAIL_FEE) and the player moves", () => {
    for (let k = 0; k < 100; k++) {
      const s: MagnatState = { ...init(2), turn: 0, phase: "ROLL", inJail: [true, false], jailTurns: [2, 0] };
      const { state, events } = magnatEngine.reduce(s, { type: "ROLL" }, new SeededRng(`jf-${k}`));
      const roll = events.find((e): e is Extract<MagnatEvent, { type: "ROLL" }> => e.type === "ROLL")!;
      if (roll.dice[0] === roll.dice[1]) continue;
      expect(events).toContainEqual({ type: "JAIL_FEE", seat: 0, amount: 50 });
      expect(state.inJail[0]).toBe(false);
      expect(state.jailTurns[0]).toBe(0);
      expect(state.pos[0]).toBe(roll.dice[0] + roll.dice[1]); // walked out on the rolled sum
      expect(state.log.some((l) => l.includes("плаща 50 и излиза от затвора"))).toBe(true);
      return;
    }
    throw new Error("no non-doubles roll in 100 seeds");
  });
});

describe("МАГНАТ — termination & scoring", () => {
  it("reaches a terminal state with exactly one winner under random play", () => {
    for (let g = 0; g < 12; g++) {
      const { state, terminal } = playRandom(magnatEngine, {
        seed: `mag-${g}`,
        botSeed: `magb-${g}`,
        seats: 4,
        maxSteps: 200_000,
      });
      expect(terminal).toBe(true);
      const score = magnatEngine.score(state as MagnatState);
      expect(score).toHaveLength(4);
      expect(score.filter((s) => s.result === "win")).toHaveLength(1);
    }
  });

  it("is deterministic for identical seeds", () => {
    const a = playRandom(magnatEngine, { seed: "det", botSeed: "detb", seats: 4 });
    const b = playRandom(magnatEngine, { seed: "det", botSeed: "detb", seats: 4 });
    expect(a.state).toEqual(b.state);
    expect(a.steps).toBe(b.steps);
  });

  it("redacts the unseen card order", () => {
    const view = magnatEngine.redact(init(2), 0);
    expect(view.chance).toEqual([]);
    expect(view.chest).toEqual([]);
  });

  it("never emits more than one BANKRUPT per seat in a single reduce", () => {
    // Drive many full games and assert each reduce yields at most one bankruptcy
    // per seat (regression for the missing already-bankrupt guard in charge()).
    for (let g = 0; g < 30; g++) {
      const rng = new SeededRng(`bk-${g}`);
      let s = init(4);
      let steps = 0;
      while (!magnatEngine.isTerminal(s) && steps++ < 200_000) {
        const action = magnatBot(s, s.turn, rng);
        if (!action) break;
        const { state, events } = magnatEngine.reduce(s, action as MagnatAction, rng);
        const perSeat = new Map<number, number>();
        for (const e of events) {
          if (e.type === "BANKRUPT") perSeat.set(e.seat, (perSeat.get(e.seat) ?? 0) + 1);
        }
        for (const count of perSeat.values()) expect(count).toBeLessThanOrEqual(1);
        s = state;
      }
    }
  });
});

describe("МАГНАТ — heuristic bot", () => {
  it("drives a full game to one winner and actually acquires property", () => {
    const rng = new SeededRng("bot-drive");
    let s = init(4);
    let steps = 0;
    while (!magnatEngine.isTerminal(s) && steps++ < 200_000) {
      const action = magnatBot(s, s.turn, rng);
      if (!action) break;
      s = magnatEngine.reduce(s, action as MagnatAction, rng).state;
    }
    expect(magnatEngine.isTerminal(s)).toBe(true);
    expect(magnatEngine.score(s).filter((x) => x.result === "win")).toHaveLength(1);
    // bots buy aggressively, so most of the 28 ownable tiles end up owned.
    const owned = s.owner.filter((o) => o >= 0).length;
    expect(owned).toBeGreaterThan(14);
  });

  it("buys a property it can comfortably afford", () => {
    const s: MagnatState = { ...init(2), phase: "BUY", pendingBuy: 1, turn: 0, cash: [1500, 1500] };
    expect(magnatBot(s, 0, new SeededRng("b"))).toEqual({ type: "BUY" });
  });

  it("declines a purchase that would drain its cash", () => {
    const s: MagnatState = { ...init(2), phase: "BUY", pendingBuy: 39, turn: 0, cash: [410, 1500] };
    expect(magnatBot(s, 0, new SeededRng("b"))).toEqual({ type: "DECLINE" });
  });
});

/* ── поправки по правилата (одит) ───────────────────────────────────────── */
const ownables = BOARD.map((_, i) => i).filter((i) => ["prop", "station", "utility"].includes(BOARD[i]!.type));
const sumCash = (s: MagnatState) => s.cash.reduce((n, c) => n + c, 0);
const diceOf = (events: MagnatEvent[]) =>
  events.find((e): e is Extract<MagnatEvent, { type: "ROLL" }> => e.type === "ROLL")!.dice;

describe("МАГНАТ — фалит при третия опит в затвора", () => {
  it("фалиралият не се мести, не тегли карта и никой не печели пари извън таксата", () => {
    let checked = 0;
    for (let k = 0; k < 200 && checked < 20; k++) {
      const base = magnatEngine.init({ seats: 3, config: { freeParkingPot: true } }, new SeededRng("jb"));
      const s: MagnatState = {
        ...base,
        turn: 0,
        phase: "ROLL",
        inJail: [true, false, false],
        jailTurns: [2, 0, 0],
        pos: [10, 5, 20],
        cash: [10, 1000, 1000],
        pot: 300,
      };
      const { state, events } = magnatEngine.reduce(s, { type: "ROLL" }, new SeededRng(`jb-${k}`));
      const [d1, d2] = diceOf(events);
      if (d1 === d2) continue;
      checked++;
      expect(state.bankrupt[0]).toBe(true);
      expect(state.pos[0]).toBe(10); // без движение
      expect(state.cash).toEqual([0, 1000, 1000]); // таксата към банката — никой друг не печели/губи
      expect(state.pot).toBe(300); // потът не е прибран (и не расте от неплатена такса)
      expect(events.some((e) => e.type === "MOVE" || e.type === "CARD" || e.type === "POT")).toBe(false);
      expect(state.turn).toBe(1);
      expect(state.phase).toBe("ROLL");
    }
    expect(checked).toBeGreaterThan(0);
  });
});

describe("МАГНАТ — откупуване на ипотека (цели числа)", () => {
  it("цената е стойност + 10% закръглени нагоре за всеки имот", () => {
    for (const i of ownables) {
      const owner = new Array<number>(40).fill(-1);
      const mortgaged = new Array<boolean>(40).fill(false);
      owner[i] = 0;
      mortgaged[i] = true;
      const s: MagnatState = { ...init(2), owner, mortgaged, phase: "MANAGE", turn: 0, cash: [2000, 1500] };
      const { state } = magnatEngine.reduce(s, { type: "UNMORTGAGE", tile: i }, new SeededRng("u"));
      const mv = Math.floor(BOARD[i]!.price / 2);
      const paid = 2000 - state.cash[0]!;
      expect(Number.isInteger(paid)).toBe(true);
      expect(paid).toBe(mv + Math.ceil(mv / 10));
    }
    // 200 * 1.1 = 220.00000000000003 → старият код взимаше 221
    const owner = new Array<number>(40).fill(-1);
    const mortgaged = new Array<boolean>(40).fill(false);
    owner[39] = 0;
    mortgaged[39] = true;
    const s: MagnatState = { ...init(2), owner, mortgaged, phase: "MANAGE", turn: 0, cash: [2000, 1500] };
    expect(magnatEngine.reduce(s, { type: "UNMORTGAGE", tile: 39 }, new SeededRng("u")).state.cash[0]).toBe(2000 - 220);
  });
});

describe("МАГНАТ — управление на имотите по всяко време на своя ход", () => {
  it("затворник с 40 в брой може да ипотекира, после да плати гаранцията", () => {
    const owner = new Array<number>(40).fill(-1);
    owner[1] = 0;
    const s: MagnatState = { ...init(2), owner, turn: 0, phase: "ROLL", inJail: [true, false], cash: [40, 1500] };
    const acts = magnatEngine.legalActions(s, 0);
    expect(acts).toContainEqual({ type: "MORTGAGE", tile: 1 });
    expect(acts.some((a) => a.type === "JAIL_PAY")).toBe(false);
    expect(magnatEngine.validate!(s, 0, { type: "MORTGAGE", tile: 1 })).toBe(true);
    const { state } = magnatEngine.reduce(s, { type: "MORTGAGE", tile: 1 }, new SeededRng("m"));
    expect(state.phase).toBe("ROLL"); // фазата не се сменя
    expect(state.inJail[0]).toBe(true);
    expect(state.cash[0]).toBe(40 + 30);
    expect(magnatEngine.legalActions(state, 0)).toContainEqual({ type: "JAIL_PAY" });
  });

  it("в BUY с недостиг: ипотека → BUY става възможно", () => {
    const owner = new Array<number>(40).fill(-1);
    owner[5] = 0; // гара, ипотечна стойност 100
    const s: MagnatState = { ...init(2), owner, turn: 0, phase: "BUY", pendingBuy: 39, cash: [300, 1500] };
    const acts = magnatEngine.legalActions(s, 0);
    expect(acts.some((a) => a.type === "BUY")).toBe(false);
    expect(acts).toContainEqual({ type: "MORTGAGE", tile: 5 });
    const mid = magnatEngine.reduce(s, { type: "MORTGAGE", tile: 5 }, new SeededRng("m")).state;
    expect(mid.phase).toBe("BUY");
    expect(mid.pendingBuy).toBe(39);
    expect(magnatEngine.legalActions(mid, 0)).toContainEqual({ type: "BUY" });
    const done = magnatEngine.reduce(mid, { type: "BUY" }, new SeededRng("b")).state;
    expect(done.owner[39]).toBe(0);
    expect(done.cash[0]).toBe(0);
  });

  it("не предлага управление на чужд ход", () => {
    const owner = new Array<number>(40).fill(-1);
    owner[1] = 1;
    const s: MagnatState = { ...init(2), owner, turn: 0, phase: "ROLL" };
    expect(magnatEngine.legalActions(s, 1)).toEqual([]);
    expect(magnatEngine.validate!(s, 1, { type: "MORTGAGE", tile: 1 })).toBe(false);
  });
});

describe("МАГНАТ — карта „Излизане от затвора“ извън тестето", () => {
  const GOJF_CHANCE = 3; // CHANCE[3]

  it("изтеглената карта излиза от тестето и се връща на дъното при употреба", () => {
    for (let k = 0; k < 300; k++) {
      const base = init(2);
      const s: MagnatState = { ...base, chance: [GOJF_CHANCE, 0, 1, 4], chancePtr: 0 };
      const { state, events } = magnatEngine.reduce(s, { type: "ROLL" }, new SeededRng(`gj-${k}`));
      const move = events.find((e): e is Extract<MagnatEvent, { type: "MOVE" }> => e.type === "MOVE");
      if (move?.to !== 7) continue;
      expect(state.gojf[0]).toBe(1);
      expect(state.chance).not.toContain(GOJF_CHANCE);
      expect(state.chance[state.chancePtr % state.chance.length]).toBe(0); // следващата е същата
      // използване → картата отива на дъното (последна преди текущия връх)
      const jailed: MagnatState = { ...state, phase: "ROLL", inJail: [true, false], turn: 0, extraRoll: false };
      const used = magnatEngine.reduce(jailed, { type: "JAIL_CARD" }, new SeededRng("u")).state;
      expect(used.gojf[0]).toBe(0);
      expect(used.chance).toHaveLength(4);
      const order = Array.from({ length: 4 }, (_, j) => used.chance[(used.chancePtr + j) % 4]);
      expect(order).toEqual([0, 1, 4, GOJF_CHANCE]);
      return;
    }
    throw new Error("no landing on Късмет (tile 7) in 300 seeds");
  });

  it("при фалит на притежателя картата се връща в тестето", () => {
    for (let k = 0; k < 100; k++) {
      const base = init(2);
      const s: MagnatState = {
        ...base,
        turn: 0,
        phase: "ROLL",
        inJail: [true, false],
        jailTurns: [2, 0],
        cash: [10, 1000],
        gojf: [1, 0],
        chance: [0, 1, 2, 4, 5, 6, 7], // CHANCE[3] е у играч 0
      };
      const { state, events } = magnatEngine.reduce(s, { type: "ROLL" }, new SeededRng(`gb-${k}`));
      const [d1, d2] = diceOf(events);
      if (d1 === d2) continue;
      expect(state.bankrupt[0]).toBe(true);
      expect(state.gojf[0]).toBe(0);
      expect(state.chance).toContain(GOJF_CHANCE);
      expect(state.chance).toHaveLength(8);
      return;
    }
    throw new Error("no non-doubles roll");
  });
});

describe("МАГНАТ — развалянето на хотел спазва лимита на къщите", () => {
  function hotels(otherHouses: number): MagnatState {
    const base = init(2);
    const owner = base.owner.slice();
    owner[1] = 0;
    owner[3] = 0;
    const houses = new Array<number>(40).fill(0);
    houses[1] = 5;
    houses[3] = 5;
    let left = otherHouses;
    for (const i of [6, 8, 9, 11, 13, 14, 16, 18]) {
      houses[i] = Math.min(4, left);
      left -= houses[i]!;
    }
    return { ...base, owner, houses, phase: "MANAGE", turn: 0, cash: [0, 1500] };
  }
  const built = (s: MagnatState) => s.houses.reduce((n, h) => n + (h >= 1 && h <= 4 ? h : 0), 0);

  it("без свободни къщи хотелът се продава изцяло (5 × половин цена)", () => {
    const s = hotels(32);
    const { state } = magnatEngine.reduce(s, { type: "SELL", tile: 1 }, new SeededRng("s"));
    expect(state.houses[1]).toBe(0);
    expect(state.cash[0]).toBe(5 * 25);
    expect(built(state)).toBeLessThanOrEqual(32);
  });

  it("с 2 свободни къщи остават 2 къщи", () => {
    const s = hotels(30);
    const { state } = magnatEngine.reduce(s, { type: "SELL", tile: 1 }, new SeededRng("s"));
    expect(state.houses[1]).toBe(2);
    expect(state.cash[0]).toBe(3 * 25);
    expect(built(state)).toBe(32);
  });

  it("с достатъчно къщи хотелът става 4 къщи", () => {
    const { state } = magnatEngine.reduce(hotels(0), { type: "SELL", tile: 1 }, new SeededRng("s"));
    expect(state.houses[1]).toBe(4);
    expect(state.cash[0]).toBe(25);
  });

  it("ликвидацията при дълг (по таймаут — ботът) също не надхвърля лимита", () => {
    for (let k = 0; k < 100; k++) {
      const s: MagnatState = { ...hotels(32), phase: "ROLL", inJail: [true, false], jailTurns: [2, 0] };
      const out = magnatEngine.reduce(s, { type: "ROLL" }, new SeededRng(`al-${k}`));
      const [d1, d2] = diceOf(out.events);
      if (d1 === d2) continue;
      let state = out.state;
      expect(state.phase).toBe("DEBT"); // играчът избира — не автоматично
      for (let i = 0; i < 20 && state.phase === "DEBT"; i++) {
        const a = magnatBot(state, state.turn, new SeededRng("al"));
        state = magnatEngine.reduce(state, a!, new SeededRng("al")).state;
      }
      expect(built(state)).toBeLessThanOrEqual(32);
      expect(state.houses[1]).toBe(0); // хотелът продаден изцяло: 125 ≥ 50
      return;
    }
    throw new Error("no non-doubles roll");
  });
});

describe("МАГНАТ — 10% лихва при прехвърляне на ипотекиран имот", () => {
  it("по сделка: получателят плаща 10% от ипотечната стойност на банката", () => {
    const base = init(2);
    const owner = base.owner.slice();
    const mortgaged = base.mortgaged.slice();
    owner[39] = 0;
    mortgaged[39] = true; // ипотечна стойност 200 → лихва 20
    const s: MagnatState = { ...base, owner, mortgaged, phase: "MANAGE", turn: 0, cash: [1000, 1000] };
    const offered = magnatEngine.reduce(
      s,
      { type: "TRADE_OFFER", to: 1, give: { cash: 0, tiles: [39] }, want: { cash: 100, tiles: [] } },
      new SeededRng("t"),
    ).state;
    const done = magnatEngine.reduce(offered, { type: "TRADE_ACCEPT" }, new SeededRng("t")).state;
    expect(done.owner[39]).toBe(1);
    expect(done.mortgaged[39]).toBe(true); // остава ипотекиран — откупува се по-късно на пълна цена
    expect(done.cash).toEqual([1100, 1000 - 100 - 20]);
  });

  it("при фалит към кредитор: кредиторът плаща лихвата", () => {
    const owned = new Set([3, 5, 6, 8, 9, 11, 12]);
    for (let k = 0; k < 300; k++) {
      const base = init(2);
      const owner = base.owner.map((_, i) => (owned.has(i) ? 1 : -1));
      owner[1] = 0;
      const mortgaged = base.mortgaged.slice();
      mortgaged[1] = true; // ипотечна стойност 30 → лихва 3
      const s: MagnatState = { ...base, owner, mortgaged, turn: 0, phase: "ROLL", cash: [0, 1000] };
      const { state, events } = magnatEngine.reduce(s, { type: "ROLL" }, new SeededRng(`bi-${k}`));
      const move = events.find((e): e is Extract<MagnatEvent, { type: "MOVE" }> => e.type === "MOVE")!;
      if (!owned.has(move.to)) continue;
      expect(state.bankrupt[0]).toBe(true);
      expect(state.owner[1]).toBe(1);
      expect(state.mortgaged[1]).toBe(true);
      expect(state.cash[1]).toBe(1000 - 3);
      return;
    }
    throw new Error("no landing on an owned tile");
  });

  it("при фалит към банката: без лихва, имотът е свободен и неипотекиран", () => {
    // третият опит в затвора с 10 в брой → фалит към банката
    for (let k = 0; k < 100; k++) {
      const base = init(2);
      const owner = base.owner.slice();
      const mortgaged = base.mortgaged.slice();
      owner[1] = 0;
      mortgaged[1] = true;
      const s: MagnatState = {
        ...base, owner, mortgaged, turn: 0, phase: "ROLL", inJail: [true, false], jailTurns: [2, 0], cash: [10, 1000],
      };
      const { state, events } = magnatEngine.reduce(s, { type: "ROLL" }, new SeededRng(`bb-${k}`));
      const [d1, d2] = diceOf(events);
      if (d1 === d2) continue;
      expect(state.bankrupt[0]).toBe(true);
      expect(state.owner[1]).toBe(-1);
      expect(state.mortgaged[1]).toBe(false);
      expect(sumCash(state)).toBe(1000);
      return;
    }
    throw new Error("no non-doubles roll");
  });
});

describe("МАГНАТ — симулация с бота: инварианти", () => {
  it("200 пълни игри свършват; лимити, карти и пари са последователни", () => {
    for (let g = 0; g < 200; g++) {
      const seats = 2 + (g % 5);
      const rng = new SeededRng(`sim-${g}`);
      let s = magnatEngine.init({ seats, config: { freeParkingPot: g % 2 === 0 } }, new SeededRng(`simi-${g}`));
      let steps = 0;
      while (!magnatEngine.isTerminal(s) && steps++ < 100_000) {
        const action = magnatBot(s, s.turn, rng);
        expect(action).not.toBeNull();
        s = magnatEngine.reduce(s, action as MagnatAction, rng).state;
        const houses = s.houses.reduce((n, h) => n + (h >= 1 && h <= 4 ? h : 0), 0);
        const hotelsN = s.houses.filter((h) => h === 5).length;
        if (houses > 32 || hotelsN > 12) throw new Error(`limit g=${g}`);
        const gojfHeld = s.gojf.reduce((n, c) => n + c, 0);
        if (gojfHeld + (s.chance.includes(3) ? 1 : 0) + (s.chest.includes(5) ? 1 : 0) !== 2) {
          throw new Error(`gojf g=${g}`);
        }
        for (let p = 0; p < seats; p++) {
          if (!Number.isInteger(s.cash[p]) || s.cash[p]! < 0) throw new Error(`cash g=${g}`);
          if (s.bankrupt[p] && (s.cash[p] !== 0 || s.owner.includes(p) || s.gojf[p] !== 0)) {
            throw new Error(`bankrupt estate g=${g}`);
          }
        }
      }
      expect(magnatEngine.isTerminal(s)).toBe(true);
      expect(magnatEngine.score(s).filter((x) => x.result === "win")).toHaveLength(1);
    }
  });
});

describe("МАГНАТ — дълг: играчът избира какво да продаде/ипотекира", () => {
  const moveOf = (events: MagnatEvent[]) =>
    events.find((e): e is Extract<MagnatEvent, { type: "MOVE" }> => e.type === "MOVE");

  it("недостиг при наем → фаза DEBT; къщите първо; плащане връща хода", () => {
    for (let k = 0; k < 300; k++) {
      const base = init(2);
      const owner = base.owner.map((_, i) => (ownables.includes(i) ? 1 : -1));
      owner[37] = 0;
      owner[39] = 0;
      const houses = base.houses.slice();
      houses[37] = 1;
      houses[39] = 1;
      const s: MagnatState = { ...base, owner, houses, turn: 0, phase: "ROLL", pos: [10, 0], cash: [0, 1000] };
      const out = magnatEngine.reduce(s, { type: "ROLL" }, new SeededRng(`debt-${k}`));
      const to = moveOf(out.events)?.to ?? -1;
      if (owner[to] !== 1) continue;
      let st = out.state;
      const debt = out.events.find((e): e is Extract<MagnatEvent, { type: "DEBT" }> => e.type === "DEBT")!;
      expect(debt).toMatchObject({ seat: 0, to: 1 });
      expect(st.phase).toBe("DEBT");
      expect(st.turn).toBe(0);
      expect(st.bankrupt[0]).toBe(false);
      expect(st.cash[1]).toBe(1000); // кредиторът още не е получил
      const acts = magnatEngine.legalActions(st, 0);
      expect(acts).toContainEqual({ type: "SELL", tile: 37 });
      expect(acts).toContainEqual({ type: "SELL", tile: 39 });
      expect(acts.some((a) => a.type === "MORTGAGE")).toBe(false); // комплект със сгради
      expect(acts.some((a) => a.type === "PAY_DEBT")).toBe(false);
      expect(acts.some((a) => a.type === "END" || a.type === "ROLL")).toBe(false);
      expect(magnatEngine.legalActions(st, 1)).toEqual([]);
      expect(() => magnatEngine.reduce(st, { type: "PAY_DEBT" }, new SeededRng("x"))).toThrow(IllegalActionError);
      // Играчът сам продава къщите, после (ако трябва) ипотекира и плаща.
      for (let i = 0; i < 10 && st.phase === "DEBT"; i++) {
        const legal = magnatEngine.legalActions(st, 0);
        const pick =
          legal.find((a) => a.type === "PAY_DEBT") ??
          legal.find((a) => a.type === "SELL") ??
          legal.find((a) => a.type === "MORTGAGE")!;
        st = magnatEngine.reduce(st, pick, new SeededRng("x")).state;
      }
      expect(st.phase).toBe(out.state.debtResume!.phase);
      expect(st.turn).toBe(0);
      expect(st.debts).toEqual([]);
      expect(st.cash[1]).toBe(1000 + debt.amount);
      return;
    }
    throw new Error("no landing on an owned tile");
  });

  it("задължение на играч извън хода (Рожден ден) → ходът минава при него и се връща", () => {
    const chestTiles = new Set([2, 17, 33]);
    for (let k = 0; k < 400; k++) {
      const base = init(2);
      const owner = base.owner.slice();
      owner[1] = 1; // ипотечна стойност 30 ≥ 25
      const chest = [6, ...base.chest.filter((c) => c !== 6)];
      const s: MagnatState = { ...base, owner, chest, chestPtr: 0, turn: 0, phase: "ROLL", cash: [500, 0] };
      const out = magnatEngine.reduce(s, { type: "ROLL" }, new SeededRng(`bd-${k}`));
      if (!chestTiles.has(moveOf(out.events)?.to ?? -1)) continue;
      let st = out.state;
      expect(st.phase).toBe("DEBT");
      expect(st.turn).toBe(1);
      expect(st.debtResume?.turn).toBe(0);
      for (let i = 0; i < 5 && st.phase === "DEBT"; i++) {
        st = magnatEngine.reduce(st, magnatBot(st, st.turn, new SeededRng("b"))!, new SeededRng("b")).state;
      }
      expect(st.mortgaged[1]).toBe(true);
      expect(st.turn).toBe(0);
      expect(st.cash[0]).toBe(out.state.cash[0] + 25);
      return;
    }
    throw new Error("no chest landing");
  });

  it("фалит само ако и цялото имущество не стига", () => {
    for (let k = 0; k < 300; k++) {
      const base = init(2);
      const owner = base.owner.map((_, i) => (ownables.includes(i) ? 1 : -1));
      owner[1] = 0; // ипотечна стойност 30 — недостатъчна за наема на гара/комуналка
      owner[15] = 1;
      const s: MagnatState = { ...base, owner, turn: 0, phase: "ROLL", pos: [10, 0], cash: [0, 1000] };
      const out = magnatEngine.reduce(s, { type: "ROLL" }, new SeededRng(`bk-${k}`));
      const to = moveOf(out.events)?.to ?? -1;
      if (to !== 15) continue; // 4 гари → наем 200 > 30
      expect(out.state.bankrupt[0]).toBe(true);
      expect(out.state.phase).not.toBe("DEBT");
      return;
    }
    throw new Error("no station landing");
  });

  it("таксата при „джакпот на паркинга“ влиза в пота едва при плащането", () => {
    for (let k = 0; k < 100; k++) {
      const base = magnatEngine.init({ seats: 2, config: { freeParkingPot: true } }, new SeededRng("pp"));
      const owner = base.owner.slice();
      owner[39] = 0;
      const s: MagnatState = {
        ...base, owner, turn: 0, phase: "ROLL", inJail: [true, false], jailTurns: [2, 0], cash: [10, 1000], pot: 0,
      };
      const out = magnatEngine.reduce(s, { type: "ROLL" }, new SeededRng(`pp-${k}`));
      const [d1, d2] = diceOf(out.events);
      if (d1 === d2) continue;
      expect(out.state.debts?.[0]).toMatchObject({ debtor: 0, amount: 50, to: null, pot: true });
      expect(out.state.pot).toBe(0);
      let st = out.state;
      st = magnatEngine.reduce(st, { type: "MORTGAGE", tile: 39 }, new SeededRng("p")).state;
      st = magnatEngine.reduce(st, { type: "PAY_DEBT" }, new SeededRng("p")).state;
      expect(st.pot).toBeGreaterThanOrEqual(50);
      return;
    }
    throw new Error("no non-doubles roll");
  });
});

describe("МАГНАТ — validate приема само точната форма на действието", () => {
  it("легално действие с излишен ключ се отказва; точното (в друг ред на ключовете) минава", () => {
    const s = init(2);
    const legal = magnatEngine.legalActions(s, s.turn);
    expect(legal.length).toBeGreaterThan(0);
    for (const l of legal) {
      expect(magnatEngine.validate!(s, s.turn, l)).toBe(true);
      expect(magnatEngine.validate!(s, s.turn, { ...l, junk: "x" } as unknown as MagnatAction)).toBe(false);
      const reversed = Object.fromEntries(Object.entries(l).reverse()) as unknown as MagnatAction;
      expect(magnatEngine.validate!(s, s.turn, reversed)).toBe(true);
    }
  });
});
