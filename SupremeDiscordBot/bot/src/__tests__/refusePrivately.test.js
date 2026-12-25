// bot/src/__tests__/refusePrivately.test.js
// Отказ след публичен defer: причината е само за човека, който е пуснал командата. Първият followUp след defer,
// който още чака, го РЕДАКТИРА и губи Ephemeral — затова публичният отговор първо се маха или се затваря.
import { describe, it, expect, vi } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { MessageFlags } from "discord.js";
import { refusePrivately } from "../utils/refusePrivately.js";

const SRC = join(dirname(fileURLToPath(import.meta.url)), "..");
const fails = () => vi.fn(async () => { throw new Error("500"); });
const reply = (over = {}) => ({ deleteReply: vi.fn(async () => {}), editReply: vi.fn(async () => {}), followUp: vi.fn(async () => {}), ...over });

describe("refusePrivately", () => {
  it("маха публичния отговор и праща причината лично, с всичко от съобщението", async () => {
    const i = reply();
    await refusePrivately(i, { content: "защо", allowedMentions: { parse: [] } });
    expect(i.editReply).not.toHaveBeenCalled();
    expect(i.followUp).toHaveBeenCalledWith({ content: "защо", allowedMentions: { parse: [] }, flags: MessageFlags.Ephemeral });
  });
  it("триенето пада → публичният отговор се затваря преди личния", async () => {
    const i = reply({ deleteReply: fails() });
    await refusePrivately(i, { content: "защо" });
    expect(i.editReply.mock.invocationCallOrder[0]).toBeLessThan(i.followUp.mock.invocationCallOrder[0]);
    expect(JSON.stringify(i.editReply.mock.calls)).not.toContain("защо");
  });
  it("и двете падат → причината не излиза никъде", async () => {
    const i = reply({ deleteReply: fails(), editReply: fails() });
    await refusePrivately(i, { content: "защо" });
    expect(i.followUp).not.toHaveBeenCalled();
  });
  it("никой друг в бота не трие отговора си сам", () => {
    const files = readdirSync(SRC, { recursive: true }).filter((f) => f.endsWith(".js") && !f.includes("__tests__"));
    expect(files.length).toBeGreaterThan(50);
    expect(files.filter((f) => readFileSync(join(SRC, f), "utf8").includes("deleteReply("))).toEqual([join("utils", "refusePrivately.js")]);
  });
});
