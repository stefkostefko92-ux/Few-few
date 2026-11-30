import { describe, expect, it } from "vitest";
import { detectHand, resolveDeclarations } from "./declarations.js";

describe("belote declarations — detection", () => {
  it("detects a tierce (3 consecutive same suit) = 20", () => {
    const d = detectHand(["7H", "8H", "9H", "AS"], "S", 0);
    const t = d.find((x) => x.kind === "tierce");
    expect(t?.value).toBe(20);
  });

  it("detects fifty (4 consecutive) = 50, not two tierces", () => {
    const d = detectHand(["7H", "8H", "9H", "TH"], "S", 0);
    expect(d.filter((x) => x.kind === "tierce")).toHaveLength(0);
    expect(d.find((x) => x.kind === "fifty")?.value).toBe(50);
  });

  it("detects hundred (5 consecutive) = 100", () => {
    const d = detectHand(["7H", "8H", "9H", "TH", "JH"], "S", 0);
    expect(d.find((x) => x.kind === "hundred")?.value).toBe(100);
  });

  it("detects carré: jacks=200, nines=150, others=100", () => {
    expect(detectHand(["JS", "JH", "JD", "JC"], "S", 0).find((x) => x.kind === "carre")?.value).toBe(200);
    expect(detectHand(["9S", "9H", "9D", "9C"], "S", 0).find((x) => x.kind === "carre")?.value).toBe(150);
    expect(detectHand(["AS", "AH", "AD", "AC"], "S", 0).find((x) => x.kind === "carre")?.value).toBe(100);
  });

  it("does not form a carré of 7s or 8s (no value)", () => {
    expect(detectHand(["7S", "7H", "7D", "7C"], "S", 0).find((x) => x.kind === "carre")).toBeUndefined();
  });

  it("detects belote: K+Q of trump = 20", () => {
    const d = detectHand(["KS", "QS", "AH"], "S", 0);
    expect(d.find((x) => x.kind === "belote")?.value).toBe(20);
    // K+Q of a non-trump suit is NOT belote
    expect(detectHand(["KH", "QH"], "S", 0).find((x) => x.kind === "belote")).toBeUndefined();
  });

  it("sequence does not wrap (A-7-8 is not a run)", () => {
    const d = detectHand(["AH", "7H", "8H"], "S", 0);
    expect(d.find((x) => x.kind === "tierce")).toBeUndefined();
  });
});

describe("belote declarations — team resolution", () => {
  it("only the team with the best sequence scores; belote is NOT scored here", () => {
    // Team A (seat 0) has a fifty; Team B (seat 1) has a tierce + belote in trump S.
    const hands = [
      ["7H", "8H", "9H", "TH", "AC", "2S".replace("2", "8"), "QD", "KD"], // seat 0: fifty in H
      ["7D", "8D", "9D", "KS", "QS", "AH", "TC", "JC"], // seat 1: tierce in D + belote (K,Q of S)
      ["AS", "AD", "AC", "TD", "7C", "9C", "8C", "JH"], // seat 2
      ["2S".replace("2", "7"), "JS", "9S", "TS", "QH", "KH", "QC", "KC"], // seat 3
    ];
    const r = resolveDeclarations(hands, "S");
    // Team A's fifty (50) beats Team B's tierce (20) -> A scores all its combos.
    expect(r.teamPoints[0]).toBeGreaterThanOrEqual(50);
    // Belote (seat 1, team B) е изключен тук — зачита се при игра (belote.ts).
    expect(r.teamPoints[1]).toBe(0);
    expect(r.scored.some((d) => d.kind === "belote")).toBe(false);
  });

  it("sequences and carrés are compared separately: a tierce is NOT eliminated by an opposing carré of jacks", () => {
    // belot.bg: „Еднакви карти (каре) не елиминират поредни (терца, кварта, квинта).“
    const hands = [
      ["7H", "8H", "9H", "AS", "AC"], // seat 0 (A): tierce
      ["JS", "JH", "JD", "JC", "7D"], // seat 1 (B): carré of jacks
      ["QS", "KD", "7C", "8S", "TC"], // seat 2 (A)
      ["AD", "KC", "QH", "8D", "9C"], // seat 3 (B)
    ];
    const r = resolveDeclarations(hands, "S");
    expect(r.teamPoints).toEqual([20, 200]);
    expect(r.scored.map((d) => d.kind).sort()).toEqual(["carre", "tierce"]);
  });

  it("a fifty is not eliminated by an opposing carré of aces (both score)", () => {
    const hands = [
      ["7D", "8D", "9D", "TD", "JH"], // seat 0 (A): fifty
      ["AS", "AH", "AD", "AC", "7C"], // seat 1 (B): carré of aces (100)
      ["QS", "KH", "7S", "8C", "9H"], // seat 2
      ["JS", "KC", "QC", "8H", "TC"], // seat 3
    ];
    const r = resolveDeclarations(hands, "D");
    expect(r.teamPoints).toEqual([50, 100]);
  });

  it("a carré does not save the team's weaker sequence: the best sequence still decides sequences", () => {
    const hands = [
      ["AS", "AH", "AD", "AC", "7C"], // seat 0 (A): carré of aces (100)
      ["7D", "8D", "9D", "TD", "JH"], // seat 1 (B): fifty
      ["JS", "QS", "KS", "8H", "9H"], // seat 2 (A): tierce J-Q-K (spades)
      ["8S", "9S", "TS", "QH", "KC"], // seat 3 (B): tierce 8-9-10 (spades)
    ];
    const r = resolveDeclarations(hands, "H");
    // sequences: B's fifty beats A's tierce → B keeps fifty + tierce (70), A loses its tierce.
    // carrés: only A has one → A keeps 100.
    expect(r.teamPoints).toEqual([100, 70]);
  });

  it("the team with the best carré scores ALL its carrés; the other team's carrés drop", () => {
    const hands = [
      ["AS", "AH", "AD", "AC", "7C"], // seat 0 (A): carré of aces (100)
      ["9S", "9H", "9D", "9C", "7D"], // seat 1 (B): carré of nines (150)
      ["KS", "KH", "KD", "KC", "7S"], // seat 2 (A): carré of kings (100)
      ["8S", "8H", "8D", "8C", "7H"], // seat 3 (B): eights — worthless
    ];
    const r = resolveDeclarations(hands, "S");
    expect(r.teamPoints).toEqual([0, 150]);
  });

  it("carré order: J > 9 > A > K > Q > 10 (7,8,10,Q,K,A,9,J); carré of kings beats carré of tens", () => {
    // bg.wikipedia „Белот“: редът за еднакви карти е 7, 8, 10, Q, K, A, 9, J.
    const four = (r: string) => [`${r}S`, `${r}H`, `${r}D`, `${r}C`];
    const winnerOf = (ra: string, rb: string) => {
      const r = resolveDeclarations([four(ra), four(rb), [], []], "S");
      return r.teamPoints[0] > r.teamPoints[1] ? "A" : r.teamPoints[1] > r.teamPoints[0] ? "B" : "none";
    };
    expect(winnerOf("T", "K")).toBe("B");
    expect(winnerOf("K", "T")).toBe("A");
    expect(winnerOf("Q", "K")).toBe("B");
    expect(winnerOf("K", "A")).toBe("B");
    expect(winnerOf("A", "9")).toBe("B");
    expect(winnerOf("9", "J")).toBe("B");
    expect(winnerOf("T", "Q")).toBe("B");
  });

  it("equal-strength opposing sequences cancel; carrés are unaffected", () => {
    const hands = [
      ["7H", "8H", "9H", "JC", "QC"], // seat 0 (A): tierce 7-8-9 hearts
      ["7D", "8D", "9D", "KC", "QC"], // seat 1 (B): tierce 7-8-9 diamonds
      ["TS", "TH", "TD", "TC", "7C"], // seat 2 (A): carré of tens
      ["8S", "9S", "JS", "QD", "KH"], // seat 3 (B)
    ];
    const r = resolveDeclarations(hands, "S");
    expect(r.teamPoints).toEqual([100, 0]);
  });

  it("returns zero when no declarations exist", () => {
    const hands = [
      ["7H", "9D", "JC", "AS"],
      ["8H", "TD", "QC", "KS"],
      ["7C", "9H", "JD", "AC"],
      ["8S", "TC", "QH", "KD"],
    ];
    const r = resolveDeclarations(hands, "S");
    expect(r.teamPoints).toEqual([0, 0]);
  });
});
