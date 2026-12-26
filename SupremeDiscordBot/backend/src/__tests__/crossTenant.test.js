// backend/src/__tests__/crossTenant.test.js
// „Може ли действие по ЕДИН сървър да счупи ДРУГ?“ — въпросът на собственика.
//
// Структурни гейтове върху точките, където един tier преход докосва повече от
// един наемател. Всеки е добавен след реална находка (одит 07.08.2026).
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const SRC = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (p) => readFileSync(join(SRC, p), "utf-8");
/** Реалният код без коментари — иначе гейтът чете обяснение вместо код. */
const code = (p) =>
  read(p).split("\n").filter((l) => !l.trim().startsWith("//")).join("\n");

describe("ЕДИН източник на истина за правото на бранд бот", () => {
  // Метлата на бота сваля клиенти по списъка от `/servers/with-custom-tokens`.
  // Ако този списък има СВОЯ дефиниция за white-label, тя дрейфва спрямо
  // `getServerTier` — и разминаване по ЕДИН сървър сваля бранд бота на ДРУГИ
  // наематели (или ги вдига и сваля в безкраен цикъл).
  const botRoutes = code("routes/bot.js");
  const handler = botRoutes.slice(botRoutes.indexOf('"/servers/with-custom-tokens"'));
  const body = handler.slice(0, handler.indexOf("res.json(servers)"));

  it("списъкът минава през getServerTier, не през собствен where", () => {
    expect(body).toContain("getServerTier");
    expect(body).toMatch(/hasWhiteLabel/);
  });

  it("НЕ изброява планове на ръка (паралелна дефиниция)", () => {
    // Точният дефект: `plan: { in: [ …white-label плановете… ] }`.
    expect(body).not.toMatch(/plan:\s*\{\s*in\b/);
    expect(body).not.toMatch(/gracePlan/);
  });

  it("безплатният White-label грант също идва само през getServerTier (3.18.0)", () => {
    // Свой `where` по grantPlan/grantUntil би бил втора дефиниция на същото право.
    expect(body).not.toMatch(/grantPlan|grantUntil/);
  });

  it("кандидатите се избират само по наличен токен", () => {
    expect(body).toMatch(/customBotToken:\s*\{\s*not:\s*null\s*\}/);
  });
});

describe("реконсилиацията на бранд ботовете е fail-closed", () => {
  const cm = code("../../bot/src/services/clientManager.js");
  const fn = cm.slice(cm.indexOf("export async function reconcileCustomClients"));

  it("при недостъпен backend НЕ сваля живи клиенти", () => {
    // Празен списък от ГРЕШКА не бива да значи „никой няма право“ — иначе
    // мрежов трепет сваля бранд ботовете на ВСИЧКИ наематели наведнъж.
    const guard = fn.slice(0, fn.indexOf("let shutDown"));
    expect(guard).toMatch(/catch/);
    expect(guard).toMatch(/return\s*\{[^}]*skipped:\s*true/);
  });
});
