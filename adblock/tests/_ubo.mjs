// Помощник за тестовете: uBO данните от пакета (scriptlets/ubo_index.json + scriptlets/ubo/dNN.js, 6.5).
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ROOT } from "./_harness.mjs";
import { decodeUboKey, tldOf } from "../tools/ubo_data.mjs";

const unesc = (s) => s.replace(/\\u0028/g, "(").replace(/\\u0020/g, " ");

export function readShippedUbo(root = ROOT) {
  const index = JSON.parse(readFileSync(join(root, "scriptlets", "ubo_index.json"), "utf8"));
  const groups = index.map((g) => {
    const src = readFileSync(join(root, g.file), "utf8");
    const data = JSON.parse(unesc(src.match(/value: (\{.*\}), configurable/s)[1]));
    const hosts = data.b.flatMap((b) => b.split("\n").filter(Boolean).map((l) => l.split("\t")[0]));
    return { file: g.file, tlds: g.tlds, src, data, hosts };
  });
  const byTld = new Map();
  for (const g of groups) for (const t of g.tlds) byTld.set(t, g);
  // the file a page on `host` gets (its TLD's registration), or null
  const groupOf = (host) => byTld.get(tldOf(host)) || null;
  const lookup = (host) => { const g = groupOf(host); return g ? decodeUboKey(g.data, host) : null; };
  return { index, groups, groupOf, lookup };
}
