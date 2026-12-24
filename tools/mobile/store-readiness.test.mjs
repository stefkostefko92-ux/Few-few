// store-readiness.test.mjs — договорът на детектора (учебните сесии по BG Open Wallet, 01.12.2026: Тайният агент и
// Мобилджията). Проверени източници: developer.apple.com (NFCReaderUsageDescription, NSBluetoothAlwaysUsageDescription,
// NSCameraUsageDescription) и developer.android.com/develop/connectivity/bluetooth/bt-permissions (BLUETOOTH и
// BLUETOOTH_ADMIN с maxSdkVersion 30 при minSdk < 31; BLUETOOTH_SCAN/CONNECT/ADVERTISE са runtime разрешения).
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const TOOL = join(dirname(fileURLToPath(import.meta.url)), "store-readiness.mjs");
function project(files) {
  const d = mkdtempSync(join(tmpdir(), "sr-"));
  for (const [p, body] of Object.entries(files)) { mkdirSync(join(d, dirname(p)), { recursive: true }); writeFileSync(join(d, p), body); }
  return d;
}
function ids(files) {
  const d = project(files);
  try {
    const r = spawnSync(process.execPath, [TOOL, d, "--json"], { encoding: "utf8" });
    const j = JSON.parse(r.stdout);
    return new Set([...j.fails, ...j.warnings].map((f) => f.id));
  } finally { rmSync(d, { recursive: true, force: true }); }
}
const plist = (keys = "") => `<?xml version="1.0"?><plist><dict>${keys}<key>CFBundleName</key><string>x</string></dict></plist>`;
const ios = (swift, keys = "", extra = {}) => ({ "ios/App/Info.plist": plist(keys), "ios/App/PrivacyInfo.xcprivacy": "<plist/>", "ios/App/App.swift": swift, ...extra });

test("NFC: само реален символ от CoreNFC иска NFCReaderUsageDescription — думата „nfc“ в README не е употреба", () => {
  assert.ok(!ids(ios("import SwiftUI\nstruct A {}", "", { "README.md": "Бъдеща NFC карта; nfc таг" })).has("missing-nfc-usage"));
  assert.ok(ids(ios("import CoreNFC\nlet s = NFCTagReaderSession(pollingOption: .iso14443, delegate: d)")).has("missing-nfc-usage"));
  assert.ok(!ids(ios("let s = NFCNDEFReaderSession(delegate: d, queue: nil, invalidateAfterFirstRead: true)",
    "<key>NFCReaderUsageDescription</key><string>Чете картата</string>")).has("missing-nfc-usage"));
});

test("iOS: CoreBluetooth и камера без описание в Info.plist → находка; с описание → чисто", () => {
  assert.ok(ids(ios("import CoreBluetooth\nlet m = CBCentralManager(delegate: d, queue: nil)")).has("missing-bluetooth-usage"));
  assert.ok(!ids(ios("let m = CBCentralManager(delegate: d, queue: nil)", "<key>NSBluetoothAlwaysUsageDescription</key><string>x</string>")).has("missing-bluetooth-usage"));
  assert.ok(ids(ios("import AVFoundation\nlet c = AVCaptureDevice.default(for: .video)")).has("missing-camera-usage"));
  assert.ok(!ids(ios("let c = AVCaptureDevice.default(for: .video)", "<key>NSCameraUsageDescription</key><string>QR</string>")).has("missing-camera-usage"));
});

const manifest = (perms) => `<manifest xmlns:android="http://schemas.android.com/apk/res/android">${perms}<application/></manifest>`;
const android = (perms, gradle, kt = "class A") => ({ "android/app/src/main/AndroidManifest.xml": manifest(perms), "android/app/build.gradle.kts": gradle,
  "android/app/src/main/java/A.kt": kt });

test("Android: BLUETOOTH_SCAN/CONNECT при minSdk < 31 иска наследените BLUETOOTH и BLUETOOTH_ADMIN с maxSdkVersion 30", () => {
  const scan = '<uses-permission android:name="android.permission.BLUETOOTH_SCAN"/>';
  const legacy = '<uses-permission android:name="android.permission.BLUETOOTH" android:maxSdkVersion="30"/><uses-permission android:name="android.permission.BLUETOOTH_ADMIN" android:maxSdkVersion="30"/>';
  const req = "registerForActivityResult(ActivityResultContracts.RequestMultiplePermissions())";
  assert.ok(ids(android(scan, "android { defaultConfig { minSdk = 26 } }", req)).has("android-bt-legacy"));
  assert.ok(!ids(android(scan + legacy, "android { defaultConfig { minSdk = 26 } }", req)).has("android-bt-legacy"));
  assert.ok(!ids(android(scan, "android { defaultConfig { minSdk = 31 } }", req)).has("android-bt-legacy"));
});

test("Android: опасно разрешение без заявка по време на работа → находка; със заявка → чисто", () => {
  const cam = '<uses-permission android:name="android.permission.CAMERA"/>';
  const g = "android { defaultConfig { minSdk = 28 } }";
  assert.ok(ids(android(cam, g)).has("android-runtime-permission"));
  assert.ok(!ids(android(cam, g, "launcher.launch(Manifest.permission.CAMERA) // ActivityResultContracts.RequestPermission()")).has("android-runtime-permission"));
  assert.ok(!ids(android('<uses-permission android:name="android.permission.INTERNET"/>', g)).has("android-runtime-permission"), "INTERNET не е опасно");
});

// Прегледът на #578 (Кодаджията и AI-джията, ниски): Capacitor държи minSdk в variables.gradle; BLUETOOTH без
// maxSdkVersion не е дефект (работи и на Android ≤ 11); devDependencies (sonarqube-scanner) не са употреба на камерата;
// копираният уеб бъндъл (`public`) не е наш нативен код — `requestPermissions(` от @capacitor/core там не е доказателство.
test("Capacitor: minSdk от variables.gradle; legacy BLUETOOTH без maxSdkVersion е наред; devDependencies и public не броят", () => {
  const man = (extra = "") => `<manifest>${extra}<uses-permission android:name="android.permission.BLUETOOTH_SCAN"/></manifest>`;
  assert.ok(ids({ "android/variables.gradle": "ext {\n  minSdkVersion = 23\n}", "android/app/build.gradle": "minSdkVersion rootProject.ext.minSdkVersion",
    "android/app/src/main/AndroidManifest.xml": man() }).has("android-bt-legacy"));
  assert.ok(!ids({ "android/app/build.gradle": "minSdk 26", "android/app/src/main/AndroidManifest.xml":
    man('<uses-permission android:name="android.permission.BLUETOOTH"/><uses-permission android:name="android.permission.BLUETOOTH_ADMIN"/>') }).has("android-bt-legacy"));
  assert.ok(!ids(ios("import SwiftUI", "", { "package.json": JSON.stringify({ devDependencies: { "sonarqube-scanner": "1" } }) })).has("missing-camera-usage"));
  assert.ok(ids({ "android/app/src/main/AndroidManifest.xml": '<manifest><uses-permission android:name="android.permission.CAMERA"/></manifest>',
    "android/app/src/main/assets/public/main.js": "Capacitor.Plugins.Camera.requestPermissions()" }).has("android-runtime-permission"));
});
