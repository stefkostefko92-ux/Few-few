import { describe, expect, it } from "vitest";
import { frameRing } from "../../ui/AvatarFrame";
import { cosmeticName } from "./cosmeticName";
import { confettiPalette } from "../game/scene/WinConfetti";

describe("козметиката в клиента", () => {
  it("рамката на аватара: пръстен от цветовете на каталога; VIP — със сияние; друго — нищо", () => {
    const ruby = frameRing("PROFILE.FRAME.ruby")!;
    expect(ruby.background).toContain("#ff7a87");
    expect(ruby.background).toContain("#7a0f1f");
    expect(String(ruby.boxShadow)).not.toContain("10px");
    expect(String(frameRing("PROFILE.FRAME.royal")!.boxShadow)).toContain("10px");
    expect(frameRing(undefined)).toBeUndefined();
    expect(frameRing("BELOTE.FELT.sapphire")).toBeUndefined(); // не е рамка
    expect(frameRing("PROFILE.FRAME.nope")).toBeUndefined();
  });

  it("името на артикула идва от превода, а без превод — от каталога", () => {
    const t = (k: string, o?: Record<string, unknown>) => (k === "cosmetics.names.FRAME.ruby" ? "Ruby frame" : String(o?.defaultValue ?? k));
    expect(cosmeticName(t, { id: "PROFILE.FRAME.ruby", type: "FRAME", name: "Рубинена рамка" })).toBe("Ruby frame");
    expect(cosmeticName(t, { id: "PROFILE.FRAME.x", type: "FRAME", name: "Х" })).toBe("Х");
    expect(cosmeticName(t, { id: "BELOTE.FELT.custom-111111-222222", type: "FELT", name: "Собствена палитра" })).toBe("cosmetics.custom");
  });

  it("победната заря сменя палитрата на конфетите; без нея — месингът", () => {
    expect(confettiPalette({ a: "#111111", b: "#222222" })).toEqual(["#111111", "#222222", "#111111", "#fff3d8", "#222222"]);
    expect(confettiPalette(undefined)).toContain("#d9b25f");
  });
});
