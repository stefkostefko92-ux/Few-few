// bot/src/__tests__/applyErrors.test.js
// 3.18.2, ревю на Дискорджията: `/apply` показваше на човека СУРОВИЯ `err.message` при неочаквана грешка.
// С бъга от 13.11 (INFO без импорт) това щеше да е „❌ INFO is not defined“ — вътрешности пред
// потребителя. Сега: текстът на НАШИЯ API (`response.data.error`) остава, всичко друго → общият
// „не можа да започне“, а грешката отива в лога.
import { describe, it, expect, vi, beforeEach } from "vitest";

const apiGet = vi.fn();
const runFormSession = vi.fn();
vi.mock("../utils/api.js", () => ({ default: { get: (...a) => apiGet(...a) } }));
vi.mock("../utils/formSession.js", () => ({ runFormSession: (...a) => runFormSession(...a) }));
vi.mock("../utils/accessGate.js", () => ({ checkAccessGate: () => ({ allowed: true }), formGateSettings: () => ({}) }));

const apply = (await import("../commands/apply.js")).default;
const { t } = await import("../i18n/index.js");

function mkI() {
  return {
    locale: "en-US",
    guildId: "200000000000000001",
    member: { roles: { cache: new Map() } },
    options: { getString: () => "f1" },
    deferReply: vi.fn(async () => {}),
    editReply: vi.fn(async () => {}),
  };
}

const lastReply = (i) => {
  const a = i.editReply.mock.calls.at(-1)[0];
  return typeof a === "string" ? a : a.content;
};

describe("/apply — грешките не показват вътрешности (3.18.2)", () => {
  beforeEach(() => { apiGet.mockReset(); runFormSession.mockReset(); });

  it("неочаквана грешка (ReferenceError) → общият текст, не `INFO is not defined`; грешката се логва", async () => {
    apiGet.mockResolvedValue({ data: { forms: [{ id: "f1", name: "Staff", isApplication: true, questions: [] }] } });
    runFormSession.mockRejectedValue(new ReferenceError("INFO is not defined"));
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    const i = mkI();
    await apply.execute(i);
    expect(lastReply(i)).toBe(t("form.startFailed", "en"));
    expect(JSON.stringify(i.editReply.mock.calls)).not.toMatch(/INFO is not defined/);
    expect(err.mock.calls.flat().join(" ")).toMatch(/INFO is not defined/);
    err.mockRestore();
  });

  it("грешка от нашия API (`response.data.error`) → текстът му остава", async () => {
    apiGet.mockRejectedValue(Object.assign(new Error("Request failed with status code 404"), { response: { data: { error: "Server not found" } } }));
    const i = mkI();
    await apply.execute(i);
    expect(lastReply(i)).toBe("❌ Server not found");
  });
});
