// Fallback for any ad that still starts: skip it, fast-forward, mute, and
// handle YouTube's anti-adblock enforcement. Selector lists are seeded with
// bundled defaults and extended by the live filter update (liveConfig.youtube),
// so when YouTube renames its DOM we can fix it server-side without a re-review.
(function () {
  "use strict";

  let enabled = true;
  let adActive = false;
  let prevMuted = false;
  let prevRate = 1;
  let bypassReloaded = false; // this page already asked for a bypass reload
  let bgBypass = false; // the bypass is on for the clip this document was loaded with (or for all of YouTube)
  let attrForced = false; // dialog made visible because a bypass could not be armed
  // sessionStorage is the page's too: the keys (ytps_*) carry no name of ours. Until 6.5.1 they began with tbab_,
  // one Object.keys() away from "this is an ad blocker".
  // Loop guard for the enforcement reload: never two bypass reloads in one tab
  // within this window. The AUTHORITATIVE bypass state is the service worker's
  // ytBypassUntil (storage); sessionStorage only remembers WHEN this tab last
  // reloaded for a bypass. (It used to be a bare "1" with no expiry, so it
  // outlived the 6h bypass: the loader stayed off, the skipper resumed its
  // force-skip on a page that now got ads, YouTube re-detected, and the
  // enforcement path saw "already bypassing" → no reload, dialog hidden by CSS,
  // dead player with no way out. That is the "clips stop loading" report.)
  const RELOAD_GUARD_MS = 90 * 1000;

  // ---- which clip (6.6.0) ----------------------------------------------------
  // The bypass is for the clip that failed, not for every YouTube tab: the service worker takes our scripts and
  // rules off that clip's PAGES (by address), so what counts is the clip the document was loaded with. YouTube
  // then opens the next clip inside the same document — see leftCleanPage().
  const clipOf = (href) => {
    const m = /[?&]v=([\w-]{11})(?:[&#]|$)/.exec(href) || /^https?:\/\/[^/]+\/(?:embed|shorts|live)\/([\w-]{11})(?:[/?&#]|$)/.exec(href);
    return m ? m[1] : "";
  };
  const clipNow = () => { try { return clipOf(String(location.href || "")); } catch { return ""; } };
  const loadedClip = clipNow();
  let bypassUntil = 0, bypassClips = []; // the service worker's state (storage); no clips = all of YouTube
  const bypassed = (clip) => bypassUntil > Date.now() && (!bypassClips.length || bypassClips.includes(clip));
  let loadedClean = false; // this document was loaded under the bypass: nothing of ours is in it
  // Attempts are BOUNDED per bypass window, not just spaced: bypassReloaded is
  // per document and the timestamp is refreshed by every reload, so a time
  // guard alone would reload every 90s for as long as an enforcement node sits
  // in the DOM (review finding: 5 reloads in 400s, each extending the window).
  const BYPASS_WINDOW_MS = 6 * 60 * 60 * 1000; // = background.js YT_BYPASS_MS
  const MAX_BYPASS_RELOADS = 2;                // first strike + ONE second chance
  // 6.2.3: a bypass that comes from a STALL (the weakest signal: a slow network looks the same) lasts only
  // 30 min in the service worker (YT_BYPASS_STALL_MS), so one tab may need several over the 6 h window:
  // its own counter and cap (12 x 30 min = the 6 h). The enforcement dialog and a repeated Playback ID error
  // keep the full window and the cap of two.
  const MAX_STALL_BYPASS_RELOADS = 12;
  const KEY_N = "ytps_n", KEY_STALL_N = "ytps_sn";
  // Both counters and the 90 s are per clip (6.6.0): the next clip that fails is a new story, and waiting out the
  // guard of the last one was 90 s of a dead player.
  const KEY_CLIP = "ytps_c";
  const sameClip = (clip) => { try { return (sessionStorage.getItem(KEY_CLIP) || "") === clip; } catch { return true; } };
  function lastBypassReload() {
    try {
      const v = Number(sessionStorage.getItem("ytps_at") || 0);
      return Number.isFinite(v) ? v : 0;
    } catch { return 0; }
  }
  function bypassReloadCount(now, key = KEY_N) {
    try {
      const at = lastBypassReload();
      if (!at || now - at > BYPASS_WINDOW_MS) return 0; // new window → new counter
      return Number(sessionStorage.getItem(key) || 0) || 0;
    } catch { return 0; }
  }
  // A bypassed (clean-client) page must not keep hiding ad containers — YouTube can
  // detect that too. Since 5.7 the ad-hiding stylesheet (youtube_ads.css) is simply not
  // registered during a bypass (every bypass reloads), so no attribute of ours sits on
  // <html> there. The attribute is left for ONE case: the bypass could not be armed and
  // YouTube's own dialog must be visible (attrForced). Overlay/scroll-lock rules
  // (youtube.css) stay ungated.
  function syncBypassAttr() {
    try {
      if (attrForced) document.documentElement.setAttribute("data-tbab-yt-bypass", "1");
      else document.documentElement.removeAttribute("data-tbab-yt-bypass");
    } catch {}
  }

  // 6.5.1: what happened to playback goes to the local log (Settings → Engine health): a kind and a number,
  // never the address or the error text (it holds the Playback ID). At most MAX_PAGE_EVENTS per page (the service
  // worker has its own budget); an old content script after an extension update has no runtime — never throw.
  const MAX_PAGE_EVENTS = 40;
  let pageEvents = 0;
  function logEvent(k, n) {
    if (pageEvents >= MAX_PAGE_EVENTS) return;
    pageEvents++;
    try {
      chrome.runtime.sendMessage(typeof n === "number" ? { type: "ytEvent", k, n } : { type: "ytEvent", k }, () => void chrome.runtime.lastError);
    } catch {}
  }

  const SKIP_DEFAULT = [
    ".ytp-ad-skip-button",
    ".ytp-ad-skip-button-modern",
    ".ytp-skip-ad-button",
    ".ytp-ad-skip-button-container button",
    ".ytp-ad-overlay-close-button",
    ".ytp-ad-overlay-close-container",
    "button.ytp-ad-skip-button-modern",
    ".ytp-ad-survey-answer-button",
  ];
  // Elements that mean YouTube refused to play because it detected us. Kept
  // specific (a generic error class would fire on deleted/private videos and
  // wrongly disable ad removal); renamed dialogs are handled via the live
  // "enforcement" list from the filter update.
  const ENFORCE_DEFAULT = [
    "ytd-enforcement-message-view-model",
    "ytd-enforcement-message-desktop-renderer",
  ];

  let SKIP = SKIP_DEFAULT.slice();
  let ENFORCE = ENFORCE_DEFAULT.slice();
  let HIDE = [];

  function applyConfig(yt) {
    SKIP = SKIP_DEFAULT.concat(Array.isArray(yt?.skip) ? yt.skip : []);
    ENFORCE = ENFORCE_DEFAULT.concat(Array.isArray(yt?.enforcement) ? yt.enforcement : []);
    HIDE = Array.isArray(yt?.hide) ? yt.hide : [];
  }

  function matchAny(selectors) {
    for (const sel of selectors) {
      try {
        const el = document.querySelector(sel);
        if (el) return el;
      } catch {}
    }
    return null;
  }

  // Player error screen carrying a Playback ID ("An error occurred. Please try
  // again later. (Playback ID: …)") — the shape YouTube uses to refuse playback
  // to detected ad blockers without showing the enforcement dialog. Never
  // during an active bypass: then it is a genuine error, not us.
  // The same screen also follows a transient network/decoder error that YouTube
  // retries by itself, so it only counts once it has been STABLE for a while —
  // a few seconds cost nothing on a dead player, a false positive costs 6h of ads.
  const ERROR_STABLE_MS = 8000;
  let errSeenAt = 0;
  let errLogged = false; // the stable error went to the log (once per page)
  function playbackIdError() {
    if (bgBypass || !clipNow()) return null; // no clip in the address (home, a channel's trailer): nothing to let through
    try {
      const el = document.querySelector(".ytp-error");
      if (!el || !/playback id/i.test(el.textContent || "")) { errSeenAt = 0; return null; }
      const now = Date.now();
      if (!errSeenAt) { errSeenAt = now; return null; }
      if (now - errSeenAt < ERROR_STABLE_MS) return null;
      if (!errLogged) { errLogged = true; logEvent("error"); }
      return el;
    } catch {}
    return null;
  }

  // Ask for a (new or extended) bypass + one reload when: we are not bypassing
  // at all (first strike, or the 6h window expired under an open tab), or we
  // ARE bypassing but this page has not reloaded yet (the clean client still
  // got flagged — one more try with a fresh window). Bounded per window
  // (MAX_BYPASS_RELOADS) and spaced (RELOAD_GUARD_MS); a hidden dialog is
  // never the answer. Returns true when a reload has been initiated.
  function tryBypass(now, reason) {
    const stall = reason === "stall";
    const key = stall ? KEY_STALL_N : KEY_N;
    const clip = clipNow(), same = sameClip(clip);
    const recentlyReloaded = same && now - lastBypassReload() < RELOAD_GUARD_MS;
    const attempts = same || stall ? bypassReloadCount(now, key) : 0;
    if (bypassReloaded || recentlyReloaded || attempts >= (stall ? MAX_STALL_BYPASS_RELOADS : MAX_BYPASS_RELOADS)) return false;
    try {
      sessionStorage.setItem("ytps_at", String(now));
      sessionStorage.setItem(key, String(attempts + 1));
      sessionStorage.setItem(KEY_CLIP, clip);
    } catch { return false; } // cannot persist the guard → never reload (loop risk)
    bypassReloaded = true;
    try {
      // 6.5.1: every request says why ("stall" | "playback" | "enforcement") — the service worker keeps a stall
      // bypass short and the popup names the reason. 6.6.0: and for which clip — it opens only that one, until
      // others fail too
      chrome.runtime.sendMessage({ type: "ytBypass", reason, clip }, (res) => {
        // Reload only once the service worker confirmed the allow-all rule is
        // in place; otherwise the reload would land on a page that is still
        // blocked (a pointless reload).
        if (res && res.ok) { try { location.reload(); } catch {} return; }
        // Could not arm the bypass: make YouTube's own dialog visible so the
        // user is not left with a silently dead player.
        attrForced = true;
        syncBypassAttr();
      });
    } catch { return false; }
    return true;
  }

  // Two strikes, not one (stall and Playback ID error): the first is ONE plain reload — what F5 does, and it
  // clears most of what a refresh clears — and only the same failure again within STAGE2_WINDOW_MS asks for a
  // bypass. `stall` marks the reload for the loader (no request flags) and the bypass for the short window.
  const STAGE2_WINDOW_MS = 3 * 60 * 1000;
  let stage1Reloaded = false; // this document already started its stage-1 reload (it keeps running until it unloads)
  function twoStrikes(now, stall) {
    if (stage1Reloaded) return true;
    let stage1At = 0;
    try { stage1At = Number(sessionStorage.getItem("ytps_s1") || 0) || 0; } catch {}
    if (!stage1At || now - stage1At > STAGE2_WINDOW_MS) {
      try {
        if (stall) sessionStorage.setItem("ytps_nf", "1"); // youtube_loader: next load without request flags
        // youtube_main went through all its request shapes on this clip: the next document need not
        if (spentAt) sessionStorage.setItem("ytps_sp", clipNow() + ":" + now);
        sessionStorage.setItem("ytps_s1", String(now));
      } catch { return false; } // cannot remember the stage → never reload (loop risk)
      try { console.warn(stall ? "Supreme AdBlock: YouTube clip did not start — reloading once" : "Supreme AdBlock: YouTube playback error (Playback ID) — reloading once"); } catch {}
      stage1Reloaded = true;
      logEvent(stall ? "reload-stall" : "reload-error");
      try { location.reload(); } catch {}
      return true;
    }
    try { console.warn(stall ? "Supreme AdBlock: YouTube clip still did not start — reloading it as a clean client (bypass)" : "Supreme AdBlock: YouTube playback error again — reloading as a clean client (bypass)"); } catch {}
    return tryBypass(now, stall ? "stall" : "playback");
  }

  // ---- Stall watchdog -------------------------------------------------------
  // A clip that never starts is the one failure a user cannot live with
  // ("does not play until I disable the extension"). Neither the dialog nor
  // the Playback ID error covers it: the player just buffers forever. When a
  // play has been requested and the media element makes NO progress for
  // STALL_MS, recover in stages, cheapest first, one reload per stage per tab:
  //   1. reload WITHOUT the request flags — the only server-visible difference
  //      between us and a plain client; if that was the cause, ad blocking
  //      (client-side pruning) survives;
  //   2. reload as a clean client (bypass, same bounded path as enforcement).
  // Only a STARTUP stall counts: the clip on this page never advanced at all.
  // Mid-play buffering on a slow network is not ours to fix — and must never
  // cost the user six hours of ads. Live streams are excluded (a waiting live
  // edge looks exactly like a stall). Not while bypassing, not when paused /
  // ended (nothing was asked to play), not offline. Stage 2 fires only if the
  // stall comes back within STAGE2_WINDOW_MS of a stage-1 reload, i.e. when the
  // flag-free client did not help either; a later incident starts at stage 1.
  // 6.6.0: 25 s is for a stall youtube_main cannot judge. When it has tried every request shape it says so
  // ("tbab-yt-spent"): the last answer gets SPENT_MS more, then the stages above.
  const STALL_MS = 25 * 1000;
  const SPENT_MS = 4 * 1000;
  let spentAt = 0;
  let refusedAt = 0; // youtube_main: refused after every try, with YouTube's ad-blocker help page ("tbab-yt-refused")
  let stallSince = 0;
  let lastSeenTime = -1;
  let lastSrc = "";
  let advanced = false; // this clip has played on this page
  // youtube_main (MAIN world) retried the clip in place with the next request shape: the stall clock and the
  // Playback ID clock start again. The reload and the six-hour bypass below are for a clip that still does
  // not start once those retries are over — 6.1.1: the clock used to run through them, and a slow rotation
  // ended in six hours of ads ("after a refresh the 15-second ads start").
  // At most one restart a second and 20 a page: a page script that learned the name cannot hold the clock
  // forever (past the cap the clock simply runs, as before 6.1.1).
  let retryResets = 0, retryResetAt = 0;
  try {
    document.addEventListener("tbab-yt-retry", () => {
      const now = Date.now();
      if (retryResets >= 20 || now - retryResetAt < 1000) return;
      retryResets++; retryResetAt = now;
      stallSince = 0; errSeenAt = 0; spentAt = 0;
      logEvent(adActive ? "ad-retry" : "retry"); // an ad got through and the clip was loaded again, or a stuck/refused one
    }, true);
    document.addEventListener("tbab-yt-spent", () => { if (!spentAt) spentAt = Date.now(); }, true);
    document.addEventListener("tbab-yt-refused", () => { if (!refusedAt) refusedAt = Date.now(); }, true);
  } catch {}
  function isLive(video, player) {
    if (!isFinite(Number(video.duration))) return true;
    try { if (player && player.classList.contains("ytp-live")) return true; } catch {}
    return false;
  }
  // The clip does not start for a clean client either: it was never us. The bypass goes (it would only let ads into
  // whatever is watched next) and this clip is left alone for a while — no reload, no new bypass.
  const NOT_US_MS = 30 * 60 * 1000;
  const KEY_NOT_US = "ytps_nu";
  function notUs(clip) {
    try {
      const [c, at] = String(sessionStorage.getItem(KEY_NOT_US) || "").split(":");
      return !!at && c === clip && Date.now() - Number(at) < NOT_US_MS;
    } catch { return false; }
  }
  function giveUpBypass() {
    const clip = clipNow();
    try { sessionStorage.setItem(KEY_NOT_US, clip + ":" + Date.now()); } catch { return; }
    try { chrome.runtime.sendMessage({ type: "ytBypassFailed", clip }, () => void chrome.runtime.lastError); } catch {}
  }
  function stallWatch(video, player) {
    if (!video) { stallSince = 0; return; }
    const src = String(video.currentSrc || video.src || "");
    if (src !== lastSrc) { lastSrc = src; advanced = false; lastSeenTime = -1; stallSince = 0; spentAt = 0; }
    const t = Number(video.currentTime) || 0;
    const progressing = lastSeenTime >= 0 && t !== lastSeenTime;
    lastSeenTime = t;
    if (progressing && video.paused === false) advanced = true;
    // during a bypass only a document that was loaded clean can say anything about it
    // 6.6.0: a clip page only — a hover preview on the home page that did not load reloaded it, then opened all of YouTube
    const clip = clipNow();
    if (!clip || (bgBypass && !loadedClean) || bypassReloaded || advanced || isLive(video, player) || notUs(clip)) { stallSince = 0; return; }
    const now = Date.now();
    // 6.2.3: a hidden tab (opened in the background) does not play until it is shown — not a stall
    // (youtube_main's own guard ignores hidden tabs the same way)
    let hidden = false;
    try { hidden = document.visibilityState === "hidden"; } catch {}
    if (hidden) { stallSince = 0; return; }
    const wantsPlay = video.paused === false && video.ended !== true;
    const starved = (video.readyState | 0) < 3; // below HAVE_FUTURE_DATA
    let online = true;
    try { online = typeof navigator === "undefined" || navigator.onLine !== false; } catch {}
    if (!wantsPlay || !starved || progressing || !online) { stallSince = 0; return; }
    if (!stallSince) { stallSince = now; return; }
    if (now - stallSince < STALL_MS && !(spentAt && now - spentAt >= SPENT_MS)) return;
    stallSince = 0;
    if (bgBypass) giveUpBypass();
    else twoStrikes(now, true);
  }

  // 6.5.1: a clip that took SLOW_START_S or more to show its first frame goes to the log as "slow" with the
  // seconds, once per clip (address without the hash). Only time while a play was asked for counts: not a paused
  // clip (autoplay off), not a hidden tab (opened in the background). Watch, embed, Shorts and live pages only.
  const SLOW_START_S = 3;
  let slowKey = "", slowSince = 0, slowDone = false, slowLastT = -1;
  function slowWatch(video) {
    let key = "";
    try { key = String(location.href || "").split("#")[0]; } catch {}
    const now = Date.now();
    if (key !== slowKey) { slowKey = key; slowSince = now; slowLastT = -1; slowDone = !/\/(watch|embed\/|shorts\/|live\/)/.test(key); }
    if (slowDone || !video) return;
    let hidden = false;
    try { hidden = document.visibilityState === "hidden"; } catch {}
    const t = Number(video.currentTime) || 0;
    if (hidden || video.paused !== false) { slowSince = now; slowLastT = t; return; }
    const moved = slowLastT >= 0 && t !== slowLastT;
    slowLastT = t;
    if (!moved) return;
    slowDone = true;
    const s = Math.round((now - slowSince) / 1000);
    if (s >= SLOW_START_S) logEvent("slow", s);
  }

  // A document loaded under the bypass has nothing of ours in it, and YouTube opens the next clip inside the same
  // document: without this the tab went on with ads for as long as it stayed open. The next clip that the bypass
  // does not cover (it was for the last one, or its time is over) loads the page once more, protected. And the other
  // way round: back to the clip that is bypassed, in a protected document, where it was already refused once.
  let clipSeen = loadedClip;
  let leaving = false; // reloading for this clip: until the document unloads, nothing here may judge it (a second bypass)
  function leftCleanPage() {
    const clip = clipNow();
    if (!clip || clip === clipSeen) return leaving;
    clipSeen = clip; leaving = false;
    refusedAt = 0; spentAt = 0; // said about the last clip
    const open = bypassed(clip);
    if (loadedClean ? open : !(open && bypassClips.length)) return false;
    leaving = true;
    try { location.reload(); } catch {}
    return true;
  }

  let adStartedAt = 0;  // the muted ad began (log: "ad" with its seconds)
  let bypassAdAt = 0;   // an ad shown during a bypass began — left alone, logged as "ad-bypass"
  let enforceLogged = false;

  function run() {
    if (!enabled) return;
    if (leftCleanPage()) return;

    const player = document.querySelector(".html5-video-player");
    const video = document.querySelector("video.html5-main-video, video");
    // During a session bypass we must NOT force-skip the ad (seek to end /
    // playbackRate 16) — that manipulation is exactly what YouTube detects and
    // would re-trip enforcement. Let ads play; the native "Skip" button below is
    // still clicked (user-equivalent, undetectable). See background.js bypass.
    const adUi = !!player?.classList.contains("ad-showing");
    const showing = !bgBypass && adUi;
    if (bgBypass && adUi) { if (!bypassAdAt) bypassAdAt = Date.now(); }
    else if (bypassAdAt) { logEvent("ad-bypass", Math.round((Date.now() - bypassAdAt) / 1000)); bypassAdAt = 0; }
    slowWatch(video);

    if (showing && video) {
      if (!adActive) {
        adActive = true;
        adStartedAt = Date.now();
        prevMuted = video.muted;
        prevRate = video.playbackRate;
      }
      // An ad that still got through (server-stitched, or before the response
      // rewrite caught it) is MUTED and its native Skip button clicked — nothing
      // more here. No seek on the <video> (with SSAP its duration covers ad + clip:
      // seeking it ends the clip) and NO playbackRate change: an ad "watched" at
      // 16× is one of the signals YouTube counts towards its three strikes. A
      // stitched ad is jumped over by youtube_main through the player's own API
      // (the ad's progress, never the clip's). The ad-state ping that would report
      // the mute is answered locally by youtube_main.
      try {
        video.muted = true;
      } catch {}
    } else if (adActive && video) {
      adActive = false;
      logEvent("ad", Math.round((Date.now() - adStartedAt) / 1000));
      try {
        if (video.playbackRate !== (prevRate || 1)) video.playbackRate = prevRate || 1;
        video.muted = prevMuted;
      } catch {}
    }

    if (!showing) stallWatch(video, player); // an ad being force-skipped is not a stall

    for (const sel of SKIP) {
      let nodes;
      try {
        nodes = document.querySelectorAll(sel);
      } catch {
        continue;
      }
      nodes.forEach((b) => {
        try {
          b.click();
        } catch {}
      });
    }

    // Config-driven hiding of in-page YouTube ad surfaces.
    for (const sel of HIDE) {
      let nodes;
      try {
        nodes = document.querySelectorAll(sel);
      } catch {
        continue;
      }
      nodes.forEach((el) => el.style.setProperty("display", "none", "important"));
    }

    const dismiss = document.querySelector("tp-yt-paper-button#dismiss-button");
    if (dismiss) {
      try {
        dismiss.click();
      } catch {}
    }

    // Enforcement / black screen: YouTube hard-blocked playback because it
    // detected us. A content script can't disable declarativeNetRequest, so we
    // ask the service worker to turn the YouTube ruleset OFF for the session,
    // THEN reload — only then is the reload a genuinely clean client and the
    // clip plays (with ads, which auto-skip still fast-forwards). Reload only
    // when we can persist the bypass, so a blocked sessionStorage can't loop.
    // Two shapes of "YouTube refused to play because it detected us": the
    // enforcement dialog, and (since 2026) a bare player error with a Playback
    // ID and no dialog at all. Deleted/private videos say "Video unavailable"
    // without a Playback ID, so that text is the discriminator.
    // 6.6.0: and a refusal youtube_main could not get past — UNPLAYABLE with YouTube's page about ad blockers.
    const dialog = matchAny(ENFORCE) || (refusedAt && !bgBypass);
    if (dialog && !enforceLogged) { enforceLogged = true; logEvent("enforce"); }
    const enf = dialog || playbackIdError();
    if (enf) {
      // the dialog says it outright → bypass; a bare Playback ID error may be transient → one reload first (6.2.3)
      // (a clip that a clean client could not start either: no more attempts, YouTube's own words stay on screen)
      if (!notUs(clipNow()) && (dialog ? tryBypass(Date.now(), "enforcement") : twoStrikes(Date.now(), false))) return;

      // Already reloaded for this (or a very recent) strike: don't reload again.
      // Don't touch the dialog/player (that leaves a dead player); only clear a
      // leftover overlay/scroll-lock so the page is usable, and keep the dialog
      // visible so the user can act on it.
      attrForced = true;
      syncBypassAttr();
      document.querySelectorAll("tp-yt-iron-overlay-backdrop").forEach((b) => {
        try {
          b.remove();
        } catch {}
      });
      const html = document.documentElement;
      const body = document.body;
      html.style.removeProperty("overflow");
      if (body) {
        body.style.removeProperty("overflow");
        body.removeAttribute("scroll-locked");
      }
    }
  }

  function start() {
    run();
    new MutationObserver(run).observe(document.documentElement, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["class"],
    });
    setInterval(run, 1000); // safety net only — the MutationObserver above reacts to class/DOM changes immediately
  }

  const host = location.hostname.replace(/^www\./, "");
  const hostMatches = (d) => host === d || host.endsWith("." + d);

  chrome.storage?.local.get(["enabled", "features", "allowlist", "liveConfig", "ytBypassUntil", "ytBypassClips"], (data) => {
    enabled = data.enabled !== false;
    const ytOn = (data.features || {}).youtube !== false;
    const allowed = (data.allowlist || []).some(hostMatches);
    bypassUntil = Number(data.ytBypassUntil) || 0;
    bypassClips = Array.isArray(data.ytBypassClips) ? data.ytBypassClips : [];
    bgBypass = loadedClean = bypassed(loadedClip);
    syncBypassAttr();
    applyConfig(data.liveConfig && data.liveConfig.youtube);
    // Run even when bypassing, but hands-off on the player: during a bypass
    // run() skips the detectable fast-forward (see `showing` gate) and only
    // clicks the native Skip button + clears enforcement overlays.
    if (enabled && ytOn && !allowed) start();
  });

  chrome.storage?.onChanged.addListener((c) => {
    if (c.enabled) enabled = c.enabled.newValue !== false;
    if (c.liveConfig) applyConfig(c.liveConfig.newValue && c.liveConfig.newValue.youtube);
    if (c.ytBypassUntil || c.ytBypassClips) {
      if (c.ytBypassUntil) bypassUntil = Number(c.ytBypassUntil.newValue) || 0;
      if (c.ytBypassClips) bypassClips = Array.isArray(c.ytBypassClips.newValue) ? c.ytBypassClips.newValue : [];
      const was = bgBypass;
      bgBypass = bypassed(loadedClip);
      // over ("Try again now", or its time): if this clip is refused again, that is a new story, not a reload loop
      if (was && !bgBypass) try { sessionStorage.removeItem("ytps_at"); sessionStorage.removeItem(KEY_N); } catch {}
      syncBypassAttr();
    }
  });
})();
