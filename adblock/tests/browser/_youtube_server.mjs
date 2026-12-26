// Локално копие на www.youtube.com за browser тестовете: самоподписан сертификат, домейнът насочен към 127.0.0.1,
// без прокси, истинското разширение заредено. Иска Playwright (PW_ROOT) и openssl; CI с PW_REQUIRED=1 пада, ако липсват.
import { createRequire } from "node:module";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";
import https from "node:https";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const skip = (why) => { console.log("SKIP: " + why); process.exit(process.env.PW_REQUIRED ? 1 : 0); };

// handler(request, response) отговаря на всичко; extraHosts също сочат към същия сървър
export async function startYouTube(handler, extraHosts = []) {
  const require = createRequire(join(process.env.PW_ROOT || join(ROOT, "node_modules"), "/"));
  let chromium;
  try { ({ chromium } = require("playwright")); } catch { skip("playwright not available (PW_ROOT)"); }
  const tmp = mkdtempSync(join(tmpdir(), "yt-cert-"));
  try {
    execFileSync("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", join(tmp, "k.pem"), "-out", join(tmp, "c.pem"),
      "-days", "1", "-subj", "/CN=www.youtube.com", "-addext", "subjectAltName=DNS:www.youtube.com"], { stdio: "ignore" });
  } catch { skip("openssl not available"); }
  const srv = https.createServer({ key: readFileSync(join(tmp, "k.pem")), cert: readFileSync(join(tmp, "c.pem")) }, handler);
  await new Promise((r) => srv.listen(0, "127.0.0.1", r));
  const to = `127.0.0.1:${srv.address().port}`;
  const profile = mkdtempSync(join(tmpdir(), "yt-browser-"));
  const ctx = await chromium.launchPersistentContext(profile, { channel: "chromium", headless: true, args: [
    "--no-sandbox", `--disable-extensions-except=${ROOT}`, `--load-extension=${ROOT}`,
    "--host-resolver-rules=" + ["www.youtube.com", ...extraHosts].map((h) => `MAP ${h} ${to}`).join(", "), "--ignore-certificate-errors", "--no-proxy-server",
  ] });
  const sw = ctx.serviceWorkers()[0] || await ctx.waitForEvent("serviceworker");
  await new Promise((r) => setTimeout(r, 3000)); // the service worker registers its scripts
  const close = async () => { await ctx.close(); srv.close(); rmSync(profile, { recursive: true, force: true }); rmSync(tmp, { recursive: true, force: true }); };
  return { ctx, sw, close };
}
