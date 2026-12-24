// uBO scriptlet data by top-level domain (6.5): scriptlets/ubo/dNN.js + scriptlets/ubo_index.json.
//
// Until 6.4 the uBO directives were 64 chunks, each registered on its own hosts — 16 817
// `*://*.host/*` patterns that Chrome copies into every renderer (~9 MB per page process,
// measured with tools/perf_memory.mjs). Now each file is registered on its top-level domains
// (`*://*.de/*`), and the engine (scriptlets/ubo_engine.js, uboLookup in scriptlets/engine.js) looks
// up only this page's host chain in it. The data is plain strings — no per-site objects are built for
// other sites:
//
//   b: 256 buckets (FNV-1a of the host & 255): "\nhost\tref,ref,…\nhost\t…\n"
//   d: the unique directives, 32 per string: "name\targ\targ…\nname\t…"
//      (a ref is the directive's index in base 36; the most used directives get the lowest)
//
// Used by tools/build_scriptlets.mjs and the tests (encode, and a reference decode).

export const UBO_BUCKETS = 256;
export const UBO_GROUP = 32;

export function uboBucket(key) {
  let x = 2166136261;
  for (let i = 0; i < key.length; i++) x = Math.imul(x ^ key.charCodeAt(i), 16777619) >>> 0;
  return x & (UBO_BUCKETS - 1);
}

// map: { host: [[name, ...args] | ["#@", name, ...args]] } → { b, d }. Throws on a field the
// format cannot carry (a tab or newline) instead of shipping a directive that splits wrong.
export function encodeUboData(map) {
  const hosts = Object.keys(map).sort();
  const uses = new Map();
  const first = new Map();
  for (const h of hosts) {
    if (!h || /[\t\n,]/.test(h)) throw new Error(`uBO data: bad host key ${JSON.stringify(h)}`);
    for (const d of map[h]) {
      if (!Array.isArray(d) || !d.length || d.some((f) => typeof f !== "string" || /[\t\n]/.test(f))) {
        throw new Error(`uBO data: directive on ${h} cannot be encoded: ${JSON.stringify(d)}`);
      }
      const line = d.join("\t");
      uses.set(line, (uses.get(line) || 0) + 1);
      if (!first.has(line)) first.set(line, first.size);
    }
  }
  const lines = [...uses.keys()].sort((a, b) => uses.get(b) - uses.get(a) || first.get(a) - first.get(b));
  const id = new Map(lines.map((l, i) => [l, i.toString(36)]));
  const buckets = Array.from({ length: UBO_BUCKETS }, () => []);
  for (const h of hosts) buckets[uboBucket(h)].push(h + "\t" + map[h].map((d) => id.get(d.join("\t"))).join(","));
  const d = [];
  for (let i = 0; i < lines.length; i += UBO_GROUP) d.push(lines.slice(i, i + UBO_GROUP).join("\n"));
  return { b: buckets.map((l) => (l.length ? "\n" + l.join("\n") + "\n" : "")), d };
}

// The data split by top-level domain (6.5): a page reads only the file of its own TLD (`*://*.de/*`), so
// a .de page parses tens of KB instead of every host's data (~7 µs per KB, measured). A TLD bigger than
// `target` gets its own file (.com — no match pattern can split it further); the rest are packed into
// files of up to `target` bytes, largest first. ~320 patterns in all instead of one per host.
// Hosts whose last label is not a name (an IP address) are dropped — `*://*.4/*` matches nothing.
export const UBO_GROUP_TARGET = 64 * 1024;
export const TLD_RE = /^[a-z][a-z0-9-]*$/;
export function tldOf(host) {
  return host.slice(host.lastIndexOf(".") + 1);
}
export function groupUboByTld(map, target = UBO_GROUP_TARGET) {
  const byTld = new Map();
  for (const h of Object.keys(map).sort()) {
    const t = tldOf(h);
    if (!h.includes(".") || !TLD_RE.test(t)) continue;
    if (!byTld.has(t)) byTld.set(t, {});
    byTld.get(t)[h] = map[h];
  }
  const size = (m) => {
    let n = 0;
    const seen = new Set();
    for (const [h, list] of Object.entries(m)) {
      n += h.length + 1;
      for (const d of list) { const l = d.join("\t"); n += 4; if (!seen.has(l)) { seen.add(l); n += l.length + 1; } }
    }
    return n;
  };
  const tlds = [...byTld.keys()].map((t) => ({ t, n: size(byTld.get(t)) })).sort((a, b) => b.n - a.n || (a.t < b.t ? -1 : 1));
  const bins = [];
  for (const { t, n } of tlds) {
    const bin = n >= target ? null : bins.find((b) => !b.alone && b.n + n <= target);
    if (bin) { bin.tlds.push(t); bin.n += n; } else bins.push({ tlds: [t], n, alone: n >= target });
  }
  return bins.map((b) => ({ tlds: b.tlds.sort(), map: Object.assign({}, ...b.tlds.map((t) => byTld.get(t))) }));
}

// Reference decode of one key (tests compare the engine's lookup and the map against it).
export function decodeUboKey(data, key) {
  const s = data.b[uboBucket(key)];
  const at = s.indexOf("\n" + key + "\t");
  if (at < 0) return null;
  const refs = s.slice(at + key.length + 2, s.indexOf("\n", at + 1)).split(",");
  return refs.map((r) => {
    const n = parseInt(r, 36);
    return data.d[Math.floor(n / UBO_GROUP)].split("\n")[n % UBO_GROUP].split("\t");
  });
}
