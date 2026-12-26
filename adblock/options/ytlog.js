// 6.5.1 "YouTube events": what happened to YouTube playback lately — the service worker's log (getYtLog: the last
// 50 entries {t, k, n?, r?}, on this device only, never an address or a video id). Technical English lines, like the
// health rows above it; "Copy" puts the same lines on the clipboard for a support message. Uses $, L and UI_LANG
// from options.js (loaded before this file).
(() => {
  const YT_REASON = { stall: "a clip did not start", playback: "playback error again", enforcement: "YouTube's dialog" };
  const num = (e) => (typeof e.n === "number" ? e.n : "?");
  const YT_EVENT_TEXT = {
    retry: () => "clip retried in place (next request shape)",
    "ad-retry": () => "an ad started — the clip was loaded again in place",
    slow: (e) => "clip took " + num(e) + " s to start",
    "reload-stall": () => "clip did not start — page reloaded once",
    "reload-error": () => "playback error (Playback ID) — page reloaded once",
    enforce: () => "YouTube's ad-blocker dialog appeared",
    error: () => "playback error with a Playback ID",
    ad: (e) => "an ad got through — muted, " + num(e) + " s",
    "ad-bypass": (e) => "ad during the bypass — " + num(e) + " s",
    bypass: (e) => "bypass on: ads allowed on YouTube for " + num(e) + " min (" + (YT_REASON[e.r] || "unknown") + ")",
    "bypass-clip": (e) => "bypass on for that one clip, " + num(e) + " min: ads allowed on it, the rest of YouTube stays protected (" + (YT_REASON[e.r] || "unknown") + ")",
    "bypass-end": (e) => (e.r === "user" ? "bypass ended: “Try again now”" : e.r === "useless" ? "bypass ended: the clip does not start without blocking either" : "bypass ended: time is up"),
  };
  let ytLogLines = [];

  function ytWhen(t) {
    try { return new Intl.DateTimeFormat(UI_LANG, { dateStyle: "short", timeStyle: "medium" }).format(t); }
    catch { return new Date(t).toLocaleString(); }
  }

  function renderYtLog() {
    chrome.runtime.sendMessage({ type: "getYtLog" }, (r) => {
      void chrome.runtime.lastError;
      const ul = $("ytLogList");
      ul.textContent = "";
      ytLogLines = [];
      if (r && r.until) ytLogLines.push((r.clip ? "bypass for one clip" : "bypass") + " running until " + ytWhen(r.until) + " (" + (YT_REASON[r.reason] || "unknown") + ")");
      const log = r && Array.isArray(r.log) ? r.log.slice().reverse() : []; // newest first
      for (const e of log) {
        const text = e && typeof e.t === "number" && YT_EVENT_TEXT[e.k] ? YT_EVENT_TEXT[e.k](e) : "";
        if (!text) continue;
        const when = ytWhen(e.t);
        ytLogLines.push(when + "  " + text);
        const li = document.createElement("li");
        const left = document.createElement("div");
        const d = document.createElement("div"); d.className = "domain"; d.textContent = text;
        const s = document.createElement("div"); s.className = "sel"; s.textContent = when;
        left.append(d, s);
        li.append(left);
        ul.appendChild(li);
      }
      if (!ul.children.length) emptyRow(ul, L("opt_ytlog_empty", "Nothing yet."));
      $("ytLogCopy").disabled = !ytLogLines.length;
    });
  }

  $("ytLogCopy").addEventListener("click", async () => {
    const text = "Supreme AdBlock " + chrome.runtime.getManifest().version + " · YouTube events\n" + ytLogLines.join("\n") + "\n";
    try { await navigator.clipboard.writeText(text); } catch { return; }
    $("ytLogHint").textContent = L("rep_copied", "Copied.");
    setTimeout(() => { $("ytLogHint").textContent = ""; }, 1600);
  });
  $("healthRefresh").addEventListener("click", renderYtLog);
  renderYtLog();
})();
