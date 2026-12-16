// backend/src/__tests__/transcriptLock.test.js
// Изтриването по искане и възстановяването на транскрипти не се разминават (ревю на
// Разбивача, 16.12.2026, F3).
//
// Състезанието: възстановяването (lib/transcriptRestore.js) чете тикета, изтриването
// (lib/dsr.js) анонимизира редовете и регенерира транскриптите — но пропуска тикети с
// празен транскрипт — после възстановяването пише HTML от стария прочит. Името и текстът
// на изтрития човек остават, а одитът казва DSR_ERASED.
//
// Serializable не помага: Postgres следи конфликта само ако И ДВЕТЕ транзакции са
// serializable, а изтриването е ReadCommitted. Затова — обща advisory заключалка в
// транзакцията, взета ПРЕДИ четенето. И при двата реда резултатът е верен: изтриването
// чака възстановяването и после регенерира и новия транскрипт; или възстановяването чака
// изтриването и чете вече анонимизираните редове.
import { describe, it, expect, vi } from "vitest";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { lockTranscripts } from "../lib/transcriptLock.js";

const LIB = join(dirname(fileURLToPath(import.meta.url)), "..", "lib");
const code = (f) => readFileSync(join(LIB, f), "utf8").split("\n").filter((l) => !l.trim().startsWith("//")).join("\n");

describe("lockTranscripts", () => {
  it("взима транзакционна advisory заключалка (освобождава се сама при край на транзакцията)", async () => {
    const tx = { $queryRaw: vi.fn(async () => [{ ok: 1 }]) };
    await lockTranscripts(tx);
    const [strings] = tx.$queryRaw.mock.calls[0];
    expect(strings.join("?")).toMatch(/pg_advisory_xact_lock\(/);
  });
});

describe("и двата пътя я взимат първа в транзакцията си", () => {
  it("изтриването по искане (dsr.js)", () => {
    expect(code("dsr.js")).toMatch(/\$transaction\(async \(tx\) => \{\s*await lockTranscripts\(tx\);/);
  });
  it("възстановяването (transcriptRestore.js)", () => {
    expect(code("transcriptRestore.js")).toMatch(/\$transaction\(async \(tx\) => \{\s*await lockTranscripts\(tx\);/);
  });
  it("възстановяването не е Serializable/RepeatableRead — снимката би се взела преди чакането", () => {
    expect(code("transcriptRestore.js")).not.toMatch(/isolationLevel/);
  });
});
