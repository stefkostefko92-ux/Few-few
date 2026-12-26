// 3.19.0 — статични гейтове към docs/AUDIT_319_SPEC.md: дефектът не бива да се върне с нов маршрут.
import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { PUBLIC_USER, USER_NAME, TICKET_COLUMNS, publicTicket } from "../lib/publicRows.js";
import { TRANSCRIPT_INCLUDE } from "../lib/transcriptInclude.js";

const SRC = fileURLToPath(new URL("..", import.meta.url));
const walk = (d) => readdirSync(d).flatMap((n) => {
  const p = join(d, n);
  if (n === "__tests__") return [];
  return statSync(p).isDirectory() ? walk(p) : p.endsWith(".js") ? [p] : [];
});
const strip = (s) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");
const FILES = walk(SRC).map((p) => ({ rel: relative(SRC, p), code: strip(readFileSync(p, "utf8")) }));

describe("Д1.5 — цял ред от users не излиза през include", () => {
  it("няма user/creator/assignee/closedBy/reviewer/owner: true", () => {
    const bad = FILES.flatMap((f) => [...f.code.matchAll(/\b(user|creator|assignee|closedBy|reviewer|owner)\s*:\s*true\b/g)].map((m) => `${f.rel}: ${m[0]}`));
    expect(bad, "избирай полетата от lib/publicRows.js").toEqual([]);
  });
  it("общите определения не носят лични и тайни полета", () => {
    expect(Object.keys(PUBLIC_USER.select).sort()).toEqual(["avatar", "id", "username"]);
    expect(Object.keys(USER_NAME.select).sort()).toEqual(["id", "username"]);
    expect(TICKET_COLUMNS).toMatchObject({ id: true, channelId: true, status: true, archiveUrl: true });
    for (const k of ["archiveHtml", "archiveToken", "archiveTokenExpiresAt"]) expect(TICKET_COLUMNS).not.toHaveProperty(k);
    expect(publicTicket({ id: "t", archiveHtml: "x", archiveToken: "y", number: 1 })).toEqual({ id: "t", number: 1 });
  });
  it("тикет от Prisma не се праща без publicTicket или TICKET_COLUMNS", () => {
    const bad = FILES.filter((f) => f.rel.startsWith("routes/")).flatMap((f) =>
      f.code.split("\n").filter((l) => /res\.json\(\s*(?:await\s+\w+\()?openTicket\(/.test(l) && !/TICKET_COLUMNS/.test(l)).map((l) => `${f.rel}: ${l.trim()}`));
    expect(bad).toEqual([]);
  });
});

describe("Д6.2 — всеки генератор на транскрипт зарежда едно и също", () => {
  const makers = FILES.filter((f) => f.rel !== "utils/archive.js" && /\bgenerateHtmlTranscript\(/.test(f.code));
  it("(санити) гейтът вижда генераторите", () => expect(makers.length).toBeGreaterThanOrEqual(5));
  it.each(makers.map((f) => [f.rel, f]))("%s", (_rel, f) => {
    const calls = (f.code.match(/\bgenerateHtmlTranscript\(/g) || []).length;
    const loads = (f.code.match(/include:\s*TRANSCRIPT_INCLUDE\b|\.\.\.TRANSCRIPT_INCLUDE,/g) || []).length;
    expect(loads, "генератор без TRANSCRIPT_INCLUDE").toBe(calls);
    expect((f.code.match(/\bopenTicket\(/g) || []).length, "текстът при покой не е отворен").toBeGreaterThanOrEqual(calls);
  });
  it("определението носи кандидатурата, снимката на въпросите и бранда", () => {
    expect(TRANSCRIPT_INCLUDE.application.select).toMatchObject({ answers: true, questionSnapshot: true });
    expect(TRANSCRIPT_INCLUDE.server.select).toEqual({ name: true, customBotName: true });
  });
  it("показването на отговори винаги получава снимката", () => {
    const bad = FILES.flatMap((f) => [...f.code.matchAll(/\b(?:answerRows|buildTranscript)\(([^)]*)\)/g)]
      .filter((m) => f.rel !== "lib/appTranscript.js" && !/questionSnapshot/.test(m[1])).map((m) => `${f.rel}: ${m[0]}`));
    expect(bad).toEqual([]);
  });
});
