#!/usr/bin/env node
// tools/mobile/store-readiness.mjs — статичен детектор за готовност за магазина (Мобилджията v2.0).
//
// Употреба:
//   node tools/mobile/store-readiness.mjs <папка>   # напр. medqr/mobile или zabobovdol/android
//
// Евристичен — НЕ замества App Review / Play pre-launch report. Цел: да хване най-скъпите
// откази преди да си загубил ден в опашката на ревюто. Връща exit 1 при HIGH находка.

import { readFileSync, existsSync, readdirSync, statSync } from "node:fs";
import { join, extname } from "node:path";
import { emitJsonNow } from "../lib/emit.mjs";

const JSON_OUT = process.argv.includes("--json"); // CI-гейтваем изход: {pass, fails, warnings}
const root = process.argv.slice(2).find((a) => !a.startsWith("--"));
if (!root || !existsSync(root)) {
  console.error("Употреба: node tools/mobile/store-readiness.mjs <папка> [--json]");
  process.exit(2);
}

const findings = [];
const add = (sev, id, msg) => findings.push({ sev, id, msg });

function readJSON(p) { try { return JSON.parse(readFileSync(p, "utf8")); } catch { return null; } }
function walk(dir, acc = [], depth = 0) {
  // 10 нива (01.12.2026): при 4 детекторът не виждаше Kotlin/Java кода в android/app/src/main/java/<пакет>/.
  if (depth > 10) return acc;
  let entries = [];
  try { entries = readdirSync(dir); } catch { return acc; }
  for (const e of entries) {
    if (e === "node_modules" || e === ".git" || e === "Pods" || e === "build" || e === ".gradle" || e === "DerivedData") continue;
    const p = join(dir, e);
    let st; try { st = statSync(p); } catch { continue; }
    if (st.isDirectory()) walk(p, acc, depth + 1);
    else acc.push(p);
  }
  return acc;
}

const files = walk(root);

// ─── 1. Capacitor: отдалечен server.url без нативна стойност (Apple 4.2) ───────
const capCfg = files.find((f) => /capacitor\.config\.(json|ts|js)$/.test(f));
if (capCfg) {
  const raw = readFileSync(capCfg, "utf8");
  const remote = /["']?server["']?\s*[:=][\s\S]*?url["']?\s*[:=]\s*["']https?:\/\//.test(raw);
  const pkg = readJSON(join(root, "package.json")) || {};
  const deps = Object.keys({ ...(pkg.dependencies || {}), ...(pkg.devDependencies || {}) });
  const nativePlugins = deps.filter((d) => /capacitor/.test(d) && !/(core|android|ios|cli|assets)$/.test(d));
  if (remote && nativePlugins.length === 0) {
    add("HIGH", "cap-4.2-thin-wrapper",
      `Capacitor зарежда отдалечен server.url БЕЗ нативни плъгини → тънка обвивка, рискова по Apple Guideline 4.2. ` +
      `Добави нативна стойност (NFC/push/biometrics/offline/share). (${capCfg})`);
  } else if (remote) {
    add("INFO", "cap-remote",
      `Capacitor зарежда отдалечен server.url; нативни плъгини: ${nativePlugins.join(", ") || "няма"}. ` +
      `Увери се, че нативната стойност е достатъчна за 4.2.`);
  }
}

// ─── 2. Тайни в бъндъла/конфига ───────────────────────────────────────────────
const secretRe = /\b((sk|rk|pk)_(live|test|prod)_[A-Za-z0-9]{10,}|AIza[0-9A-Za-z_\-]{20,}|ghp_[A-Za-z0-9]{20,})\b/;
for (const f of files) {
  if (!/\.(json|js|ts|jsx|tsx|java|kt|swift|plist|xml|env|html)$/.test(f)) continue;
  if (/\.(png|jpg|jpeg|webp|svg)$/.test(f)) continue;
  let txt = ""; try { txt = readFileSync(f, "utf8"); } catch { continue; }
  const m = txt.match(secretRe);
  if (m) add("HIGH", "secret-in-bundle", `Възможна тайна в бъндъла: ${m[0].slice(0, 12)}… → не е тайна (декомпилира се). Махни/ротирай. (${f})`);
}

// ─── 3. iOS Privacy Manifest ──────────────────────────────────────────────────
const hasIOS = files.some((f) => /\/(ios|App)\//.test(f) || f.endsWith(".xcodeproj") || /Info\.plist$/.test(f)) ||
  (capCfg && /ios/.test(readFileSync(capCfg, "utf8")));
const hasPrivacyManifest = files.some((f) => /PrivacyInfo\.xcprivacy$/.test(f));
if (hasIOS && !hasPrivacyManifest) {
  add("MED", "ios-privacy-manifest",
    "iOS проект без `PrivacyInfo.xcprivacy` (Privacy Manifest + required-reason APIs) — App Store го изисква.");
}

// ─── 4. Info.plist usage descriptions за чувствителни API ─────────────────────
// По реален символ в кода или по зависимост-плъгин, не по дума в произволен файл (01.12.2026, Тайният агент):
// „nfc“ в README даваше находка. Ключовете — developer.apple.com/documentation/bundleresources/information-property-list.
const read = (f) => { try { return readFileSync(f, "utf8"); } catch { return ""; } };
// Копираният уеб бъндъл (`public`, `assets/public`) не е нашият нативен код — `requestPermissions(` от @capacitor/core
// там не доказва заявка (прегледът на #578). Зависимостта е употреба само в `dependencies`, не в devDependencies.
const code = files.filter((f) => /\.(swift|m|mm|kt|java|js|jsx|ts|tsx)$/.test(f) && !/[\\/]public[\\/]/.test(f)).map(read).join("\n");
const rootPkg = readJSON(join(root, "package.json")) || {};
const depNames = Object.keys(rootPkg.dependencies || {}).join(" ");
const IOS_USAGE = [
  ["missing-nfc-usage", /\b(?:NFCNDEFReaderSession|NFCTagReaderSession|NFCVASReaderSession|NFCReaderSession)\b/, /nfc/i, "NFCReaderUsageDescription", "NFC"],
  ["missing-faceid-usage", /\bLAContext\b|\bLAPolicy\w*|\bevaluatePolicy\b/, /biometric|face-?id/i, "NSFaceIDUsageDescription", "Face ID"],
  ["missing-bluetooth-usage", /\bCB(?:Central|Peripheral)Manager\b/, /bluetooth|\bble\b/i, "NSBluetoothAlwaysUsageDescription", "Bluetooth"],
  ["missing-camera-usage", /\bAVCapture(?:Device|Session)\b/, /camera|barcode|scanner/i, "NSCameraUsageDescription", "камерата"],
];
for (const p of files.filter((f) => /Info\.plist$/.test(f))) {
  const txt = read(p);
  for (const [id, sym, dep, key, what] of IOS_USAGE)
    if ((sym.test(code) || dep.test(depNames)) && !new RegExp(`<key>${key}</key>`).test(txt))
      add("MED", id, `Ползва ${what}, но липсва ${key} в Info.plist — отказ при ревю или срив при първото извикване. (${p})`);
}

// ─── 4б. Android: разрешения ──────────────────────────────────────────────────
// developer.android.com/develop/connectivity/bluetooth/bt-permissions: BLUETOOTH_SCAN/CONNECT/ADVERTISE са runtime
// разрешения; при minSdk < 31 се декларират и BLUETOOTH, BLUETOOTH_ADMIN с maxSdkVersion 30 (по-стари устройства).
const DANGEROUS = new Set(["CAMERA", "RECORD_AUDIO", "ACCESS_FINE_LOCATION", "ACCESS_COARSE_LOCATION", "BLUETOOTH_SCAN",
  "BLUETOOTH_CONNECT", "BLUETOOTH_ADVERTISE", "POST_NOTIFICATIONS", "READ_CONTACTS", "READ_MEDIA_IMAGES", "READ_MEDIA_VIDEO", "NEARBY_WIFI_DEVICES"]);
// Capacitor държи minSdk в android/variables.gradle (build.gradle го взима през rootProject.ext).
const sdkMins = files.filter((f) => /(?:build|variables)\.gradle(?:\.kts)?$/.test(f))
  .map((g) => Number((read(g).match(/minSdk(?:Version)?\s*=?\s*(\d+)/) || [])[1])).filter(Number.isFinite);
const minSdk = sdkMins.length ? Math.min(...sdkMins) : null;
const runtimeAsk = /requestPermissions?\s*\(|RequestPermission|RequestMultiplePermissions|checkSelfPermission|rememberPermissionState|rememberMultiplePermissionsState|PermissionsAndroid\.request/;
for (const m of files.filter((f) => /AndroidManifest\.xml$/.test(f))) {
  const perms = [...read(m).matchAll(/<uses-permission\b([^>]*)>/g)].map(([, a]) => ({
    name: (a.match(/android:name="android\.permission\.([A-Z_]+)"/) || [])[1], max: (a.match(/android:maxSdkVersion="(\d+)"/) || [])[1] }))
    .filter((p) => p.name);
  const has = (n, max) => perms.some((p) => p.name === n && (!max || p.max === max));
  if (perms.some((p) => /^BLUETOOTH_(?:SCAN|CONNECT|ADVERTISE)$/.test(p.name)) && minSdk !== null && minSdk < 31 &&
    !(has("BLUETOOTH") && has("BLUETOOTH_ADMIN")))
    add("MED", "android-bt-legacy", `minSdk ${minSdk} < 31 и BLUETOOTH_SCAN/CONNECT/ADVERTISE без BLUETOOTH и BLUETOOTH_ADMIN (препоръчано с android:maxSdkVersion="30") — Bluetooth не работи на Android ≤ 11. (${m})`);
  const dangerous = perms.filter((p) => DANGEROUS.has(p.name) && !(p.max && minSdk !== null && Number(p.max) < minSdk)).map((p) => p.name);
  if (dangerous.length && !runtimeAsk.test(code))
    add(capCfg ? "INFO" : "MED", "android-runtime-permission",
      `Опасни разрешения (${[...new Set(dangerous)].join(", ")}) без заявка по време на работа в кода — от Android 6 се искат изрично, иначе функцията мълчи${capCfg ? " (Capacitor плъгинът може да пита сам — провери)" : ""}. (${m})`);
}

// ─── 5. TWA Digital Asset Links ───────────────────────────────────────────────
const twa = files.find((f) => /twa-manifest\.json$/.test(f));
if (twa) {
  add("INFO", "twa-assetlinks",
    "TWA: assetlinks.json трябва да носи **production SHA-256 на Google Play App Signing** (не upload key-а), " +
    "иначе се появява URL лента. Провери и Lighthouse ≥ 80.");
}

// ─── 6. @capacitor/preferences за чувствителни данни (евристика) ─────────────
for (const f of files) {
  if (!/\.(js|ts|jsx|tsx|vue|html)$/.test(f)) continue;
  let txt = ""; try { txt = readFileSync(f, "utf8"); } catch { continue; }
  if (/@capacitor\/preferences/.test(txt) && /(token|password|secret|pin|medical|health|patient)/i.test(txt))
    add("MED", "insecure-preferences",
      `@capacitor/preferences НЕ е криптиран, а изглежда пази чувствително. Ползвай secure-storage плъгин (Keychain/Keystore). (${f})`);
}

// ─── доклад ───────────────────────────────────────────────────────────────────
const order = { HIGH: 0, MED: 1, INFO: 2 };
findings.sort((a, b) => order[a.sev] - order[b.sev]);
if (JSON_OUT) {
  const fails = findings.filter((f) => f.sev === "HIGH");
  const warnings = findings.filter((f) => f.sev !== "HIGH");
  await emitJsonNow({ pass: fails.length === 0, fails, warnings }, fails.length ? 1 : 0);
}
if (!findings.length) { console.log(`✅ store-readiness: чисто (${files.length} файла в ${root}).`); process.exit(0); }
console.log(`store-readiness: ${findings.length} находки (${root})\n`);
for (const f of findings) console.log(`[${f.sev}] (${f.id}) ${f.msg}`);
const high = findings.filter((f) => f.sev === "HIGH").length;
console.log(`\n${high} HIGH · ${findings.length - high} по-ниски. (Евристично — потвърди ръчно.)`);
process.exit(high > 0 ? 1 : 0);
