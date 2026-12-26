// bot/src/__tests__/whitelabelCommands.test.js
// Одит за готовност (14.12.2026): white-label клиентът регистрираше slash командите само при
// ClientReady. Ако ботът още не е поканен в сървъра, Discord връща 50001 (Missing Access) и
// след поканата нямаше повторна регистрация до следващия рестарт → клиентът без команди.
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const src = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "..", "services", "clientManager.js"), "utf8");

describe("white-label: командите се регистрират и при покана в сървъра", () => {
  it("регистрацията е в отделна функция, викана при ClientReady", () => {
    expect(src).toMatch(/async function registerWhiteLabelCommands\(/);
    expect(src).toMatch(/Events\.ClientReady[\s\S]{0,400}registerWhiteLabelCommands\(/);
  });
  it("при GuildCreate за СОБСТВЕНИЯ сървър регистрацията се повтаря", () => {
    expect(src).toMatch(/Events\.GuildCreate[\s\S]{0,200}guild\.id === serverId[\s\S]{0,200}registerWhiteLabelCommands\(/);
  });
});
