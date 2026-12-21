// Test helper (6.5): the site-specific cosmetics of one source, put back together from its parts
// (rules/cosmetic/<src>/<NN>.json, `src` = base for EasyList + EasyPrivacy, otherwise the list id).
import { readFileSync, readdirSync, existsSync } from "node:fs";
import { join } from "node:path";

// → { specific: { key: [sel] }, unhide: { key: [sel] }, genericHide: [key], parts: N, files: [name] }
export function readCosmeticSource(root, src) {
  const dir = join(root, "rules", "cosmetic", src);
  const out = { specific: {}, unhide: {}, genericHide: [], parts: 0, files: [] };
  if (!existsSync(dir)) return out;
  out.files = readdirSync(dir).filter((f) => f.endsWith(".json")).sort();
  out.parts = out.files.length;
  for (const f of out.files) {
    for (const [key, e] of Object.entries(JSON.parse(readFileSync(join(dir, f), "utf8")))) {
      if (e.h) out.specific[key] = e.h;
      if (e.u) out.unhide[key] = e.u;
      if (e.g) out.genericHide.push(key);
    }
  }
  out.genericHide.sort();
  return out;
}
