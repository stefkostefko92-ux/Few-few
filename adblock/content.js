// Cosmetic filtering: hide ad containers that survive network blocking.
//
// Four selector sources, merged per page:
//  - the built-in AD_SELECTORS below
//  - the bundled EasyList cosmetic rules (generic ones ship as a static CSS
//    file gated behind html[data-tbab-on]; domain-specific ones arrive from
//    the background per host)
//  - the user's picker/"My filters" selectors
//  - the live filter update (liveConfig)
// Selectors may be plain CSS (incl. native :has()) or procedural, uBlock
// style: :has-text(), :matches-css(), :upward(), :xpath(), :min-text-length()
// and the :remove() action. Procedural ones are evaluated in JS, everything
// is data, nothing is executed.
(function () {
  let enabled = true;
  let cosmeticsOff = false; // per-site "no cosmetic filtering" (network blocking unaffected)
  let allowed = false;       // site is on the allowlist: we do nothing here, on EVERY path
  let smartEnabled = true;
  let customSelectors = [];
  let procSelectors = [];
  let procLegacy = 0; // chains that need the whole page (xpath, plain has-text …)
  let procIncCss = []; // base css of the chains with a procedural :has() — those are judged on added subtrees only
  let unhideSelectors = [];
  let genericHideHost = false; // EasyList $generichide за този хост (и YouTube — виж isYouTube)

  const host = location.hostname.replace(/^www\./, "");
  // Multi-part публични суфикси (co.uk, com.au, ...) — иначе isThirdParty би
  // третирал всички *.co.uk като first-party.
  const MULTI_TLD = /\.(co|com|net|org|gov|ac|edu)\.[a-z]{2}$/;
  const baseHost = host.split(".").slice(MULTI_TLD.test(host) ? -3 : -2).join(".");
  const hostMatches = (d) => host === d || host.endsWith("." + d);

  // Gate for the bundled generic cosmetic CSS. Set optimistically at
  // document_start (ads never flash in); removed a moment later if the
  // extension turns out to be off or the site allowlisted.
  // Not on YouTube: an attribute of ours on <html> is a tell its scripts can read;
  // youtube.css (ungated) covers YouTube's ad surfaces there.
  const isYouTube = /(^|\.)youtube(-nocookie)?\.com$/.test(host);
  // На YouTube и нищо генерично в JS (AD_SELECTORS, unhide маркери, Smart Detection): всяко от тях
  // пише data-tbab-* атрибут и inline style по елементите на страницата — четими от скриптовете ѝ.
  // Рекламите там покриват youtube_ads.css (стил на разширението — няма го в document.styleSheets) и youtube_main.js.
  if (isYouTube) genericHideHost = true;
  const gate = (on) => {
    if (isYouTube) return;
    try {
      if (on) document.documentElement.setAttribute("data-tbab-on", "1");
      else document.documentElement.removeAttribute("data-tbab-on");
    } catch {}
  };
  gate(true);

  function classToken(t) {
    return [`[class^='${t}']`, `[class*=' ${t}']`, `[class*='-${t}']`, `[class*='_${t}']`];
  }
  const AD_SELECTORS = [
    "[id^='google_ads_']",
    "[id^='div-gpt-ad']",
    "[id^='gpt-']",
    "[id*='banner-ad']",
    "[id*='adsense']",
    "[id*='dfp-']",
    // Class names match as the START of a class token (or after "-"/"_"),
    // never as a bare substring: `[class*='ad-container']` also hid
    // thread-container, head-container, download-container, upload-container…
    // on every site (forums, download pages), and `sponsored` hid "unsponsored".
    ...classToken("ad-banner"),
    ...classToken("ad-container"),
    ...classToken("ad-wrapper"),
    ...classToken("ad-slot"),
    ...classToken("ad-unit"),
    ...classToken("ad-placeholder"),
    ...classToken("advertisement"),
    ...classToken("advert-"),
    ...classToken("sponsored"),
    "[class*='-sponsor']",
    "[class*='adsbygoogle']",
    ...classToken("dfp-"),
    ...classToken("gpt-ad"),
    "[class*='outbrain']",
    "[class*='taboola']",
    "[data-ad-slot]",
    "[data-ad-client]",
    "[data-ad-unit]",
    "[data-ad]",
    "[data-google-query-id]",
    "[data-adunit]",
    "ins.adsbygoogle",
    "iframe[src*='doubleclick']",
    "iframe[src*='googlesyndication']",
    "iframe[src*='googleads']",
    "iframe[src*='/ads/']",
    "iframe[src*='adserver']",
    "iframe[src*='adservice']",
    "iframe[src*='amazon-adsystem']",
    "iframe[src*='taboola']",
    "iframe[src*='outbrain']",
    "iframe[id*='google_ads']",
    "iframe[id*='ad_iframe']",
    "iframe[name*='google_ads']",
    "[aria-label='Advertisement']",
    "[aria-label='Ad']",
    ".taboola",
    ".outbrain",
    ".trc_related_container",
    "#taboola-below-article",
    ".OUTBRAIN",
    ".ob-widget",
    ".mgbox",
    ".revcontent",
    ".sponsored-content",
    ".promoted-content",
  ];

  // <proc-engine> (tests/procedural_has.test.mjs loads this block on its own)
  // ---- Procedural selectors (uBlock-style, data-driven) ----
  // Действия (модифицират елемента) — стоят само на края на веригата.
  const ACTION_OPS = new Set(["remove", "style", "remove-attr", "remove-class"]);
  const OPS = "has-text|matches-css|matches-attr|matches-path|matches-media|matches-prop|watch-attr|min-text-length|upward|xpath|remove-attr|remove-class|remove|style";
  const PROC_RE = new RegExp(":(" + OPS + ")\\(");
  const OP_HEAD = new RegExp("^:(" + OPS + ")\\(");

  const HAS_DEPTH = 3; // :has(:has(:has(…))) — deeper is a list we do not trust
  const HAS_LIMIT = 4; // procedural :has() per selector
  let cssProbe = null;
  // A selector the browser's own parser rejects must not become a rule that throws on every pass.
  const cssOk = (css, rel) => {
    try {
      cssProbe = cssProbe || document.createElement("i");
      cssProbe.querySelector((rel === ">" ? ":scope > " : ":scope ") + (css || "*"));
      return true;
    } catch {
      return false;
    }
  };

  // The index just past the `)` that closes the `(` before `from` (quotes, [..] and \x are skipped), or -1.
  function closeParen(raw, from) {
    let depth = 1, q = "", br = 0;
    for (let j = from; j < raw.length; j++) {
      const ch = raw[j];
      if (ch === "\\") { j++; continue; }
      if (q) { if (ch === q) q = ""; continue; }
      if (ch === '"' || ch === "'") q = ch;
      else if (ch === "[") br++;
      else if (ch === "]") br = Math.max(0, br - 1);
      else if (!br && ch === "(") depth++;
      else if (!br && ch === ")" && !--depth) return j + 1;
    }
    return -1;
  }

  // Takes the `:has(<procedural>)` parts out of `raw` (a plain `:has(` stays: the browser runs it).
  // → { rest, inners } | null (not supported) | false (none of those in there).
  function splitHas(raw) {
    let rest = "", i = 0, q = "", br = 0, sawOp = false;
    const inners = [];
    while (i < raw.length) {
      const ch = raw[i];
      if (q) { rest += ch; if (ch === "\\") rest += raw[++i] || ""; else if (ch === q) q = ""; i++; continue; }
      if (ch === '"' || ch === "'") { q = ch; rest += ch; i++; continue; }
      if (ch === "[") br++;
      else if (ch === "]") br = Math.max(0, br - 1);
      if (!br && ch === ",") return inners.length || PROC_RE.test(raw) ? null : false;
      if (!br && ch === ":") {
        const head = OP_HEAD.exec(raw.slice(i)) || (raw.startsWith(":has(", i) ? [":has("] : null);
        if (head) {
          const end = closeParen(raw, i + head[0].length);
          if (end < 0) return null;
          const whole = raw.slice(i, end), inner = raw.slice(i + head[0].length, end - 1);
          if (head[0] !== ":has(" || !PROC_RE.test(inner)) { if (head[0] !== ":has(") sawOp = true; rest += whole; i = end; continue; } // an operator: parseChain reads it
          if (sawOp) return null; // `…:upward(2):has(P)` — the order matters there, and we run the :has() first
          // `A:has(P)B` is `AB` filtered by has(P) — only while B stays in the same compound
          if (end < raw.length && !/[:[.#]/.test(raw[end])) return null;
          if (/[\s>+~]$/.test(rest)) rest += "*"; // `a > :has(P)`
          else if (!rest) return null; // `:has(P)` alone would be every element
          inners.push(inner);
          i = end;
          continue;
        }
      }
      rest += ch;
      i++;
    }
    return inners.length ? { rest, inners } : false;
  }

  // "css:op(arg):op(arg)" -> { css, ops } or null. `inner`: the selector inside a :has() (css may be empty = any descendant).
  function parseChain(raw, inner) {
    const ops = [];
    let css = "";
    let buf = "";
    let i = 0;
    while (i < raw.length) {
      const m = OP_HEAD.exec(raw.slice(i));
      if (!m) {
        buf += raw[i++];
        continue;
      }
      if (!ops.length) css = buf.trim();
      else if (buf.trim()) return null; // css между операторите не поддържаме
      buf = "";
      let depth = 1;
      let j = i + m[0].length;
      let arg = "";
      while (j < raw.length && depth) {
        const ch = raw[j];
        if (ch === "(") depth++;
        else if (ch === ")") {
          depth--;
          if (!depth) break;
        }
        arg += ch;
        j++;
      }
      if (depth) return null; // небалансирани скоби
      const o = { op: m[1], arg: arg.trim() };
      // a descendant's text sits inside its ancestors' text, so the ancestor can be pre-checked — unless the pattern
      // looks at where the text starts/ends or around it (^ $ \b lookarounds)
      if (o.op === "has-text") o.pre = !/[\^$\\]|\(\?<?[=!]/.test(o.arg);
      ops.push(o);
      i = j + 1;
    }
    if (!ops.length) css = buf.trim();
    else if (buf.trim()) return null;
    // Действие (remove/style/remove-attr/remove-class) стои само на края.
    if (ops.slice(0, -1).some((o) => ACTION_OPS.has(o.op))) return null;
    // Изискваме CSS основа (перф), освен когато веригата тръгва от :xpath() (или е вътре в :has(): „всеки наследник“).
    if (!css && !inner && ops.length && ops[0].op !== "xpath") return null;
    return { css, ops };
  }

  // `:has(> sel:has-text(x))` → { rel, p } (rel "" = a descendant, ">" = a child); null when we cannot run it.
  function parseInner(raw, depth) {
    const m = /^\s*([>+~])?\s*([\s\S]*)$/.exec(raw);
    if (m[1] === "+" || m[1] === "~" || !m[2].trim()) return null; // a sibling :has() needs the parent's children — not supported
    const p = parseProcedural(m[2].trim(), depth + 1, true);
    if (!p || p.ops.some((o) => ACTION_OPS.has(o.op) || o.op === "xpath") || /,/.test(p.css) || !cssOk(p.css, m[1] || "")) return null;
    return { rel: m[1] || "", p };
  }

  // "css:op(arg):op(arg)" (+ `:has(css:op(arg))`) -> { css, ops, inc } or null when it's plain CSS.
  // inc: has a procedural :has() — it can be judged on the subtrees the page just added (a legacy chain needs the whole page).
  function parseProcedural(raw, depth = 0, inner = false) {
    if (typeof raw !== "string" || !PROC_RE.test(raw) || depth > HAS_DEPTH) return null;
    const sp = splitHas(raw);
    if (sp === null || (sp && (sp.inners.length > HAS_LIMIT || depth >= HAS_DEPTH))) return null;
    const chain = parseChain(sp ? sp.rest : raw, inner);
    if (!chain) return null;
    if (!sp) return chain.ops.length ? chain : null;
    if (!chain.css && !inner) return null;
    const has = [];
    for (const r of sp.inners) {
      const x = parseInner(r, depth);
      if (!x) return null;
      has.push({ op: "has", arg: r.trim(), inner: x });
    }
    // :has() are filters, so they commute with the other filters; the action (if any) stays last
    return { css: chain.css, ops: has.concat(chain.ops), inc: depth === 0 };
  }

  const reCache = new Map();
  const toRegex = (s) => {
    if (reCache.has(s)) return reCache.get(s);
    const re = toRegexRaw(s);
    if (reCache.size > 300) reCache.clear();
    reCache.set(s, re);
    return re;
  };
  const toRegexRaw = (s) => {
    const m = /^\/(.+)\/(i?)$/.exec(s);
    if (!m) return null;
    // ReDoS guard: капваме дължината И броя квантори (*, +, {n}). Един квантор
    // е линеен; два+ подредени (напр. [a-z]*[a-z]*x) дават полиномиален/
    // катастрофичен backtracking, който замразява таба.
    const q = (m[1].match(/[*+?]|\{\d/g) || []).length;
    // A plain list of words (`/Sponsored|Promoted|…/`, AdGuard's has 40 languages) has no quantifier and is linear:
    // it may be long. Anything with a quantifier keeps the 200-character cap.
    if (m[1].length > (q === 0 ? 2000 : 200) || q > 1) return null;
    if (/\)[*+?{]/.test(m[1])) return null; // any quantified group is ReDoS-prone (nested parens hide from [^)]* scans)
    try {
      return new RegExp(m[1], m[2]);
    } catch {
      return null;
    }
  };
  // Капваме тествания текст, за да ограничим backtracking върху дълъг textContent.
  // 4 000 chars: a single unanchored quantifier is O(n²) on a hostile text.
  const textOf = (el) => (el.textContent || "").slice(0, 4000);

  function xpathAll(expr, ctx) {
    const out = [];
    try {
      const r = document.evaluate(expr, ctx || document, null, XPathResult.ORDERED_NODE_SNAPSHOT_TYPE, null);
      for (let i = 0; i < r.snapshotLength && i < 1000; i++) {
        const n = r.snapshotItem(i);
        if (n && n.nodeType === 1) out.push(n);
      }
    } catch {}
    return out;
  }

  // Work a pass may spend on the inside of :has() (elements looked at), so a huge page costs a bounded slice of a frame.
  // A pass that runs out does not guess: what it did not reach stays visible and the caller is told (procExhausted).
  let procBudget = 0;
  let procExhausted = false;
  const textTest = (arg, text) => { const re = toRegex(arg); return re ? re.test(text) : text.includes(arg); };

  // `:has(inner)` for one element, uBO's way: does anything inside it (a child for `>`) pass the inner chain?
  function hasInner(el, x) {
    if (procBudget <= 0) { procExhausted = true; return false; }
    const f = x.p.ops[0];
    // the ancestor's text contains every descendant's text: one test on it spares walking the subtree of a post that says nothing
    if (f && f.op === "has-text" && f.pre) {
      procBudget--;
      if (!textTest(f.arg, textOf(el))) return false;
    }
    let list;
    try { list = el.querySelectorAll((x.rel === ">" ? ":scope > " : ":scope ") + (x.p.css || "*")); } catch { return false; }
    const n = Math.min(list.length, 400);
    procBudget -= n + 1;
    if (!n) return false;
    return runOps(Array.prototype.slice.call(list, 0, n), x.p.ops, 0).els.length > 0;
  }

  // Изпълнява една процедурна верига; връща { els, remove }. `cands`: elements to judge (a pass over added subtrees).
  function evalProcedural(p, root, cands) {
    let els;
    let start = 0;
    if (cands) {
      els = cands;
    } else if (!p.css && p.ops[0].op === "xpath") {
      els = xpathAll(p.ops[0].arg, root === document ? document : root);
      start = 1;
    } else {
      try {
        els = [...(root || document).querySelectorAll(p.css)];
      } catch {
        return { els: [], action: null };
      }
    }
    if (els.length > 1000) els = els.slice(0, 1000);
    // what a rule already hid needs no second look (and no second budget) — unless the rule acts, not hides
    if (p.inc && !p.ops.some((o) => ACTION_OPS.has(o.op))) els = els.filter((el) => !el.dataset || !el.dataset.tbabHidden);
    return runOps(els, p.ops, start);
  }

  function runOps(els, ops, start) {
    let action = null;
    for (let k = start; k < ops.length && els.length; k++) {
      const { op, arg } = ops[k];
      if (op === "has") {
        els = els.filter((el) => hasInner(el, ops[k].inner));
      } else if (op === "has-text") {
        const re = toRegex(arg);
        els = els.filter((el) => (re ? re.test(textOf(el)) : textOf(el).includes(arg)));
      } else if (op === "matches-attr") {
        // name  |  name="value"  |  name  и стойност могат да са /regex/
        const eq = arg.indexOf("=");
        const nameSpec = (eq === -1 ? arg : arg.slice(0, eq)).trim();
        const valSpec = eq === -1 ? null : arg.slice(eq + 1).trim().replace(/^["']|["']$/g, "");
        const nameRe = toRegex(nameSpec);
        const valRe = valSpec != null ? toRegex(valSpec) : null;
        const nameLc = nameSpec.toLowerCase();
        els = els.filter((el) => {
          const names = el.getAttributeNames ? el.getAttributeNames() : [];
          return names.some((a) => {
            if (nameRe ? !nameRe.test(a) : a !== nameLc) return false;
            if (valSpec == null) return true;
            const v = el.getAttribute(a) || "";
            return valRe ? valRe.test(v) : v === valSpec;
          });
        });
      } else if (op === "matches-path") {
        const re = toRegex(arg);
        const path = location.pathname + location.search;
        if (!(re ? re.test(path) : path.includes(arg))) els = [];
      } else if (op === "matches-media") {
        // :matches-media(query) — пази селекцията само ако media query-то мачва
        // (напр. "(max-width: 600px)"); без DOM обхождане.
        let mm = false;
        try { mm = window.matchMedia(arg).matches; } catch {}
        if (!mm) els = [];
      } else if (op === "matches-prop") {
        // :matches-prop(name=value) — JS свойство (dotted) на елемента; стойността
        // може да е /regex/. Цели рандомизирано DOM състояние. Само четене.
        const eq = arg.indexOf("=");
        const propSpec = (eq === -1 ? arg : arg.slice(0, eq)).trim();
        const valSpec = eq === -1 ? null : arg.slice(eq + 1).trim().replace(/^["']|["']$/g, "");
        const valRe = valSpec != null ? toRegex(valSpec) : null;
        if (!/^[a-zA-Z_$][\w$]*(\.[a-zA-Z_$][\w$]*){0,4}$/.test(propSpec)) return { els: [], action: null };
        const path = propSpec.split(".");
        els = els.filter((el) => {
          let v = el;
          try { for (const seg of path) { if (v == null) return false; v = v[seg]; } } catch { return false; }
          if (valSpec == null) return v !== undefined;
          const s = String(v);
          return valRe ? valRe.test(s) : s === valSpec;
        });
      } else if (op === "watch-attr") {
        // :watch-attr(attrs) — uBO преизчислява веригата при промяна на тези
        // атрибути; нашият MutationObserver и без това се пуска при attribute
        // промени, затова е приет като no-op филтър.
      } else if (op === "min-text-length") {
        const n = parseInt(arg, 10) || 0;
        els = els.filter((el) => el.textContent.length >= n);
      } else if (op === "matches-css") {
        const ci = arg.indexOf(":");
        if (ci < 1) return { els: [], action: null };
        const prop = arg.slice(0, ci).trim();
        const want = arg.slice(ci + 1).trim();
        const re = toRegex(want);
        els = els.filter((el) => {
          let v;
          try {
            v = getComputedStyle(el).getPropertyValue(prop);
          } catch {
            return false;
          }
          return re ? re.test(v) : v.trim() === want;
        });
      } else if (op === "upward") {
        if (/^\d+$/.test(arg)) {
          const n = Math.min(parseInt(arg, 10), 20);
          els = els.map((el) => {
            let cur = el;
            for (let i = 0; i < n && cur; i++) cur = cur.parentElement;
            return cur;
          });
        } else {
          els = els.map((el) => {
            try {
              return el.parentElement ? el.parentElement.closest(arg) : null;
            } catch {
              return null;
            }
          });
        }
        els = [...new Set(els.filter((el) => el && el !== document.documentElement && el !== document.body))];
      } else if (op === "remove") {
        action = { op: "remove" };
      } else if (op === "style" || op === "remove-attr" || op === "remove-class") {
        action = { op, arg };
      } else {
        return { els: [], action: null }; // :xpath() извън първа позиция и т.н.
      }
    }
    return { els, action };
  }

  // </proc-engine>

  // Прилага CSS декларации от :style(...) на елемент (напр. "display: block !important").
  function applyStyle(el, decl) {
    for (const part of decl.split(";")) {
      const ci = part.indexOf(":");
      if (ci < 1) continue;
      let prop = part.slice(0, ci).trim();
      let val = part.slice(ci + 1).trim();
      let prio = "";
      if (/!important$/i.test(val)) { val = val.replace(/!important$/i, "").trim(); prio = "important"; }
      if (/^[a-z-]+$/i.test(prop)) { try { el.style.setProperty(prop, val, prio); } catch {} }
    }
  }

  // EasyList #@# exceptions за този домейн: маркираме елементите, така hide()
  // ги прескача, а inline display:revert надделява над генеричния CSS файл.
  function applyUnhide() {
    if (isYouTube) return; // нищо генерично не е скрито там → нищо за връщане (и без маркер по #player-ads)
    for (const sel of unhideSelectors) {
      let nodes;
      try {
        nodes = document.querySelectorAll(sel);
      } catch {
        continue;
      }
      for (const el of nodes) {
        if (el.dataset.tbabUnhide) continue;
        el.dataset.tbabUnhide = "1";
        el.style.setProperty("display", "revert", "important");
      }
    }
  }

  function hideEl(el) {
    // Never the whole page: a picker click on empty space selects <body>/<html>
    // (or an id on them), and hiding that blanks the site on every visit.
    if (el === document.documentElement || el === document.body) return;
    if (el.dataset.tbabHidden || el.dataset.tbabUnhide) return;
    el.dataset.tbabHidden = "1";
    el.style.setProperty("display", "none", "important");
  }

  // One querySelectorAll per LIST (one DOM walk) instead of one per selector —
  // hide() runs on DOM changes, and ~40 separate full-document queries per frame
  // were a measurable share of the main thread on busy pages. A list from the
  // filter lists / My filters may hold a selector the browser rejects; then (and
  // only then) that list is queried selector by selector.
  const joinedLists = new WeakMap(); // list → { n, sel } (sel null = query one by one)
  // A selector the parser silently "repairs" (`.a[title="x`, `:has(` without its
  // `)`, a trailing `\`) is valid on its own but, joined, swallows every selector
  // after it — so each one must prove it is self-contained: joined with a probe
  // id it must still match the probe.
  const probe = document.createElement("i");
  probe.id = "tbab-probe";
  const selfContained = (s) => { try { return probe.matches(s + ", #tbab-probe"); } catch { return false; } };
  function listEntry(list) {
    let j = joinedLists.get(list);
    if (!j || j.n !== list.length) {
      j = { n: list.length, sel: list.every(selfContained) ? list.join(", ") : null };
      joinedLists.set(list, j);
    }
    return j;
  }
  function listSel(list) {
    return listEntry(list).sel;
  }
  // Rules can match an ANCESTOR of what the page just added: `:has()` (EasyList has
  // ~800), a class put on an existing ad slot before its content arrives,
  // `[data-google-query-id]` set on the container. 5.0.4 caught those with a
  // whole-document pass per change; one closest() walk up from each added node
  // does the same for a fraction of the cost.
  function hideAncestors(n, list) {
    const sel = listSel(list);
    const walk = (one) => {
      try {
        for (let a = n.parentElement && n.parentElement.closest(one); a; a = a.parentElement && a.parentElement.closest(one)) hideEl(a);
      } catch {}
    };
    if (sel !== null) walk(sel);
    else for (const one of list) walk(one);
  }
  function queryList(root, list) {
    if (!list.length) return [];
    const sel = listSel(list);
    if (sel !== null) {
      try { return root.querySelectorAll(sel); } catch {}
    }
    const out = [];
    for (const one of list) {
      try { for (const el of root.querySelectorAll(one)) out.push(el); } catch {}
    }
    return out;
  }
  function matchesList(el, list) {
    if (!list.length) return false;
    const sel = listSel(list);
    if (sel !== null) {
      try { return el.matches(sel); } catch {}
    }
    return list.some((one) => { try { return el.matches(one); } catch { return false; } });
  }

  // Only the subtrees the page just added (a new ad can only be in there). The
  // whole-document hide() stays for start-up, the timed passes and filter
  // changes; procedural and #@# rules need the whole page, so they fall back to it.
  // `attrOnly`: elements whose class/id changed (not added) — the element itself
  // and its ancestors only, never its subtree: a class toggled on a big container
  // every frame must not turn into a whole-subtree query.
  let attrTargets = new WeakSet();
  function hideAdded(nodes, attrOnly = new WeakSet()) {
    if (!enabled || allowed || cosmeticsOff) return;
    if (procLegacy || unhideSelectors.length) return hide();
    for (const n of nodes) {
      if (!n.isConnected) continue;
      for (const list of genericHideHost ? [customSelectors] : [AD_SELECTORS, customSelectors]) {
        if (matchesList(n, list)) hideEl(n);
        if (!attrOnly.has(n)) for (const el of queryList(n, list)) hideEl(el);
        hideAncestors(n, list);
      }
    }
    return procIncCss.length ? hideProcAdded(nodes, attrOnly) : false;
  }

  // The ancestors of `n` that match the list (a post that was there before the "Sponsored" label was added to it).
  function ancestorsOf(n, list, out) {
    const sel = listSel(list);
    const walk = (one) => {
      try { for (let a = n.parentElement && n.parentElement.closest(one); a; a = a.parentElement && a.parentElement.closest(one)) out.add(a); } catch {}
    };
    if (sel !== null) walk(sel);
    else for (const one of list) walk(one);
  }

  // Procedural :has() rules on what the page just added: candidates are the added nodes, what is inside them and the
  // ancestors that match the rule's base css — one joined query for all rules, then each rule judges only its own.
  // Returns true when the work budget ran out (the caller then asks for one throttled whole-page pass).
  function hideProcAdded(nodes, attrOnly) {
    const cand = new Set();
    for (const n of nodes) {
      if (!n.isConnected || n.nodeType !== 1) continue;
      if (matchesList(n, procIncCss)) cand.add(n);
      if (!attrOnly.has(n)) for (const el of queryList(n, procIncCss)) { cand.add(el); if (cand.size >= 600) break; }
      ancestorsOf(n, procIncCss, cand);
      if (cand.size >= 600) break;
    }
    if (!cand.size) return false;
    procBudget = 4000;
    procExhausted = false;
    const all = [...cand];
    for (const p of procSelectors) {
      if (!p.inc) continue;
      const mine = all.filter((el) => { try { return el.matches(p.css); } catch { return false; } });
      if (!mine.length) continue;
      const { els, action } = evalProcedural(p, document, mine);
      applyProc(els, action);
    }
    return procExhausted || cand.size >= 600;
  }

  function hide(root = document) {
    if (!enabled || allowed || cosmeticsOff) return;
    applyUnhide();
    // $generichide (EasyList) for this host: no generic cosmetics at all — the
    // bundled AD_SELECTORS are generic too (Google sign-in, Ads Manager…).
    if (!genericHideHost) for (const el of queryList(root, AD_SELECTORS)) hideEl(el);
    for (const el of queryList(root, customSelectors)) hideEl(el);
    procBudget = 30000;
    procExhausted = false;
    for (const p of procSelectors) {
      const { els, action } = evalProcedural(p, root);
      applyProc(els, action);
    }
  }

  function applyProc(els, action) {
    for (const el of els) {
      if (el === document.documentElement || el === document.body) continue;
      if (!action) {
        hideEl(el);
      } else if (action.op === "remove") {
        if (!el.dataset.tbabUnhide) el.remove();
      } else if (action.op === "style") {
        // No url()/image-set()/attr()/escapes: a cosmetic rule must not beacon.
        if (SA_POLICY.styleOk(action.arg)) applyStyle(el, action.arg);
      } else if (action.op === "remove-attr") {
        // Security-relevant attributes (sandbox, src, href, integrity…) are
        // never stripped, whatever the rule's source (lists, live, My filters).
        const re = toRegex(action.arg);
        for (const a of (el.getAttributeNames ? el.getAttributeNames() : []))
          if ((re ? re.test(a) : a === action.arg.toLowerCase()) && !SA_POLICY.ATTR_DENY.test(a)) { try { el.removeAttribute(a); } catch {} }
      } else if (action.op === "remove-class") {
        const re = toRegex(action.arg);
        for (const c of [...el.classList])
          if (re ? re.test(c) : c === action.arg) el.classList.remove(c);
      }
    }
  }

  // Collapse wrappers left empty after their only (ad) child is hidden.
  function collapseEmpty() {
    if (!enabled || allowed || cosmeticsOff) return;
    document.querySelectorAll("[data-tbab-hidden]").forEach((el) => {
      const p = el.parentElement;
      if (!p || p.children.length !== 1 || p.offsetHeight >= 5) return;
      // Не колабсирай контейнер, който тепърва ще lazy-load-не съдържание.
      if (
        p.hasAttribute("data-lazy") || p.hasAttribute("data-src") ||
        /\blazy\b/i.test(p.className || "") || p.querySelector("[loading='lazy']")
      ) return;
      p.style.setProperty("display", "none", "important");
      p.dataset.tbabCollapsed = "1"; // so taking the rule back can give the wrapper back too
    });
  }

  // Heuristic detection (no filter list). A cross-origin iframe sized to a
  // standard IAB ad slot is almost always an ad, so hide it on sight.
  const IAB_SIZES = [
    [300, 250], [336, 280], [728, 90], [970, 250], [970, 90], [320, 50],
    [320, 100], [160, 600], [300, 600], [468, 60], [234, 60], [250, 250],
    [120, 600], [125, 125], [180, 150], [300, 1050], [980, 120], [216, 36],
  ];
  const nearSize = (w, h) =>
    IAB_SIZES.some(([aw, ah]) => Math.abs(w - aw) <= 2 && Math.abs(h - ah) <= 2);

  // Токени за sticky ad-сигнал. "banner"/"promo" НЕ са тук — те са прекалено
  // чести за легитимни sticky ленти (promo-bar, top-banner, hero-banner) и
  // даваха false positives; истинските ad-ленти носят по-специфичен маркер.
  const AD_TOKENS =
    /(^|[^a-z])(ads?|advert|sponsor|dfp|gpt|taboola|outbrain|adslot|adunit|adsense)([^a-z]|$)/i;

  function isThirdParty(src) {
    try {
      const h = new URL(src, location.href).hostname.replace(/^www\./, "");
      return !!h && h !== host && !h.endsWith("." + baseHost) && baseHost !== h;
    } catch {
      return false;
    }
  }

  function flagHidden(el, reason, r, items) {
    el.dataset.tbabHidden = "1";
    el.style.setProperty("display", "none", "important");
    items.push({ reason, w: Math.round(r.width), h: Math.round(r.height) });
  }

  // ad-sized cross-origin frames (works for any unknown network)
  function scanFrames(items) {
    for (const f of document.querySelectorAll("iframe[src]")) {
      if (f.dataset.tbabHidden) continue;
      const r = f.getBoundingClientRect();
      if (!nearSize(Math.round(r.width), Math.round(r.height))) continue;
      if (!isThirdParty(f.src)) continue;
      let target = f;
      const p = f.parentElement;
      if (p && p.children.length === 1) {
        const pr = p.getBoundingClientRect();
        if (Math.abs(pr.width - r.width) < 6 && Math.abs(pr.height - r.height) < 6) {
          target = p;
          target.dataset.tbabFrameSize = "1";
        }
      }
      flagHidden(target, "Ad-sized cross-origin frame", r, items);
    }
  }

  // edge-anchored sticky/fixed banner bars. only act when there's a real ad
  // signal so we don't touch sticky navbars or headers.
  function adSignal(el) {
    if (AD_TOKENS.test(" " + el.id + " " + el.className + " ")) return true;
    const f = el.querySelector("iframe[src]");
    if (f && isThirdParty(f.src)) return true;
    return false;
  }

  function scanSticky(items) {
    const body = document.body;
    if (!body) return;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    for (const el of body.children) {
      if (el.dataset.tbabHidden || el.tagName === "SCRIPT" || el.tagName === "STYLE")
        continue;
      let pos;
      try {
        pos = getComputedStyle(el).position;
      } catch {
        continue;
      }
      if (pos !== "fixed" && pos !== "sticky") continue;
      const r = el.getBoundingClientRect();
      const wide = r.width >= vw * 0.6;
      const bannerH = r.height >= 24 && r.height <= 260;
      const atEdge = r.top <= 4 || r.bottom >= vh - 4;
      if (wide && bannerH && atEdge && adSignal(el)) {
        flagHidden(el, "Sticky banner ad", r, items);
      }
    }
  }

  function smartScan() {
    if (!enabled || allowed || cosmeticsOff || !smartEnabled || isYouTube) return; // Smart Detection also hides → same per-site switch; never on YouTube
    const items = [];
    scanFrames(items);
    scanSticky(items);
    if (items.length) {
      try {
        chrome.runtime.sendMessage({ type: "smartHit", host, items });
      } catch {}
    }
  }

  // Cosmetic selectors come from the picker (customHidden), the user's
  // "My filters" cosmetic lines, the live filter update (liveConfig) and the
  // bundled EasyList domain-specific rules (via the background).
  let pickerMap = {};
  let userText = "";
  let liveCosmetic = [];
  let bundleCosmetic = [];

  function addSelector(sel) {
    const p = parseProcedural(sel);
    if (p) {
      if (procSelectors.length < 400) {
        procSelectors.push(p);
        if (p.inc) { if (!procIncCss.includes(p.css)) procIncCss.push(p.css); } else procLegacy++;
      }
    } else {
      customSelectors.push(sel);
    }
  }

  function rebuildSelectors() {
    customSelectors = [];
    procSelectors = [];
    procLegacy = 0;
    procIncCss = [];
    for (const sel of bundleCosmetic) addSelector(sel);
    for (const sel of liveCosmetic) addSelector(sel);
    for (const [domain, sels] of Object.entries(pickerMap || {})) {
      if (hostMatches(domain)) for (const sel of sels) addSelector(sel);
    }
    for (let line of (userText || "").split("\n")) {
      line = line.trim();
      const i = line.indexOf("##");
      if (i === -1 || line.startsWith("!")) continue;
      const dom = line.slice(0, i).trim();
      const sel = line.slice(i + 2).trim();
      if (sel && (!dom || hostMatches(dom))) addSelector(sel);
    }
  }

  // YouTube session bypass (background.js ytBypassUntil): the page must be a
  // genuinely clean client, and EasyList's youtube.com cosmetics (ad-slot
  // containers hidden by us) are detectable too — so cosmetics are off on
  // YouTube for the bypass window, exactly like youtube.css gates itself.
  const isYtHost = /(^|\.)youtube(-nocookie)?\.com$/.test(host);
  let noCosmeticsSite = false;
  let ytBypassOn = false;
  // 6.6.0: the bypass is for the clips that would not play (ytBypassClips), or — none named — for all of YouTube
  const loadedHref = String(location.href || "");
  const ytBypassHere = (d) => isYtHost && !!d.ytBypassUntil && d.ytBypassUntil > Date.now() &&
    (!Array.isArray(d.ytBypassClips) || !d.ytBypassClips.length || d.ytBypassClips.some((c) => loadedHref.includes(c)));
  // Switching cosmetics OFF must also reveal what was already hidden — an open
  // YouTube tab that did not trigger the bypass would otherwise keep its
  // manipulated DOM for the whole window while we claim a clean client.
  // (:remove()-d nodes are gone for good; only a reload brings those back.)
  function revealEl(el) {
    el.style.removeProperty("display");
    delete el.dataset.tbabHidden;
    const p = el.parentElement;
    if (p && p.dataset.tbabCollapsed) { p.style.removeProperty("display"); delete p.dataset.tbabCollapsed; }
  }
  function revealHidden() {
    try {
      document.querySelectorAll("[data-tbab-hidden]").forEach(revealEl);
      document.querySelectorAll("[data-tbab-collapsed]").forEach((p) => { p.style.removeProperty("display"); delete p.dataset.tbabCollapsed; });
    } catch {}
  }
  // A rule taken back (the popup's "Undo", × in Settings, a line deleted from My filters):
  // what only that rule hid comes back at once, no reload; hide() then re-hides whatever
  // another rule still covers.
  function revealGone(before) {
    const now = new Set(customSelectors);
    for (const sel of before) {
      if (now.has(sel)) continue;
      try { document.querySelectorAll(sel).forEach((el) => { if (el.dataset.tbabHidden) revealEl(el); }); } catch {}
    }
  }
  const recomputeCosmeticsOff = () => {
    const was = cosmeticsOff;
    cosmeticsOff = noCosmeticsSite || ytBypassOn;
    if (cosmeticsOff && !was) revealHidden();
  };

  chrome.storage?.local.get(
    ["enabled", "allowlist", "customHidden", "userFilters", "features", "liveConfig", "noCosmetics", "ytBypassUntil", "ytBypassClips"],
    (data) => {
      enabled = data.enabled !== false;
      noCosmeticsSite = (data.noCosmetics || []).some(hostMatches);
      ytBypassOn = ytBypassHere(data);
      recomputeCosmeticsOff();
      if (cosmeticsOff) gate(false);
      smartEnabled = (data.features || {}).smart !== false;
      allowed = (data.allowlist || []).some(hostMatches);
      pickerMap = data.customHidden || {};
      userText = data.userFilters || "";
      liveCosmetic = (data.liveConfig && data.liveConfig.cosmetic) || [];
      rebuildSelectors();
      if (enabled && !allowed) {
        start();
        // домейн-специфичната EasyList козметика идва от bundle-а per host
        try {
          chrome.runtime.sendMessage({ type: "getCosmetic", host }, (res) => {
            if (!res) return;
            bundleCosmetic = Array.isArray(res.hide) ? res.hide : [];
            unhideSelectors = Array.isArray(res.unhide) ? res.unhide : [];
            // EasyList $generichide за този хост → не прилагай генеричния CSS
            // (иначе скриваме легитимен UI, напр. Google sign-in, Ads Manager).
            genericHideHost = !!res.genericHide || isYouTube;
            if (genericHideHost) gate(false);
            rebuildSelectors();
            hide();
          });
        } catch {}
      } else {
        gate(false); // изключено или allowlisted: маха генеричния CSS гейт
      }
    }
  );

  chrome.storage?.onChanged.addListener((changes) => {
    if (changes.enabled) {
      enabled = changes.enabled.newValue !== false;
      // Пре-проверяваме allowlist-а: включване на защитата не бива да пусне
      // генеричната козметика на allowlist-нат сайт.
      chrome.storage.local.get("allowlist", (d) => {
        allowed = ((d && d.allowlist) || []).some(hostMatches);
        // Гейтът зачита и $generichide хоста, за да не върне генеричния CSS
        // при повторно включване без reload.
        // …и per-site „без козметика" — иначе повторното включване връща
        // генеричния CSS точно на сайта, който потребителят е обявил за счупен.
        gate(enabled && !allowed && !genericHideHost && !cosmeticsOff);
        if (enabled && !allowed) {
          start();
          hide();
        }
      });
    }
    if (changes.noCosmetics || (isYtHost && (changes.ytBypassUntil || changes.ytBypassClips))) {
      if (changes.noCosmetics) noCosmeticsSite = (changes.noCosmetics.newValue || []).some(hostMatches);
      chrome.storage.local.get(["allowlist", "ytBypassUntil", "ytBypassClips"], (d) => {
        ytBypassOn = ytBypassHere(d || {});
        recomputeCosmeticsOff();
        allowed = ((d && d.allowlist) || []).some(hostMatches);
        gate(enabled && !allowed && !genericHideHost && !cosmeticsOff);
        if (enabled && !allowed && !cosmeticsOff) hide();
      });
    }
    if (changes.allowlist) {
      const was = allowed;
      allowed = (changes.allowlist.newValue || []).some(hostMatches);
      gate(enabled && !allowed && !genericHideHost && !cosmeticsOff);
      if (allowed && !was) revealHidden();              // just allowlisted: give the page back
      else if (!allowed && was && enabled) { start(); hide(); }
    }
    if (changes.features) {
      smartEnabled = (changes.features.newValue || {}).smart !== false;
      if (enabled && !allowed && smartEnabled) smartScan();
    }
    if (changes.customHidden || changes.userFilters || changes.liveConfig) {
      if (changes.customHidden) pickerMap = changes.customHidden.newValue || {};
      if (changes.userFilters) userText = changes.userFilters.newValue || "";
      if (changes.liveConfig) liveCosmetic = (changes.liveConfig.newValue && changes.liveConfig.newValue.cosmetic) || [];
      const before = customSelectors;
      rebuildSelectors();
      revealGone(before);
      if (enabled && !allowed) hide();
    }
  });

  let started = false;
  function start() {
    if (started) return; // guard against repeated enable toggles
    started = true;
    hide();
    smartScan();
    collapseEmpty();

    // Coalesce DOM mutations into at most one pass per frame, over the ADDED
    // subtrees only. Text-only churn (a clock, Speedtest's gauge, a live score)
    // used to cost a full-document scan every frame — and on a speed test that
    // main-thread time came straight out of the measured speed. Text matters
    // only to procedural :has-text() rules, so with those it triggers a full pass.
    // Smart Detection (layout reads) runs at most every 500 ms, trailing.
    let scheduled = false;
    let pending = new Set();
    let fullPass = false;
    let smartTimer = 0;
    let lastSmart = 0;
    const smartSoon = () => {
      if (smartTimer) return;
      smartTimer = setTimeout(() => {
        smartTimer = 0;
        lastSmart = Date.now();
        smartScan();
      }, Math.max(0, 500 - (Date.now() - lastSmart)));
    };
    let fullTimer = 0;
    let lastFull = 0;
    const fullSoon = () => {
      if (fullTimer) return;
      const wait = Math.max(0, 250 - (Date.now() - lastFull));
      if (!wait) { lastFull = Date.now(); hide(); return; }
      fullTimer = setTimeout(() => { fullTimer = 0; lastFull = Date.now(); hide(); }, wait);
    };
    new MutationObserver((records) => {
      if (!enabled) return;
      let added = false;
      let textAdded = false; // a text node arrived (a label filled in): only for the :has() rules, and only its parent matters
      for (const r of records) {
        if (r.type === "attributes") {
          // an existing element that just became an ad slot (`el.className = "ad-slot"`)
          const t = r.target;
          if (t.nodeType === 1 && t !== document.documentElement && t !== document.body && !t.dataset.tbabHidden) {
            added = true;
            if (!pending.has(t)) { attrTargets.add(t); if (pending.size < 300) pending.add(t); else fullPass = true; }
          }
          continue;
        }
        for (const n of r.addedNodes) {
          if (n.nodeType !== 1) {
            const t = r.target;
            if (procIncCss.length && n.nodeType === 3 && t.nodeType === 1 && !pending.has(t) && !t.dataset.tbabHidden) {
              textAdded = true;
              attrTargets.add(t); // the parent and its ancestors, never its subtree
              if (pending.size < 300) pending.add(t); else fullPass = true;
            }
            continue;
          }
          added = true;
          attrTargets.delete(n);
          if (pending.size < 300) pending.add(n);
          else fullPass = true; // a big re-render: one whole-page pass is cheaper
        }
      }
      if (!added) {
        if (procLegacy) fullPass = true;
        else if (!textAdded) return;
      }
      if (scheduled) return;
      scheduled = true;
      requestAnimationFrame(() => {
        scheduled = false;
        const nodes = pending;
        const full = fullPass;
        pending = new Set();
        fullPass = false;
        const attrs = attrTargets;
        attrTargets = new WeakSet();
        // procedural / #@# rules need the whole page: at most one full pass per
        // 250 ms (trailing), never one per animation frame on a busy page
        if (full || procLegacy || unhideSelectors.length) fullSoon();
        else if (hideAdded(nodes, attrs)) fullSoon(); // :has() work budget spent: one throttled, budgeted whole-page pass
        smartSoon();
      });
    }).observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ["class", "id"] });

    // A few delayed passes catch lazily injected ads.
    let runs = 0;
    const t = setInterval(() => {
      if (!enabled || runs++ > 10) return clearInterval(t);
      hide();
      smartScan();
      collapseEmpty();
    }, 1000);
  }

  // The popup's "Connections on this page": the other sites this page loaded something
  // from, read from the browser's own Resource Timing list (what loaded, not what we
  // blocked), counted per host. Only for our popup (extension messages) and only the top
  // frame; nothing is stored or sent.
  const baseOf = (h) => h.split(".").slice(MULTI_TLD.test(h) ? -3 : -2).join(".");
  if (window === window.top) {
    chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
      if (!msg || msg.type !== "getConnections") return;
      const counts = new Map();
      let entries = [];
      try { entries = performance.getEntriesByType("resource"); } catch {}
      for (const e of entries) {
        let h = "";
        try {
          const u = new URL(e.name);
          if (u.protocol !== "https:" && u.protocol !== "http:") continue;
          h = u.hostname.toLowerCase();
        } catch { continue; }
        if (!h || baseOf(h) === baseHost) continue; // the site's own hosts are not "other sites"
        counts.set(h, (counts.get(h) || 0) + 1);
      }
      sendResponse({ ok: true, hosts: [...counts].sort((a, b) => b[1] - a[1]).slice(0, 60).map(([h, n]) => ({ host: h, n })) });
    });
  }
})();
