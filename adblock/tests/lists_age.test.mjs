// Гейтът за възраст на вградените листи (tools/lists_age.mjs, вика се от package.sh).
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ROOT, ok, done } from "./_harness.mjs";
import { checkAges } from "../tools/lists_age.mjs";

const blk = (t, d) => `${t}\n  Licence: x\n  Source: https://x\n  Retrieved ${d} · SHA-256 of the text: abc\n`;
const notices = (...b) => "header\n\n" + b.join("\n");
const NOW = Date.parse("2026-12-06T12:00:00Z");

{
  const r = checkAges(notices(blk("EasyList", "2026-11-29"), blk("EasyPrivacy", "2026-11-22")), NOW);
  ok("7 and 14 days old → fresh", r.stale.length === 0 && r.total === 2);
}
{
  const r = checkAges(notices(blk("EasyList", "2026-11-21"), blk("uBlock", "2026-12-06")), NOW);
  ok("15 days old → stale, names the list", r.stale.length === 1 && r.stale[0].title === "EasyList" && r.stale[0].days === 15);
}
{
  const r = checkAges(notices(blk("URLhaus (abuse.ch)", "2026-10-23"), blk("EasyList", "2026-12-06")), NOW);
  ok("URLhaus 44 days → warning, not a failure", r.stale.length === 0 && r.warn.length === 1 && r.warn[0].days === 44);
  const r2 = checkAges(notices(blk("URLhaus (abuse.ch)", "2026-08-01")), NOW);
  ok("URLhaus over 90 days → failure", r2.stale.length === 1);
}
{
  const r = checkAges(notices(blk("EasyList", "not-a-date-2026-13-99")), NOW);
  ok("an unparsable date is not counted as fresh", r.total === 0);
  ok("a block with a bad date (matching the shape) fails", checkAges(notices(blk("EasyList", "2026-13-99")), NOW).stale.length === 1);
}
{
  const dir = mkdtempSync(join(tmpdir(), "sa-age-"));
  const f = join(dir, "N.txt");
  const run = (txt, now) => { writeFileSync(f, txt); return spawnSync(process.execPath, [join(ROOT, "tools", "lists_age.mjs"), f, "--now", now], { encoding: "utf8" }); };
  ok("CLI: fresh → exit 0", run(notices(blk("EasyList", "2026-12-01")), "2026-12-06").status === 0);
  const bad = run(notices(blk("EasyList", "2026-11-01")), "2026-12-06");
  ok("CLI: stale → exit 1 with a message", bad.status === 1 && /STALE EasyList/.test(bad.stderr));
  ok("CLI: no dates at all → exit 1 (never passes by silence)", run("nothing here\n", "2026-12-06").status === 1);
}
{
  // package.sh наистина вика гейта, преди да събере зип-а.
  const sh = readFileSync(join(ROOT, "tools", "package.sh"), "utf8");
  ok("package.sh runs lists_age.mjs before zipping", /lists_age\.mjs/.test(sh) && sh.indexOf("lists_age.mjs") < sh.indexOf("zip -r"));
}
done();
