// frontend/src/__tests__/apiErrorRef.test.js
// Тестер (15.12.2026): запис на панел → „✕ Internal Server Error“ и нищо друго.
// Бекендът връща { error, errorId } и пише [err <errorId>] в лога, но таблото
// показваше само текста — без кода нямаше как случаят да се намери в логовете.
import { describe, it, expect } from "vitest";
import { withErrorRef } from "../api/index.js";

describe("withErrorRef — кодът на грешката стига до човека", () => {
  it("5xx с errorId → кодът се добавя към съобщението", () => {
    expect(withErrorRef({ error: "Internal Server Error", errorId: "ab12cd34" }, 500).error)
      .toBe("Internal Server Error (ref ab12cd34)");
  });
  it("4xx остава непроменена — това са предвидени, четими съобщения", () => {
    expect(withErrorRef({ error: "Panel not found", errorId: "x1" }, 404).error).toBe("Panel not found");
  });
  it("без errorId или повторно минаване — не се пипа", () => {
    expect(withErrorRef({ error: "Boom" }, 500).error).toBe("Boom");
    const once = withErrorRef({ error: "E", errorId: "k9" }, 502);
    expect(withErrorRef(once, 502).error).toBe("E (ref k9)");
  });
  it("не-обект (HTML от прокси) не чупи нищо", () => {
    expect(withErrorRef("<html>502</html>", 502)).toBe("<html>502</html>");
    expect(withErrorRef(undefined, 500)).toBeUndefined();
  });
});
