// 6.2.0 „Trackers in search results“: next to each Google / Bing / DuckDuckGo result, how many trackers that
// site loads on an average page (WhoTracks.me monthly data, CC BY 4.0, shipped in rules/site_trackers.json).
// Everything stays on the device: the page's result domains go to OUR service worker, which answers from the
// package; nothing is fetched and nothing leaves the browser. The service worker also decides whether this
// runs at all (protection on, the feature on, not paused, the search site not allowed and not on Basic).
// Isolated world; writes one small labelled <span> after each result link, nothing else.
(function () {
  "use strict";
  const host = location.hostname;
  const ENGINES = [
    // Google: the result link wraps the title <h3>; Google also links through /url?q=…
    { id: "google", host: /(^|\.)google\.[a-z]{2,3}(\.[a-z]{2})?$/, path: /^\/search/, links: '#rso a[href]:has(h3), #search a[href]:has(h3)' },
    // Bing: the title link; Bing links through /ck/a?…&u=a1<base64url>, the <cite> shows the address
    { id: "bing", host: /(^|\.)bing\.com$/, path: /^\/search/, links: "#b_results > li.b_algo h2 > a[href]" },
    { id: "ddg", host: /(^|\.)duckduckgo\.com$/, path: /^\/(html\/?)?$/, links: 'a[data-testid="result-title-a"][href], a.result__a[href]' },
  ];
  const engine = ENGINES.find((e) => e.host.test(host) && e.path.test(location.pathname));
  if (!engine || window.top !== window) return;

  const MARK = "data-sa-trk";
  const MAX = 60;
  let month = "";
  let selector = engine.links;

  const L = (key, subs, fallback) => {
    try { return chrome.i18n.getMessage(key, subs) || fallback; } catch { return fallback; }
  };
  // The real address of a result link (Google's /url?q=…, Bing's /ck/a?…&u=a1<base64url>, or the <cite> under it).
  function targetHost(a) {
    let u;
    try { u = new URL(a.href, location.href); } catch { return ""; }
    try {
      if (/google\./.test(u.hostname) && u.pathname === "/url") u = new URL(u.searchParams.get("q") || u.searchParams.get("url") || "");
      else if (/bing\.com$/.test(u.hostname) && u.pathname.startsWith("/ck/")) {
        const enc = (u.searchParams.get("u") || "").replace(/^a1/, "").replace(/-/g, "+").replace(/_/g, "/");
        u = new URL(atob(enc + "===".slice((enc.length + 3) % 4)));
      }
    } catch {
      const cite = a.closest("li, div") && a.closest("li, div").querySelector("cite");
      const m = cite && /^(?:https?:\/\/)?([^\s/›]+)/i.exec(cite.textContent.trim());
      return m ? m[1].toLowerCase() : "";
    }
    if (!/^https?:$/.test(u.protocol) || u.hostname === host) return "";
    return u.hostname.toLowerCase();
  }
  function tone(n) {
    if (n >= 10) return ["#82071e", "#ffebe9"];
    if (n >= 4) return ["#6f4400", "#fff8c5"];
    return ["#0f5323", "#dafbe1"];
  }
  function badge(n) {
    const s = document.createElement("span");
    const [fg, bg] = tone(n);
    s.textContent = L("searchTrackersBadge", [String(n)], "Trackers: " + n);
    s.title = L("searchTrackersTitle", [month], "Average trackers per page on this site — WhoTracks.me data, " + month);
    s.setAttribute("style", "display:inline-block;margin:0 0 0 8px;padding:1px 7px;border-radius:9px;font:600 12px/18px system-ui,sans-serif;" +
      "vertical-align:middle;white-space:nowrap;color:" + fg + ";background:" + bg + ";text-decoration:none");
    return s;
  }
  // The result links under `roots` (the whole page once, then only what was added), not yet marked.
  function pending(roots) {
    const list = [];
    for (const r of roots) {
      try {
        if (r.matches && r.matches(selector)) list.push(r);
        if (r.querySelectorAll) list.push(...r.querySelectorAll(selector));
      } catch { return []; }
    }
    return list.filter((a, i) => !a.hasAttribute(MARK) && list.indexOf(a) === i).slice(0, MAX);
  }
  let busy = false;
  let added = [];
  function scan(roots) {
    if (busy) { added.push(...roots); return; }
    const links = pending(roots);
    if (!links.length) return;
    const hosts = [];
    const byLink = links.map((a) => { a.setAttribute(MARK, ""); const h = targetHost(a); if (h && !hosts.includes(h)) hosts.push(h); return [a, h]; });
    if (!hosts.length) return;
    busy = true;
    try {
      chrome.runtime.sendMessage({ type: "searchTrackers", hosts }, (res) => {
        busy = false;
        if (chrome.runtime.lastError || !res || !res.ok) { stop(); return; }
        if (added.length && !timer) timer = setTimeout(flush, 400);
        month = res.month || month;
        for (const [a, h] of byLink) {
          const n = h && res.counts ? res.counts[h] : undefined;
          if (typeof n === "number" && n > 0) a.after(badge(n));
        }
      });
    } catch { busy = false; }
  }
  let mo = null, timer = 0;
  function stop() { if (mo) mo.disconnect(); mo = null; added = []; }
  function flush() { timer = 0; const roots = added; added = []; if (roots.length) scan(roots); }
  function start() {
    scan([document]);
    mo = new MutationObserver((records) => {
      for (const r of records) for (const n of r.addedNodes) if (n.nodeType === 1 && n.tagName !== "SPAN") added.push(n);
      if (added.length > 400) added = added.slice(-400);
      if (added.length && !timer) timer = setTimeout(flush, 400);
    });
    mo.observe(document.documentElement, { childList: true, subtree: true });
  }
  // The service worker answers "no" when the feature or protection is off here; live data may update the selector.
  try {
    chrome.runtime.sendMessage({ type: "searchTrackers", hosts: [], engine: engine.id }, (res) => {
      if (chrome.runtime.lastError || !res || !res.ok) return;
      month = res.month || "";
      if (typeof res.selector === "string" && res.selector) selector = res.selector;
      if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start, { once: true });
      else start();
    });
  } catch {}
})();
