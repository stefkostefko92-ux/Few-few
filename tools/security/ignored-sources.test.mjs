// ignored-sources.test.mjs — регресията за деплоя на rotta (03.12.2026).
//
// Редът `media/` в rotta/.gitignore (папката с качените файлове) изключваше и `src/media/`. Локално
// файлът го имаше и всички гейтове минаваха; архивът от main нямаше `src/media/image.ts` и Docker
// билдът на сървъра падна с TS2307. Тестваме инструмента като ПОДПРОЦЕС върху временно git репо —
// същото, което вижда човекът или куката: истински `.gitignore`, истински `git ls-files`.

import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const TOOL = join(ROOT, "tools", "security", "ignored-sources.mjs");

/** Временно репо с дадените файлове (път → съдържание); нищо не е проследено — както нов файл преди `git add`. */
function repo(files) {
  const dir = mkdtempSync(join(tmpdir(), "ignsrc-"));
  execFileSync("git", ["init", "-q", dir]);
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), content);
  }
  return dir;
}

function run(cwd, args = []) {
  try {
    const out = execFileSync(process.execPath, [TOOL, ...args], { cwd, encoding: "utf8", stdio: "pipe" });
    return { code: 0, out };
  } catch (e) {
    return { code: e.status ?? 1, out: String(e.stdout || "") + String(e.stderr || "") };
  }
}

function withRepo(files, fn) {
  const dir = repo(files);
  try {
    fn(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const IMAGE_TS = "export const MAX_IMAGE_BYTES = 15 * 1024 * 1024;\n";

test("старото правило на rotta (`media/`) хваща src/media/image.ts → изход 1 и посочва правилото", () => {
  withRepo({ "rotta/.gitignore": "node_modules/\nmedia/\n", "rotta/src/media/image.ts": IMAGE_TS }, (dir) => {
    const r = run(dir);
    assert.equal(r.code, 1, r.out);
    assert.match(r.out, /rotta\/src\/media\/image\.ts/);
    assert.match(r.out, /rotta\/\.gitignore:2/, "посочва реда, който го изключва");
  });
});

test("закотвеното правило (`/media/`) минава, а качените файлове в rotta/media/ остават игнорирани", () => {
  withRepo(
    {
      "rotta/.gitignore": "node_modules/\n/media/\n",
      "rotta/src/media/image.ts": IMAGE_TS,
      "rotta/media/abc.webp": "x",
    },
    (dir) => {
      const r = run(dir);
      assert.equal(r.code, 0, r.out);
    },
  );
});

test("генерирано, билд, зависимости, данни и качени снимки не са сорс → изход 0", () => {
  withRepo(
    {
      ".gitignore": "node_modules/\ndist/\nbuild/\ngenerated/\n*.db\n.gradle/\n",
      "eternaltouch/.gitignore": "src/public/uploads/*\n",
      "web/node_modules/pkg/src/index.js": "x",
      "rotta/dist/src/app.js": "x",
      "rotta/android/app/build/gen/R.java": "x",
      "rotta/android/.gradle/src/x.kt": "x",
      "Gaming/packages/db/src/generated/client.ts": "x",
      "CSPos/prisma/dev.db": "x",
      "eternaltouch/src/public/uploads/photo.webp": "x",
    },
    (dir) => {
      const r = run(dir);
      assert.equal(r.code, 0, r.out);
    },
  );
});

test("Bubblewrap проектът на zabobovdol (android/app/) е разрешен изрично; друг игнориран app/ — не", () => {
  withRepo(
    {
      "zabobovdol/android/.gitignore": "app/\n",
      "zabobovdol/android/app/src/main/java/Main.java": "class Main {}\n",
    },
    (dir) => assert.equal(run(dir).code, 0),
  );
  withRepo(
    { "piuma/.gitignore": "app/\n", "piuma/app/page.tsx": "export default function P() { return null; }\n" },
    (dir) => {
      const r = run(dir);
      assert.equal(r.code, 1, r.out);
      assert.match(r.out, /piuma\/app\/page\.tsx/);
    },
  );
});

test("пътищата ограничават проверката (pre-commit: само продуктите на staged файловете)", () => {
  withRepo({ "rotta/.gitignore": "media/\n", "rotta/src/media/image.ts": IMAGE_TS, "medqr/src/app.js": "x" }, (dir) => {
    assert.equal(run(dir, ["medqr"]).code, 0, "чужд продукт не спира commit-а");
    assert.equal(run(dir, ["rotta"]).code, 1);
    assert.equal(run(dir, ["medqr", "rotta"]).code, 1);
  });
});

test("извън git репо → изход 2 (fail-closed, не „чисто“)", () => {
  const dir = mkdtempSync(join(tmpdir(), "ignsrc-nogit-"));
  try {
    const r = run(dir);
    assert.equal(r.code, 2, r.out);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
