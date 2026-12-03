// Инсталирането на приложението (PWA) — кое устройство е, инсталирано ли е вече и стъпките за него.
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import {
  PIATTAFORME,
  ISTRUZIONI,
  piattaforma,
  installata,
  ordineIstruzioni,
} from "../pwa";

const UA = {
  iphone:
    "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1",
  ipadNuovo:
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Safari/605.1.15",
  mac: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36",
  android:
    "Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Mobile Safari/537.36",
  windows:
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36 Edg/126.0",
};

describe("quale dispositivo", () => {
  test("iPhone e iPad (anche l'iPad che si presenta come Mac, con il touch)", () => {
    assert.equal(piattaforma(UA.iphone, 5), "ios");
    assert.equal(piattaforma(UA.ipadNuovo, 5), "ios");
  });
  test("Android; computer (Mac senza touch, Windows)", () => {
    assert.equal(piattaforma(UA.android, 5), "android");
    assert.equal(piattaforma(UA.mac, 0), "desktop");
    assert.equal(piattaforma(UA.windows, 0), "desktop");
  });
});

describe("già installata", () => {
  test("in finestra propria (standalone) o dalla schermata Home di iOS", () => {
    assert.equal(installata({ standalone: true }), true);
    assert.equal(installata({ standalone: false, iosStandalone: true }), true);
    assert.equal(installata({ standalone: false }), false);
  });
});

describe("le istruzioni", () => {
  test("per ogni dispositivo: titolo e passi in italiano, senza passi vuoti", () => {
    assert.deepEqual([...PIATTAFORME], ["ios", "android", "desktop"]);
    for (const p of PIATTAFORME) {
      const i = ISTRUZIONI[p];
      assert.ok(i.titolo.length > 3, p);
      assert.ok(i.passi.length >= 3, p);
      for (const s of i.passi) assert.ok(s.trim().length > 10, `${p}: ${s}`);
    }
    // iOS: solo Safari installa — va detto, altrimenti si cerca il pulsante in Chrome.
    assert.match(ISTRUZIONI.ios.passi.join(" "), /Safari/);
    assert.match(
      ISTRUZIONI.ios.passi.join(" "),
      /Aggiungi alla schermata Home/,
    );
  });

  test("prima il dispositivo in uso, poi gli altri", () => {
    assert.deepEqual(ordineIstruzioni("android"), [
      "android",
      "ios",
      "desktop",
    ]);
    assert.deepEqual(ordineIstruzioni("desktop"), [
      "desktop",
      "ios",
      "android",
    ]);
  });
});
