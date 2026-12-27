// blender.test.mjs — умението `blender`: 95 ръководства от чуждо репо, без MCP и без остарели настройки.
import { spawnSync } from "node:child_process";
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, existsSync, statSync } from "node:fs";
import { join, dirname, relative } from "node:path";
import { fileURLToPath } from "node:url";

const DIR = join(dirname(fileURLToPath(import.meta.url)), "..", "..", ".claude", "skills", "blender");
const REFS = join(DIR, "references");
const walk = (d) => readdirSync(d).flatMap((e) => {
  const p = join(d, e);
  return statSync(p).isDirectory() ? walk(p) : [p];
});
const guides = () => readdirSync(REFS).filter((d) => d !== "_shared").sort();
const read = (p) => readFileSync(p, "utf8");
const md = () => walk(REFS).filter((p) => p.endsWith(".md"));

test("95 ръководства, всяко с guide.md и изброено в SKILL.md", () => {
  const names = guides();
  assert.equal(names.length, 95);
  const index = read(join(DIR, "SKILL.md"));
  const missing = names.filter((n) => !existsSync(join(REFS, n, "guide.md")) || !new RegExp(`(?<![\\w-])${n}(?![\\w-])`).test(index));
  assert.deepEqual(missing, []);
});

test("без MCP: нито в ръководствата, нито като стъпка", () => {
  const bad = md().filter((p) => /\bMCP\b|blender-mcp|execute_blender_code|get_viewport_screenshot|get_scene_info|mcp-(tools|integration)/i.test(read(p)));
  assert.deepEqual(bad.map((p) => relative(DIR, p)), []);
});

test("всеки файл казва откъде е и сочи предпазителите", () => {
  const bad = md().filter((p) => !read(p).startsWith("> Адаптирано от arjun988/blender-skills@"));
  assert.deepEqual(bad.map((p) => relative(DIR, p)), []);
  assert.match(read(join(DIR, "LICENSE")), /MIT License/);
  assert.ok(existsSync(join(DIR, "NOTICE")));
});

test("вътрешните препратки водят до съществуващ файл", () => {
  const broken = [];
  for (const p of md()) {
    // в кавички, в markdown връзка или гол относителен път (напр. в кодов блок)
    for (const m of read(p).matchAll(/`((?:\.\.\/)*[\w./-]+\.md)`|\]\(([\w./-]+\.md)\)|((?:\.\.\/)+[\w./-]+\.md)/g)) {
      const link = m[1] || m[2] || m[3];
      if (!existsSync(join(dirname(p), link))) broken.push(`${relative(DIR, p)} → ${link}`);
    }
  }
  assert.deepEqual(broken, []);
});

test("настройки, махнати от Blender 5.3, не се препоръчват", () => {
  const stale = [/Eevee Next/i, /Auto Smooth angle/i, /Enable Auto Smooth/i, /auto smooth at/i, /Screen Space Reflections \|/i, /Contact Shadows \|/i, /Subsurface Color:/i, /Look: Medium Contrast/i];
  const hits = md().flatMap((p) => stale.filter((re) => re.test(read(p))).map((re) => `${relative(DIR, p)}: ${re}`));
  assert.deepEqual(hits, []);
});

// Рецептата за Meshy е чужд код, който харчи пари и пише файлове — пази се с истинско изпълнение срещу фалшива мрежа.
const MESHY_CHECK = `
import contextlib, io, pathlib, re, struct, sys, tempfile
src = pathlib.Path(sys.argv[1]).read_text(encoding="utf-8")
mod = {}
exec(next(b for b in re.findall(r"\\x60{3}python\\n(.*?)\\x60{3}", src, re.S) if "def create_meshy_asset" in b), mod)

class Response(io.BytesIO):
    def __init__(self, data, url="https://cdn.example/m.glb", fail=None):
        super().__init__(data); self.url, self.fail = url, fail
    def geturl(self): return self.url
    def read(self, n=-1):
        if self.fail and self.tell() >= 12: raise self.fail
        return super().read(n)
    def __exit__(self, *a): return False

def glb(declared=None, body=b"x" * 64):
    return b"glTF" + struct.pack("<II", 2, 12 + len(body) if declared is None else declared) + body

out = pathlib.Path(tempfile.mkdtemp()) / "m.glb"
def download(response):
    mod["urlopen"] = lambda request, timeout: response
    try:
        mod["download_glb"]("https://cdn.example/m.glb", out)
    except BaseException as error:
        left = out.exists()
        out.unlink(missing_ok=True)  # случаите са независими един от друг
        return type(error).__name__, left, response.tell()
    size = len(out.read_bytes()); out.unlink()
    return "ok", size, response.tell()

bad = []
def want(label, got, expected):
    if got != expected: bad.append(f"{label}: {got} вместо {expected}")

want("редовен файл", download(Response(glb()))[:2], ("ok", 76))
want("пренасочване към http", download(Response(glb(), url="http://cdn.example/m.glb"))[:2], ("RuntimeError", False))
want("по-дълъг от обявеното", download(Response(glb(20, b"x" * 5000000))), ("RuntimeError", False, 21))
want("над тавана", download(Response(glb(2**31))), ("RuntimeError", False, 12))
want("прекъснато сваляне", download(Response(glb(), fail=KeyboardInterrupt()))[:2], ("KeyboardInterrupt", False))

def meshy_json(path, payload=None):
    if payload is not None: return {"result": "task-123"}
    raise OSError("connection reset")
mod["meshy_json"] = meshy_json
log = io.StringIO()
with contextlib.redirect_stdout(log), contextlib.suppress(OSError):
    mod["create_meshy_asset"]("text-to-3d", {"prompt": "x"}, str(out))
want("номерът на платената задача се вижда", "task-123" in log.getvalue(), True)
sent = []
def capture(path, payload=None):
    sent.append(payload)
    return {}
mod["meshy_json"] = capture
for params in ({"prompt": "x"}, {"prompt": "x", "should_texture": False}):
    with contextlib.suppress(RuntimeError):
        mod["create_meshy_asset"]("text-to-3d", params, str(out))
want("текстуриран text-to-3d носи texture_model (без него Meshy го отказва)", sent[0].get("texture_model"), "meshy-7")
want("само геометрия — без texture_model", "texture_model" in sent[1], False)
sys.exit("\\n".join(bad) or 0)
`;

test("Meshy: номерът на задачата не се губи и свалянето не пише непълен или чужд файл", () => {
  const python = process.platform === "win32" ? "python" : "python3";
  const run = spawnSync(python, ["-I", "-c", MESHY_CHECK, join(DIR, "references", "meshy-3d", "guide.md")], { encoding: "utf8" });
  assert.equal(run.status, 0, run.stderr || String(run.error));
});
