import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// 22.12.2026: разделът /ai излезе на живо БЕЗ уроците — кодът се деплойна, а
// съдържанието чакаше отделна ръчна команда. Тук се пуска истинският
// scripts/deploy.sh срещу подставен `docker`, който само записва извикванията.

function runDeploy({ users, contentFails = false, args = [] as string[] }: { users: string; contentFails?: boolean; args?: string[] }) {
  const dir = mkdtempSync(join(tmpdir(), "zbd-deploy-"));
  try {
    mkdirSync(join(dir, "bin"));
    mkdirSync(join(dir, "scripts"));
    cpSync(join(process.cwd(), "scripts", "deploy.sh"), join(dir, "scripts", "deploy.sh"));
    writeFileSync(join(dir, ".env"), "HTTP_PORT=48231\nHTTP_BIND=127.0.0.1\n");
    writeFileSync(
      join(dir, "bin", "docker"),
      `#!/usr/bin/env bash
echo "$*" >> "${dir}/calls.log"
case "$*" in
  *process.stdout.write*) printf '%s' "${users}" ;;
  *db:content*) ${contentFails ? "exit 1" : "echo ok"} ;;
esac
exit 0
`,
    );
    chmodSync(join(dir, "bin", "docker"), 0o755);
    const r = spawnSync("bash", [join(dir, "scripts", "deploy.sh"), ...args], {
      encoding: "utf8",
      timeout: 30_000,
      env: { ...process.env, PATH: `${join(dir, "bin")}:${process.env.PATH}` },
    });
    return { status: r.status, out: r.stdout + r.stderr, calls: readFileSync(join(dir, "calls.log"), "utf8") };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test("деплой върху заредена база сам добавя новото съдържание, без пълния сийд", () => {
  const r = runDeploy({ users: "2" });
  assert.equal(r.status, 0, r.out);
  assert.match(r.calls, /exec -T app npm run -s db:content/);
  assert.doesNotMatch(r.calls, /db:seed:all/, "пълният сийд презаписва редакциите от админ панела");
  // Съдържанието се добавя след вдигането на приложението (миграциите са минали).
  assert.ok(r.calls.indexOf("up -d --build") < r.calls.indexOf("db:content"));
});

test("провал при добавянето на съдържание не сваля сайта, а казва какво да се направи", () => {
  const r = runDeploy({ users: "2", contentFails: true });
  assert.equal(r.status, 0, "деплоят не бива да се връща назад заради съдържание");
  assert.match(r.out, /съдържание НЕ се добави/);
  assert.match(r.out, /npm run db:content/);
});

test("нова база: пълният сийд (в него са и уроците за AI)", () => {
  const r = runDeploy({ users: "0" });
  assert.equal(r.status, 0, r.out);
  assert.match(r.calls, /db:seed:all/);
  assert.doesNotMatch(r.calls, /db:content/);
});

test("db:content: уроците еднократно + поправките на текстове", () => {
  const { scripts } = JSON.parse(readFileSync(join(process.cwd(), "package.json"), "utf8")) as { scripts: Record<string, string> };
  assert.match(scripts["db:content"] ?? "", /seed-ai\.ts --once/);
  assert.match(scripts["db:content"] ?? "", /fix-outdated-texts\.ts/);
  // Белегът пази изтрит от админа урок да не се върне при следващия деплой.
  const seed = readFileSync(join(process.cwd(), "prisma", "seed-ai.ts"), "utf8");
  assert.match(seed, /siteSetting\.findUnique/);
  assert.match(seed, /siteSetting\.upsert/);
});
