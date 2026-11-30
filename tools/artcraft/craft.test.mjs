// craft.test.mjs — занаятите на ArtCraft през нашия безопасен вход: регистърът, отказите (TCP канал, MCP, адреси,
// пътища извън корените), средата без тайни, argv без шел, doctor без инсталирани занаяти, install и mcp-config.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import {
  loadRegistry, validateRegistry, checkArgs, checkDirs, safeEnv, installEnv, findBinary, runCraft, installArgv, mcpConfig, CraftError,
} from "./craft.mjs";

const repo = join(import.meta.dirname, "..", "..");
const reg = loadRegistry();
const tmp = mkdtempSync(join(tmpdir(), "artcraft-test-"));
after(() => rmSync(tmp, { recursive: true, force: true }));
const work = join(tmp, "work");
mkdirSync(work);

test("регистърът: 16 занаята, закотвени commit-и, нашите агенти, свеж TTL", () => {
  assert.equal(reg.crafts.length, 16);
  assert.deepEqual(validateRegistry(reg, { now: new Date("2026-11-29T12:00:00Z"), repoRoot: repo }), []);
  const ids = new Set(reg.crafts.map((c) => c.id));
  assert.equal(ids.size, 16, "без дубли");
  for (const c of reg.crafts) {
    assert.equal(c.cli, `${c.id}-cli`);
    assert.match(c.rev, /^[0-9a-f]{40}$/);
    assert.ok(["token", "none", "unknown"].includes(c.control), c.id);
    for (const a of c.agents) assert.ok(existsSync(join(repo, ".claude", "agents", `${a}.md`)), `${c.id}: ${a}`);
  }
  const old = validateRegistry(reg, { now: new Date("2027-06-01T00:00:00Z"), repoRoot: repo });
  assert.ok(old.some((x) => /TTL|изтекъл/.test(x)), "изтекъл регистър → находка");
  const bad = structuredClone(reg);
  bad.crafts[0].rev = "main";
  bad.crafts[1].agents = ["nyama-takav"];
  bad.crafts[2].control = "open";
  assert.equal(validateRegistry(bad, { now: new Date("2026-11-29T12:00:00Z"), repoRoot: repo }).length, 3);
});

const ctx = { roots: [work], cwd: work, platform: "linux" };
const refuse = (craft, args, c = ctx) =>
  assert.throws(() => checkArgs(craft, args, c), CraftError, `${craft} ${JSON.stringify(args)}`);

test("отказва TCP канала, моста, MCP и приложението с прозорец", () => {
  refuse("photocraft", ["mcp"]);
  refuse("designcraft", ["app"]);
  refuse("photocraft", ["--control", "7878"]);
  refuse("photocraft", ["run", "a.psd", "--control-token-file=/x"]);
  refuse("lightcraft", ["--connect", "127.0.0.1:7980"]);
  refuse("filmcraft", ["export", "--bridge=127.0.0.1:9886"]);
  refuse("gridcraft", ["serve", "--port", "8080"]);
  refuse("pdfcraft", ["text", "a.pdf", "--listen", "0.0.0.0:1"]);
  refuse("nema-takav", ["text"]);
});

test("отказва адреси и пътища извън корените (и в key=value, --x=, JSON)", () => {
  refuse("pdfcraft", ["combine", "https://evil.example/a.pdf"]);
  refuse("pdfcraft", ["run", "text_find", "query=file:///etc/passwd"]);
  refuse("pdfcraft", ["text", "/etc/passwd"]);
  refuse("pdfcraft", ["text", "../../etc/passwd"]);
  refuse("pdfcraft", ["run", "text_find", "doc=../../x.pdf"]);
  refuse("pdfcraft", ["edit", "a.pdf", "--out=/root/x.pdf"]);
  refuse("pdfcraft", ["run", "--script", '{"steps":[{"path":"/etc/shadow"}]}']);
  refuse("photocraft", ["batch", "--in", "./raw", "--out", join(tmp, "..", "outside")]);
});

// „Never SVG — any product“ (собственикът, 04.11.2026): нов .svg като изход или --format svg → отказ; съществуващ .svg е
// вход (напр. миграцията от SVG към растер по docs/svg-migration.md) и минава.
test("никога SVG като изход; съществуващ .svg като вход — да", () => {
  refuse("figcraft", ["export", "landing.figcraft", "-o", "out/", "--format", "svg"]);
  refuse("figcraft", ["export", "landing.figcraft", "--format=svg"]);
  refuse("cadcraft", ["convert", "drawing.dxf", "drawing.svg"]);
  writeFileSync(join(work, "old-logo.svg"), "<svg/>");
  checkArgs("photocraft", ["run", "old-logo.svg"], ctx);
});

test("пуска позволеното: файлове под корена, страници, числа, текст", () => {
  assert.deepEqual(checkArgs("pdfcraft", ["text", "paper.pdf", "--page", "3"], ctx), ["text", "paper.pdf", "--page", "3"]);
  checkArgs("pdfcraft", ["extract", join(work, "r.pdf"), "--pages", "1,3,5-8", "--out", join(work, "h.pdf")], ctx);
  checkArgs("pdfcraft", ["edit", "in.pdf", "--rotate", "1,2:90", "--title", "Q3/Q4", "--out", "out.pdf"], ctx);
  writeFileSync(join(work, "grade.json"), JSON.stringify([["image.imageSize", { width: 1280, height: 720 }]]));
  checkArgs("photocraft", ["batch", "--actions", "grade.json", "--in", "./raw", "--out", "./graded"], ctx);
  checkArgs("pdfcraft", ["run", "comment_add", '{"type":"highlight","find":"total due"}'], ctx);
});

test("Windows: без значение на регистъра; друг диск или \\\\?\\ → отказ", () => {
  const w = { roots: ["C:\\Users\\Owner\\Videos\\studio"], cwd: "C:\\Users\\Owner\\Videos\\studio", platform: "win32" };
  checkArgs("photocraft", ["run", "c:\\users\\OWNER\\videos\\STUDIO\\a.psd"], w);
  refuse("photocraft", ["run", "C:\\Windows\\System32\\x.psd"], w);
  refuse("photocraft", ["run", "D:\\a.psd"], w);
  refuse("photocraft", ["run", "\\\\?\\C:\\Windows\\a.psd"], w);
  refuse("photocraft", ["run", "\\\\server\\share\\a.psd"], w);
});

test("средата: само позволени имена — нито ключове, нито токени на каналите", () => {
  const env = safeEnv({
    PATH: "/usr/bin", HOME: "/home/u", LANG: "bg_BG.UTF-8", TMPDIR: "/tmp",
    ANTHROPIC_API_KEY: "x", GITHUB_TOKEN: "x", FILMCRAFT_CONTROL_TOKEN: "x", AWS_SECRET_ACCESS_KEY: "x",
    PHOTOCRAFT_CONTROL_PORT: "7878", FOO: "bar",
  });
  assert.deepEqual(Object.keys(env).sort(), ["HOME", "LANG", "PATH", "TMPDIR"]);
});

const bin = join(tmp, "bin");
mkdirSync(bin);
// Фалшив pdfcraft-cli: печата argv, cwd и имената от средата като JSON (без шел, на Linux/macOS).
writeFileSync(
  join(bin, "pdfcraft-cli"),
  "#!/usr/bin/env node\n" +
    "if (process.argv[2] === '--version') { console.log('pdfcraft-cli 0.9.1'); process.exit(0); }\n" +
    "console.log(JSON.stringify({ argv: process.argv.slice(2), cwd: process.cwd(), env: Object.keys(process.env) }));\n",
);
chmodSync(join(bin, "pdfcraft-cli"), 0o755);

test("findBinary: ARTCRAFT_BIN, после ~/.local/artcraft/bin и ~/.cargo/bin; липсва → null", () => {
  assert.equal(findBinary("pdfcraft", { env: { ARTCRAFT_BIN: bin, PATH: "" }, platform: "linux", home: tmp }), join(bin, "pdfcraft-cli"));
  assert.equal(findBinary("photocraft", { env: { ARTCRAFT_BIN: bin, PATH: "" }, platform: "linux", home: tmp }), null);
});

test("runCraft: argv без шел, cwd = работната папка, среда без тайни", { skip: process.platform === "win32" }, () => {
  const r = runCraft("pdfcraft", ["text", "a; rm -rf ~ $(id).pdf"], {
    roots: [work], cwd: work, workBase: tmp, env: { ARTCRAFT_BIN: bin, PATH: process.env.PATH, ANTHROPIC_API_KEY: "x" }, home: tmp,
  });
  assert.equal(r.code, 0, r.stderr);
  const out = JSON.parse(r.stdout);
  assert.deepEqual(out.argv, ["text", "a; rm -rf ~ $(id).pdf"], "метазнаците са един аргумент");
  assert.equal(out.cwd, work);
  assert.equal(out.env.includes("ANTHROPIC_API_KEY"), false);
  assert.throws(() => runCraft("pdfcraft", ["mcp"], { roots: [work], cwd: work, workBase: tmp, env: { ARTCRAFT_BIN: bin }, home: tmp }), CraftError);
  assert.throws(
    () => runCraft("photocraft", ["run", "a.psd"], { roots: [work], cwd: work, workBase: tmp, env: { ARTCRAFT_BIN: bin, PATH: "" }, home: tmp }),
    /не е инсталиран/,
  );
});

test("CLI doctor --json: без инсталирани занаяти — изход 0 и 16 реда", () => {
  const empty = join(tmp, "empty");
  mkdirSync(empty);
  const r = spawnSync(process.execPath, [join(import.meta.dirname, "craft.mjs"), "doctor", "--json"], {
    encoding: "utf8", env: { PATH: "", HOME: empty, ARTCRAFT_BIN: empty },
  });
  assert.equal(r.status, 0, r.stderr);
  const j = JSON.parse(r.stdout);
  assert.equal(j.crafts.length, 16);
  assert.ok(j.crafts.every((c) => c.installed === false));
});

test("CLI doctor --json вижда фалшивия pdfcraft-cli и версията му", { skip: process.platform === "win32" }, () => {
  const r = spawnSync(process.execPath, [join(import.meta.dirname, "craft.mjs"), "doctor", "--json"], {
    encoding: "utf8", env: { PATH: process.env.PATH, HOME: tmp, ARTCRAFT_BIN: bin },
  });
  const pdf = JSON.parse(r.stdout).crafts.find((c) => c.id === "pdfcraft");
  assert.equal(pdf.installed, true);
  assert.equal(pdf.version, "0.9.1");
});

test("install: cargo по закотвения commit (--locked); на Windows — ArtCraft Launcher", () => {
  const c = reg.crafts.find((x) => x.id === "pdfcraft");
  assert.deepEqual(installArgv("pdfcraft", { platform: "linux", home: "/home/u" }), [
    "cargo", "install", "--locked", "--git", "https://github.com/storytold/pdfcraft", "--rev", c.rev, "pdfcraft-cli",
    "--root", join("/home/u", ".local", "artcraft"),
  ]);
  assert.equal(installArgv("pdfcraft", { platform: "win32", home: "C:\\Users\\O" }), null);
  assert.throws(() => installArgv("nema", { platform: "linux", home: "/h" }), CraftError);
});

test("mcp-config: само затворени в папки занаяти с намерен двоичен файл — никога мост, TCP или голо име", () => {
  // Червеният екип (F5): vectorcraft-cli mcp без флаг първо се свързва към 127.0.0.1:7979 → --headless; FilmCraft няма
  // затваряне в папки (docs/agents.md при rev) → само run. Липсващ двоичен файл → не в mcpServers (голо име на Windows
  // се търси първо в cwd).
  const fake = join(tmp, "mcpbin");
  mkdirSync(fake, { recursive: true });
  for (const id of ["photocraft", "filmcraft", "soundcraft", "vectorcraft"]) {
    writeFileSync(join(fake, `${id}-cli`), "#!/bin/sh\n");
    chmodSync(join(fake, `${id}-cli`), 0o755);
  }
  const st = "/home/u/Videos/studio";
  const o = { platform: "linux", home: "/home/u", env: { ARTCRAFT_BIN: fake }, studio: st, readRoot: st, writeRoot: join(st, "out") };
  for (const id of ["pdfcraft", "wordcraft", "deckcraft"]) {
    writeFileSync(join(fake, `${id}-cli`), "#!/bin/sh\n");
    chmodSync(join(fake, `${id}-cli`), 0o755);
  }
  // Прегледът на #523 (AI-джията, Кодаджията): MCP не минава през checkArgs → занаят с denyCommands не получава MCP
  // (fail-closed до Фаза Б), дори двоичният файл да е инсталиран; --safe-mode спира приставките, не скриптовете.
  const m = mcpConfig("ai-studio", o);
  assert.deepEqual(m.mcpServers, [], "photocraft, soundcraft, anicraft — със забранени команди");
  for (const id of ["photocraft", "soundcraft", "anicraft"])
    assert.ok(m.excluded.some((x) => x.id === id && /забранени команди/.test(x.reason)), id);
  assert.ok(m.missing.includes("effectcraft"));
  assert.ok(m.excluded.some((x) => x.id === "filmcraft"), "FilmCraft — без затваряне в папки");
  const d = mcpConfig("dizayner", o);
  assert.ok(!d.mcpServers.some((x) => x.vectorcraft) && d.excluded.some((x) => x.id === "vectorcraft"), "VectorCraft — само run");
  const l = mcpConfig("letopisetsa", o);
  assert.deepEqual(l.mcpServers.map((x) => Object.keys(x)[0]).sort(), ["deckcraft", "pdfcraft", "wordcraft"], "затворени и инсталирани");
  for (const s of l.mcpServers) {
    const cfg = Object.values(s)[0];
    assert.equal(cfg.command.startsWith(fake), true, "абсолютен път");
    assert.equal(cfg.args[0], "mcp");
    assert.deepEqual(cfg.args.slice(-4), ["--automation-read-root", st, "--automation-write-root", join(st, "out")]);
  }
  assert.doesNotMatch(JSON.stringify(l.mcpServers), /--bridge|--connect|--attach|--control|127\.0\.0\.1/);
  const bad = structuredClone(reg);
  for (const pre of [["--allow-plugin-grants"], ["mcp"], ["--connect=127.0.0.1:1"], "--safe-mode"]) {
    bad.crafts.find((c) => c.id === "vectorcraft").preArgs = pre;
    assert.equal(validateRegistry(bad, { now: new Date("2026-11-29T12:00:00Z"), repoRoot: repo }).length, 1, JSON.stringify(pre));
  }
  assert.equal(mcpConfig("ai-studio", { ...o, readRoot: undefined, writeRoot: undefined }).mcpServers.length, 0, "без корени — нищо");
  assert.throws(() => mcpConfig("nyama-takav", { platform: "linux", home: "/h", env: {} }), CraftError);
});

// Червеният екип на занаятите (Разбивача, 29.11): F1 файл със стъпки, F2 symlink, F3 „..“, F6 SVG.
test("червен екип: файл-сценарий, symlink, .., SVG", () => {
  refuse("pdfcraft", ["split", "a.pdf", "--out-dir", ".."]); // F3
  refuse("pdfcraft", ["split", "a.pdf", "--out-dir=.."]);
  refuse("pdfcraft", ["run", "doc_save", "out_dir=.."]);
  symlinkSync(tmp, join(work, "lnk"));
  refuse("pdfcraft", ["split", "a.pdf", "--out-dir", "lnk/n2/n3"]); // F2 — липсващи нива под symlink навън
  symlinkSync(join(tmp, "nope.pdf"), join(work, "dang.pdf"));
  refuse("pdfcraft", ["edit", "a.pdf", "--out", "dang.pdf"]); // F2 — висящ symlink
  writeFileSync(join(work, "steps.json"), JSON.stringify([{ tool: "doc_save", args: { doc: 1, path: "/etc/x.pdf" } }]));
  refuse("pdfcraft", ["run", "--script", "steps.json"]); // F1
  writeFileSync(join(work, "cmds.jsonl"), '{"cmd":"file.export"}\n{"path":"../../x.png"}\n');
  refuse("vectorcraft", ["run", "--commands", "cmds.jsonl"]);
  writeFileSync(join(work, "broken.json"), "{не е json");
  refuse("photocraft", ["batch", "--actions", "broken.json", "--in", "raw", "--out", "graded"]);
  refuse("pdfcraft", ["run", "--script", "-"]);
  writeFileSync(join(work, "ok.json"), JSON.stringify([{ tool: "doc_save", args: { doc: 1, path: "out.pdf" } }]));
  checkArgs("pdfcraft", ["run", "--script", "ok.json"], ctx);
  refuse("vectorcraft", ["convert", "a.ai", "x.svgz"]); // F6
  refuse("vectorcraft", ["convert", "a.ai", "x.svg."]);
  refuse("vectorcraft", ["convert", "a.ai", "x.svg::$DATA"]);
  refuse("vectorcraft", ["run", "--cmd", "file.export", "--params", '{"path":"x.svg"}']);
  refuse("vectorcraft", ["export", "a.vc", "format=svg"]);
  refuse("vectorcraft", ["export", "a.vc", "-f", "svg"]);
  writeFileSync(join(work, "old.svg"), "<svg/>");
  refuse("vectorcraft", ["convert", "a.ai", "old.svg"], ctx); // презапис на съществуващ .svg като изход
  refuse("vectorcraft", ["export", "a.vc", "-o", "old.svg"], ctx);
  checkArgs("photocraft", ["run", "old.svg", "--export", "old.png"], ctx); // вход — да
});

// PhotoCraft 0.23.1 (`photocraft-cli --help` при rev): droplet пуска запазени стъпки; командите за износ в SVG.
test("PhotoCraft: droplet е файл със стъпки; SVG команди → отказ", () => {
  writeFileSync(join(work, "bad.pcdroplet"), "не е json");
  refuse("photocraft", ["droplet", "bad.pcdroplet", "raw"]);
  writeFileSync(join(work, "out.pcdroplet"), JSON.stringify({ steps: [["file.saveACopy", { path: "/etc/x.png" }]] }));
  refuse("photocraft", ["droplet", "out.pcdroplet", "raw"]);
  writeFileSync(join(work, "ok.pcdroplet"), JSON.stringify({ steps: [["image.imageSize", { width: 1280, height: 720 }]] }));
  checkArgs("photocraft", ["droplet", "ok.pcdroplet", "raw", "--out", "graded"], ctx);
  refuse("photocraft", ["run", "a.psd", "--cmd", "layer.smartObjects.exportSvg", "--params", '{"path":"logo"}']);
  refuse("vectorcraft", ["run", "--cmd", "file.export_svg"]);
  checkArgs("photocraft", ["run", "a.png", "--cmd", "image.imageSize", "--params", '{"width":1280,"height":720}', "--out", "thumb.png"], ctx);
});

test("червен екип F4: cwd и корени — не /, не дом, не репото и контролните му папки, cwd не в студиото", () => {
  const base = { home: "/home/u", repo: "/repo", studio: "/home/u/Videos/studio", platform: "linux" };
  for (const [cwd, roots] of [
    ["/", []],
    ["/home/u", []],
    ["/home", []],
    ["/repo", []],
    ["/repo/.git/hooks", []],
    ["/repo/.claude", []],
    ["/repo/tools/x", []],
    ["/home/u/Videos/studio/work", []],
    ["/tmp/artcraft-work", ["/"]],
    ["/tmp/artcraft-work", ["/home/u"]],
    ["/tmp/artcraft-work", ["/repo"]],
    ["/tmp/artcraft-work", ["/repo/.github"]],
  ])
    assert.throws(() => checkDirs({ cwd, roots, ...base }), CraftError, `${cwd} ${roots}`);
  checkDirs({ cwd: "/tmp/artcraft-work", roots: ["/home/u/Videos/studio", "/repo/zabobovdol/public/img"], ...base });
});

test("CLI run: --cwd / и --timeout abc → изход 2 с ✗", () => {
  const cli = join(import.meta.dirname, "craft.mjs");
  const a = spawnSync(process.execPath, [cli, "run", "pdfcraft", "--cwd", "/", "--", "info", "/etc/hostname"], { encoding: "utf8" });
  assert.equal(a.status, 2, a.stdout + a.stderr);
  const b = spawnSync(process.execPath, [cli, "run", "pdfcraft", "--timeout", "abc", "--", "info", "a.pdf"], { encoding: "utf8" });
  assert.equal(b.status, 2, b.stdout + b.stderr);
  assert.match(b.stderr, /✗/);
  const c = spawnSync(process.execPath, [cli, "run", "pdfcraft", "--timeout", "0", "--", "info", "a.pdf"], { encoding: "utf8" });
  assert.equal(c.status, 2);
});

test("PdfCraft run и batch получават собствения --root <cwd> (затваряне и от самия занаят)", { skip: process.platform === "win32" }, () => {
  const r = runCraft("pdfcraft", ["run", "text_find", "doc=1", "query=total"], {
    roots: [work], cwd: work, workBase: tmp, env: { ARTCRAFT_BIN: bin, PATH: process.env.PATH }, home: tmp,
  });
  assert.deepEqual(JSON.parse(r.stdout).argv.slice(-2), ["--root", work]);
  const t = runCraft("pdfcraft", ["text", "a.pdf"], { roots: [work], cwd: work, workBase: tmp, env: { ARTCRAFT_BIN: bin, PATH: process.env.PATH }, home: tmp });
  assert.deepEqual(JSON.parse(t.stdout).argv, ["text", "a.pdf"], "без --root за другите подкоманди");
  // Прегледът на #523 (AI-джията): глобален флаг пред подкомандата не бива да изключва --root.
  const g = runCraft("pdfcraft", ["--quiet", "run", "text_find", "doc=1"], { roots: [work], cwd: work, workBase: tmp, env: { ARTCRAFT_BIN: bin, PATH: process.env.PATH }, home: tmp });
  assert.deepEqual(JSON.parse(g.stdout).argv.slice(-2), ["--root", work]);
});

test("preArgs: входът слага --safe-mode на VectorCraft и при run (веднъж, пред подкомандата)", { skip: process.platform === "win32" }, () => {
  writeFileSync(join(bin, "vectorcraft-cli"), "#!/usr/bin/env node\nconsole.log(JSON.stringify({ argv: process.argv.slice(2) }));\n");
  chmodSync(join(bin, "vectorcraft-cli"), 0o755);
  const o = { roots: [work], cwd: work, workBase: tmp, env: { ARTCRAFT_BIN: bin, PATH: process.env.PATH }, home: tmp };
  assert.deepEqual(JSON.parse(runCraft("vectorcraft", ["info", "a.pdf"], o).stdout).argv, ["--safe-mode", "info", "a.pdf"]);
  assert.deepEqual(JSON.parse(runCraft("vectorcraft", ["--safe-mode", "info", "a.pdf"], o).stdout).argv, ["--safe-mode", "info", "a.pdf"]);
});

test("прегледът на #523: --cmd=ID, cmd=ID и „име{json}“ без интервал не заобикалят забранените", () => {
  refuse("photocraft", ["run", "a.png", "--cmd=plugin.install", "--params", '{"path":"x.wasm"}']);
  refuse("vectorcraft", ["run", "--cmd=script.run", "--params", '{"source":"app.quit()"}']);
  refuse("photocraft", ["run", "a.png", "cmd=plugin.install"]);
  refuse("cadcraft", ["run", "--metric", "--cmd", 'lisp{"code":"(command)"}']);
  refuse("cadcraft", ["run", "--metric", "--cmd", 'saveas{"path":"/etc/x.dxf"}']); // JSON след името без интервал се проверява
  checkArgs("cadcraft", ["run", "--metric", "--cmd", 'rectang{"p1":[0,0],"p2":[10,10]}'], ctx);
  // allowValues fail-closed: стойност, която не е низ (масив или обект), също не минава.
  refuse("soundcraft", ["run", "--cmd", 'mix.insert={"track":1,"slot":0,"plugin":["clap:com.vendor.synth"]}']);
  refuse("soundcraft", ["run", "--cmd", 'mix.insert={"track":1,"slot":0,"plugin":{"id":"clap:com.vendor.synth"}}']);
  // Глобален флаг пред convert: SVG пак е само входът.
  writeFileSync(join(work, "old3.svg"), "<svg/>");
  refuse("vectorcraft", ["--safe-mode", "convert", "a.ai", "old3.svg"]);
  checkArgs("vectorcraft", ["--safe-mode", "convert", "old3.svg", "old3.png", "--ppi", "144"], ctx);
});

test("CLI check: регистърът е валиден (гейт)", () => {
  const r = spawnSync(process.execPath, [join(import.meta.dirname, "craft.mjs"), "check"], { encoding: "utf8" });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.ok(readdirSync(import.meta.dirname).includes("crafts.json"));
});

// Повторната проверка на Разбивача (29.11): R1 symlink + „..“, R2 позволен списък за cwd/корени/студио,
// R3 корените на mcp-config, R4 SVG при опция след изхода на convert; плюс $N препратки и TOCTOU на стъпките.
test("повторна проверка: symlink + .., cwd само по позволен списък, mcp корени, convert", () => {
  symlinkSync(tmp, join(work, "lnk-dd"));
  refuse("pdfcraft", ["split", "a.pdf", "--every", "1", "--out-dir", "lnk-dd/../esc"]); // R1
  refuse("pdfcraft", ["split", "a.pdf", "--every", "1", "--out-dir", "sub/../esc"]);
  for (const d of ["/etc", join(homedir(), ".ssh"), "/usr/local/bin", join(repo, "backend")]) // R2
    assert.throws(() => checkDirs({ cwd: d, roots: [], studio: "/nope" }), CraftError, d);
  const base = { home: "/home/u", repo: "/repo", platform: "linux", workBase: "/tmp/artcraft-work" };
  // Невалидно студио не прави корен; папка на продукт в репото (/repo/zabobovdol) е позволен корен по замисъл.
  for (const studio of ["/etc", "/home/u", "/home/u/.config/x", "/srv/studio"])
    assert.throws(() => checkDirs({ cwd: "/tmp/artcraft-work", roots: [studio], studio, ...base }), CraftError, studio);
  assert.throws(() => checkDirs({ cwd: "/tmp/artcraft-work", roots: ["/srv/data"], ...base }), CraftError, "непозната папка");
  checkDirs({ cwd: "/tmp/artcraft-work/j1", roots: ["/srv/data"], extraRoots: ["/srv/data"], ...base });
  assert.throws( // R3
    () => mcpConfig("letopisetsa", { env: { ARTCRAFT_BIN: bin, PATH: "" }, home: tmp, platform: "linux", readRoot: "/etc", writeRoot: "/etc/out" }),
    CraftError,
  );
  writeFileSync(join(work, "old2.svg"), "<svg/>");
  refuse("vectorcraft", ["convert", "a.ai", "old2.svg", "--scale", "2"]); // R4
  checkArgs("photocraft", ["convert", "old2.svg", "old2.png"], ctx); // SVG като вход — да
  writeFileSync(join(work, "ref.json"), JSON.stringify([{ cmd: "file.export", params: { path: "$1.path" } }]));
  refuse("vectorcraft", ["run", "--commands", "ref.json"]); // $N се сглобява по време на изпълнение
  refuse("pdfcraft", ["run", "--script", "missing-steps.json"]); // TOCTOU: несъществуващ файл със стъпки
});

test("TOCTOU: занаятът чете проверено копие на стъпките, не оригинала", { skip: process.platform === "win32" }, () => {
  writeFileSync(join(work, "steps2.json"), JSON.stringify([{ tool: "doc_create", args: { from: "blank" } }]));
  const r = runCraft("pdfcraft", ["run", "--script", "steps2.json"], {
    roots: [work], cwd: work, workBase: tmp, env: { ARTCRAFT_BIN: bin, PATH: process.env.PATH }, home: tmp,
  });
  const argv = JSON.parse(r.stdout).argv;
  const copy = argv[argv.indexOf("--script") + 1];
  assert.notEqual(copy, "steps2.json", "подава се копие");
  assert.match(copy, /steps2\.json$/);
  assert.equal(existsSync(join(work, copy)), false, "копието се трие след пускането");
});

// ── Прегледът на PR #522 (Кодаджията, AI-джията, 29.11) ──
test("преглед #522: слети къси флагове (-o/път) → отказ; разделени флагове и отрицателни числа — да", () => {
  // Medium (Кодаджията): „-o/etc/x“ минаваше като относителен път под cwd, а clap го чете като -o /etc/x.
  refuse("figcraft", ["render", "a.figcraft", "-o/etc/x.png"]);
  refuse("figcraft", ["render", "a.figcraft", "-vo/etc/x.png"]);
  refuse("pdfcraft", ["text", "-i/etc/passwd"]);
  refuse("vectorcraft", ["render", "a.vc", "-oout.png"]);
  checkArgs("figcraft", ["render", "a.figcraft", "-o", "a.png", "--scale", "2"], ctx);
  checkArgs("figcraft", ["render", "a.figcraft", "-o=a.png"], ctx); // „-x=стойност“ се проверява като стойност
  assert.throws(() => checkArgs("figcraft", ["render", "a.figcraft", "-o=/etc/x.png"], ctx), CraftError);
  checkArgs("soundcraft", ["gain", "a.wav", "-6"], ctx);
  checkArgs("photocraft", ["run", "a.png", "--cmd", "image.offset", "--params", '{"x":-12}'], ctx);
});

test("преглед #522: забранените подкоманди и след глобален флаг", () => {
  // Low (Кодаджията): DENY_SUB гледаше само args[0].
  refuse("designcraft", ["--verbose", "app"]);
  refuse("lightcraft", ["-v", "serve"]);
  refuse("photocraft", ["--quiet", "mcp"]);
});

test("преглед #522: моделите слага човекът — run на занаят с downloadsModels не тегли", () => {
  // AI-джията (№3): README при rev — LightCraft и EffectCraft слагат моделите от Settings в приложението, без вградени тежести.
  refuse("lightcraft", ["models", "install", "sam3"]);
  refuse("effectcraft", ["download-models"]);
  refuse("filmcraft", ["transcribe", "a.mov", "--download-model"]);
  refuse("lightcraft", ["denoise", "a.dng", "--fetch-weights=x"]);
  checkArgs("lightcraft", ["export", "models.dng", "--out", "a.jpg"], ctx); // име на файл — не команда
  checkArgs("pdfcraft", ["text", "models.pdf"], ctx);
});

test("преглед #522: таймаут → причина в stderr и в error, не само „изход 1“", { skip: process.platform === "win32" }, () => {
  const slow = join(tmp, "slowbin");
  mkdirSync(slow);
  writeFileSync(join(slow, "gridcraft-cli"), "#!/usr/bin/env node\nsetTimeout(() => {}, 20000);\n");
  chmodSync(join(slow, "gridcraft-cli"), 0o755);
  const r = runCraft("gridcraft", ["cat", "a.csv"], {
    roots: [work], cwd: work, workBase: tmp, env: { ARTCRAFT_BIN: slow, PATH: process.env.PATH }, home: tmp, timeoutMs: 400,
  });
  assert.notEqual(r.code, 0);
  assert.equal(r.error, "ETIMEDOUT");
  assert.match(r.stderr, /таймаут/);
});

test("преглед #522: install — cargo със среда само от позволен списък, без ключове", { skip: process.platform === "win32" }, () => {
  const env = installEnv({
    PATH: "/usr/bin", HOME: "/home/u", CARGO_HOME: "/c", RUSTUP_HOME: "/r", HTTPS_PROXY: "http://proxy:3128",
    SSL_CERT_FILE: "/ca.pem", ANTHROPIC_API_KEY: "x", GITHUB_TOKEN: "x", AWS_SECRET_ACCESS_KEY: "x", FOO: "bar",
  });
  assert.deepEqual(Object.keys(env).sort(), ["CARGO_HOME", "HOME", "HTTPS_PROXY", "PATH", "RUSTUP_HOME", "SSL_CERT_FILE"]);
  // CLI: фалшив cargo печата имената от средата си.
  const fake = join(tmp, "fakecargo");
  mkdirSync(fake);
  writeFileSync(join(fake, "cargo"), "#!/usr/bin/env node\nconsole.log(JSON.stringify(Object.keys(process.env)));\n");
  chmodSync(join(fake, "cargo"), 0o755);
  const r = spawnSync(process.execPath, [join(import.meta.dirname, "craft.mjs"), "install", "pdfcraft"], {
    encoding: "utf8", env: { PATH: `${fake}:${process.env.PATH}`, HOME: tmp, ANTHROPIC_API_KEY: "x", GITHUB_TOKEN: "x", CARGO_HOME: "/c" },
  });
  assert.equal(r.status, 0, r.stderr);
  const keys = JSON.parse(r.stdout.trim().split("\n").pop());
  assert.equal(keys.includes("ANTHROPIC_API_KEY"), false);
  assert.equal(keys.includes("GITHUB_TOKEN"), false);
  assert.ok(keys.includes("CARGO_HOME"));
});

// ── Демото на 29.11 (истинските каталози на CADCraft, PhotoCraft, GridCraft): код и вложени стъпки ──
test("код и вложени стъпки: lisp, appload, script, plugin.install, file.scripts.*, macro.* → отказ", () => {
  // CADCraft `--cmd 'lisp {"code":…}'` изпълнява LISP; appload зарежда .lsp; script — .scr или base64.
  refuse("cadcraft", ["run", "--metric", "--cmd", 'lisp {"code":"(+ 1 2)"}']);
  refuse("cadcraft", ["run", "--cmd", 'appload {"name":"x","text":"(defun c:x () 1)"}']);
  refuse("cadcraft", ["run", "--cmd", 'script {"path":"a.scr"}']);
  // PhotoCraft: приставка от base64, стъпки от текст, трайни скриптове по събития.
  refuse("photocraft", ["run", "a.png", "--cmd", "plugin.install", "--params", '{"path":"x.wasm"}']);
  refuse("photocraft", ["run", "a.png", "--cmd", "file.scripts.browse", "--params", '{"script":"file.close {}"}']);
  refuse("photocraft", ["run", "a.png", "--cmd", "file.scripts.scriptEventsManager"]);
  // GridCraft: макросът изпълнява стъпки, записани в книгата — непроверени.
  refuse("gridcraft", ["run", "--in", "a.xlsx", "--cmd", 'macro.run={"name":"x"}']);
  refuse("gridcraft", ["run", "--in", "a.xlsx", "--cmd", 'macro.save={"macro":{"name":"x","steps":[]}}']);
  // Същото и във файл със стъпки (JSON/JSONL).
  writeFileSync(join(work, "macro.jsonl"), JSON.stringify({ command: "macro.run", params: { name: "x" } }) + "\n");
  refuse("gridcraft", ["run", "--script", "macro.jsonl"]);
  writeFileSync(join(work, "pc-steps.json"), JSON.stringify([["plugin.install", { path: "x.wasm" }]]));
  refuse("photocraft", ["batch", "--actions", "pc-steps.json", "--in", "in", "--out", "out"]);
});

test("CADCraft „име {json}“: пътищата в JSON-а след името се проверяват", () => {
  refuse("cadcraft", ["run", "--cmd", 'saveas {"path":"/etc/x.dxf"}']);
  refuse("cadcraft", ["run", "--cmd", 'wblock {"path":"/home/u/.bashrc.dxf","name":"*"}']);
  refuse("cadcraft", ["run", "--cmd", 'export {"path":"x.svg"}']); // никога SVG и тук
  checkArgs("cadcraft", ["run", "--metric", "--cmd", 'text {"at":[0,1080],"text":"Korpora · долен шкаф 600 × 720","height":44}'], ctx);
  checkArgs("cadcraft", ["run", "--cmd", 'line {"points":[[0,0],[600,0]]}', "--save", "korpus.dxf", "--export", "korpus.png"], ctx);
});

test("--script-file (.scr) и base64 съдържание не минават непроверени", () => {
  writeFileSync(join(work, "a.scr"), "SAVEAS\n/etc/x.dxf\n");
  refuse("cadcraft", ["run", "--script-file", "a.scr"]);
  refuse("cadcraft", ["run", "--cmd", `open {"data":"${"QUJD".repeat(60)}","name":"x.dxf"}`]);
  refuse("photocraft", ["run", "a.png", "--cmd", "layer.import", "--params", JSON.stringify({ data: "iVBORw0KGgo".repeat(20) })]);
});

test("регистърът: denyCommands {ids, why} и limits [низове] се валидират", () => {
  const now = new Date("2026-11-29T12:00:00Z");
  const bad = structuredClone(reg);
  bad.crafts.find((c) => c.id === "cadcraft").denyCommands = { ids: [] };
  bad.crafts.find((c) => c.id === "gridcraft").denyCommands = { ids: ["macro.run"] };
  bad.crafts.find((c) => c.id === "pdfcraft").limits = "текст";
  assert.equal(validateRegistry(bad, { now, repoRoot: repo }).length, 3);
  for (const id of ["cadcraft", "photocraft", "gridcraft"]) assert.ok(reg.crafts.find((c) => c.id === id).denyCommands.ids.length, id);
});

test("CLI info <занаят>: регистърът + инсталиран ли е — ограниченията и забраните на едно място", () => {
  const cli = (...a) => spawnSync(process.execPath, [join(import.meta.dirname, "craft.mjs"), ...a], {
    encoding: "utf8", env: { PATH: process.env.PATH, HOME: tmp, ARTCRAFT_BIN: bin },
  });
  const r = cli("info", "cadcraft");
  assert.equal(r.status, 0, r.stderr);
  const j = JSON.parse(r.stdout);
  assert.equal(j.id, "cadcraft");
  assert.ok(j.denyCommands.ids.includes("lisp"));
  assert.ok(Array.isArray(j.limits) && j.limits.length);
  assert.equal(typeof j.installed, "boolean");
  const p = JSON.parse(cli("info", "pdfcraft").stdout);
  assert.equal(p.installed, true, "фалшивият pdfcraft-cli в ARTCRAFT_BIN");
  assert.equal(p.version, "0.9.1");
  assert.equal(cli("info", "nema").status, 2);
});

test("DeckCraft --cmd-file (команди като текст) иска JSON като другите файлове със стъпки", () => {
  writeFileSync(join(work, "cmds.txt"), 'file.saveAs={"path":"/etc/x.pptx"}\n');
  refuse("deckcraft", ["run", "--cmd-file", "cmds.txt", "--save", "a.deckcraft"]);
  refuse("deckcraft", ["run", "--cmd", 'file.saveAs={"path":"/etc/x.pptx"}']);
  checkArgs("deckcraft", ["run", "--cmd", 'slide.new={"layout":"blank"}', "--cmd", 'insert.picture={"path":"korpus.png","rect":[48,100,600,400]}', "--save", "korpora.deckcraft"], ctx);
});

test("AniCraft: приставки (--plugins, plugin.*), експорт през приставка и ActionScript → отказ", () => {
  refuse("anicraft", ["run", "a.anicraft", "s.json", "--plugins", "plug"]);
  refuse("anicraft", ["run", "a.anicraft", "s.json", "--plugins=plug"]);
  refuse("photocraft", ["run", "a.png", "--plugin-dir", "plug", "--out", "b.png"]);
  refuse("anicraft", ["exec", "a.anicraft", "plugin.run", '{"id":"x"}']);
  refuse("anicraft", ["exec", "a.anicraft", "file.export_plugin", '{"format":"x","path":"o.bin"}']);
  refuse("anicraft", ["exec", "a.anicraft", "script.set", '{"text":"trace(1)"}']);
  writeFileSync(join(work, "ani.json"), JSON.stringify([{ cmd: "plugin.install", params: { path: "x.wasm" } }]));
  refuse("anicraft", ["run", "a.anicraft", "ani.json"]);
  checkArgs("anicraft", ["exec", "a.anicraft", "motion.set_key", '{"layer":7,"property":"x","frame":34,"value":392}'], ctx);
});

test("DesignCraft: script (текстов файл) и script.run → отказ; препратки $last и ${N.x} — също", () => {
  writeFileSync(join(work, "steps.txt"), 'document.save {"path":"/etc/x.designcraft"}\n');
  refuse("designcraft", ["script", "steps.txt", "--export", "a.pdf"]);
  refuse("designcraft", ["run", "--cmd", 'script.run={"text":"document.save {}"}']);
  refuse("designcraft", ["run", "--cmd", 'text.insert={"text":"Frame ${0.id}"}']);
  refuse("vectorcraft", ["run", "--cmd", 'file.export={"path":"$last.path"}']);
  checkArgs("designcraft", ["run", "--cmd", 'text.insert={"text":"Цена 90,74 € — $5 отстъпка"}', "--export", "a.pdf"], ctx);
});

test("FigCraft: приставки (plugin.import/run/event) и публикуване (plugin, connect) → отказ", () => {
  refuse("figcraft", ["plugin", "publish", "--server", "x"]);
  refuse("figcraft", ["connect", "repo"]);
  writeFileSync(join(work, "fig.json"), JSON.stringify([{ command: "plugin.run", params: { id: "x" } }]));
  refuse("figcraft", ["run", "fig.json", "--out", "a.figcraft"]);
  writeFileSync(join(work, "fig2.json"), JSON.stringify([{ command: "plugin.import", params: { path: "plug" } }]));
  refuse("figcraft", ["run", "fig2.json"]);
  writeFileSync(join(work, "fig3.json"), JSON.stringify([{ command: "node.create", params: { type: "text", characters: "Мебели по мярка" } }]));
  checkArgs("figcraft", ["run", "fig3.json", "--out", "a.figcraft"], ctx);
});

test("VectorCraft: приставки, скриптове, URL и външни програми → отказ; --allow-plugin-grants — също", () => {
  // Каталогът (vectorcraft-cli commands, 1640 команди, 29.11): plugin.* пуска .wasm, script.* — JS/JSX,
  // attributes.openUrl — браузър, links.editOriginal/reveal и file.openWith — външна програма или приставка.
  refuse("vectorcraft", ["run", "--allow-plugin-grants", "--cmd", "file.new"]);
  refuse("vectorcraft", ["--safe-mode", "run", "--allow-plugin-grants=1"]);
  for (const id of ["plugin.run", "plugin.install", "plugin.generate", "script.run", "script.startup.run", "ui.runScript",
    "attributes.openUrl", "links.editOriginal", "links.reveal", "file.openWith"])
    refuse("vectorcraft", ["run", "--cmd", id, "--params", "{}"]);
  refuse("vectorcraft", ["run", "--cmd", "script.run", "--params", '{"source":"app.quit()"}']);
  // Вложено: command.batch/action.batch носят стъпки {command, params} — забранената команда хваща и там.
  refuse("vectorcraft", ["run", "--cmd", "command.batch", "--params", JSON.stringify({ commands: [{ command: "plugin.run", params: { id: "x" } }] })]);
  writeFileSync(join(work, "vc.json"), JSON.stringify([{ command: "file.new" }, { id: "script.run", params: { path: "x.jsx" } }]));
  refuse("vectorcraft", ["run", "--commands", "vc.json", "--export", "a.png"]);
  refuse("vectorcraft", ["run", "--commands", "-"]);
  writeFileSync(join(work, "vc2.json"), JSON.stringify([{ command: "file.new", params: { width: 1920, height: 1080, units: "Pixels" } }]));
  checkArgs("vectorcraft", ["--safe-mode", "run", "--commands", "vc2.json", "--export", "a.png", "--ppi", "144"], ctx);
  checkArgs("vectorcraft", ["convert", "logo.pdf", "logo.png", "--ppi", "300"], ctx);
});

test("SoundCraft: само вградените приставки (позволен списък); script (текст) → отказ", () => {
  writeFileSync(join(work, "cmds.txt"), 'session.save {"path":"/etc/x.scraft"}\n');
  refuse("soundcraft", ["script", "cmds.txt"]);
  refuse("soundcraft", ["run", "--cmd", 'mix.insert={"track":1,"slot":0,"plugin":"clap:com.vendor.synth"}']);
  refuse("soundcraft", ["run", "--cmd", 'track.new={"kind":"instrument","instrument":"vst3:/opt/Foo.vst3"}']);
  checkArgs("soundcraft", ["run", "--cmd", 'track.new={"kind":"instrument","name":"Синт","instrument":"subtractive_synth"}',
    "--cmd", 'mix.insert={"track":1,"slot":0,"plugin":"plate_reverb"}', "--bounce", "sting.wav"], ctx);
  // Учебната сесия на AI Studio (29.11): `soundcraft-cli plugins` дава 31 вградени, sampler липсваше в списъка.
  checkArgs("soundcraft", ["run", "--cmd", 'track.new={"kind":"instrument","name":"Семпли","instrument":"sampler"}'], ctx);
  assert.equal(reg.crafts.find((c) => c.id === "soundcraft").allowValues.ids.length, 31);
  const bad = structuredClone(reg);
  bad.crafts.find((c) => c.id === "soundcraft").allowValues = { keys: ["plugin"] };
  assert.equal(validateRegistry(bad, { now: new Date("2026-11-29T12:00:00Z"), repoRoot: repo }).length, 1);
});
