// Spotify web player (open.spotify.com) in the page (MAIN) world — registered by the service worker as a
// document_start content script (sa-spotify, 6.3), off for an allowed site / a pause / features.spotify: false.
//
// What the player's own code (open.spotifycdn.com/cdn/build/web-player, read 2026-12-01) shows:
//  - music and episodes reach the <audio>/<video> element through MediaSource: `player.src = URL.createObjectURL(ms)`
//    (a blob: — the network only sees XHR/fetch segments);
//  - an advertisement is a different kind of content — AdManifestContent / URLContent with
//    `getLoadingApproach() = {approach: "src"}`: the ad file is the element's own `src`, a plain https URL;
//  - the item that plays is `{type: "ad", uri: "spotify:ad:…", metadata: {is_advertisement: "true", ad_id}}`, and the
//    player bar then draws the advertiser link `[data-testid="context-item-info-ad-title"]` (+ `…-ad-subtitle`,
//    and `ad-countdown-timer` for a break). Class names are hashed: only data-testid is stable.
// The ad hosts are answered by the network rules (rules/spotify_rules.json: one second of silence, only for `media`).
// This file is the second line: an ad that still reaches the element from a host those rules do not cover (the audio
// CDNs are left alone on purpose — a legacy MP3 track can come from there) is skipped to its end, or muted when it
// cannot be skipped, and ONLY while the player bar says an ad is playing AND the element's source is a plain
// http(s) file. A blob:/MediaSource element (music, episodes, an ad inserted into an episode) is never touched.
// Nothing else is wrapped: not fetch/XHR, not appendChild, no JSON.parse. Our code never stops the player (try/catch).
(function () {
  "use strict";
  try {
    // One switch for the whole second line (the network rules and the CSS do not depend on it).
    const FALLBACK = true;
    const AD_BAR = '[data-testid="context-item-info-ad-title"],[data-testid="context-item-info-ad-subtitle"],[data-testid="ad-countdown-timer"]';
    const MAX_SKIP_S = 65; // audio ads are 15–30 s (some 60); a longer file is muted, never skipped — a song is not lost

    const Media = window.HTMLMediaElement;
    const proto = Media && Media.prototype;
    const nativePlay = proto && proto.play;
    if (typeof nativePlay !== "function") return;
    const fnToString = Function.prototype.toString;

    const OWN_RE = /(?:chrome|moz)-extension:\/\//;
    const scrub = (e) => {
      try {
        if (e && typeof e === "object" && typeof e.stack === "string" && OWN_RE.test(e.stack)) {
          e.stack = e.stack.split("\n").filter((l) => !OWN_RE.test(l)).join("\n");
        }
      } catch {}
      return e;
    };
    const shadow = new WeakMap();
    try {
      const tsP = new Proxy(fnToString, { apply(t, self, args) {
        let o = self, n = 0;
        while (n++ < 8 && shadow.has(o)) o = shadow.get(o);
        try { return Reflect.apply(t, o, args); } catch (e) { throw scrub(e); }
      } });
      shadow.set(tsP, fnToString);
      Function.prototype.toString = tsP;
    } catch {}

    const seen = new WeakSet();   // elements we listen on
    const mutedBy = new WeakMap(); // element → its `muted` before we changed it
    const skipped = new WeakMap(); // element → the source we already skipped

    // a plain file: http(s) source and no MediaSource / MediaStream
    const fileSrc = (el) => {
      let s = "";
      try { s = el.srcObject ? "" : String(el.currentSrc || el.src || ""); } catch {}
      return /^https?:\/\//i.test(s) ? s : "";
    };
    const adBar = () => { try { return document.querySelector(AD_BAR) !== null; } catch { return false; } };
    const release = (el) => {
      if (!mutedBy.has(el)) return;
      const was = mutedBy.get(el);
      mutedBy.delete(el);
      try { if (!was) el.muted = false; } catch {}
    };
    function check(el) {
      try {
        if (!FALLBACK) return;
        const src = fileSrc(el);
        if (!src) { release(el); return; }           // music / episodes (blob:) or nothing: not ours
        if (!adBar()) { release(el); return; }       // no ad announced (any more): not an ad — give the sound back
        if (skipped.get(el) === src) return;
        const d = el.duration;
        if (typeof d === "number" && isFinite(d) && d > 0 && d <= MAX_SKIP_S) {
          skipped.set(el, src);
          el.currentTime = d;                        // 'ended' follows, the player goes on to the next item
        } else if (!mutedBy.has(el)) {
          mutedBy.set(el, !!el.muted);               // unknown length: silence it until the source changes
          el.muted = true;
        }
      } catch {}
    }
    function watch(el) {
      if (seen.has(el)) return;
      seen.add(el);
      for (const ev of ["playing", "loadedmetadata", "durationchange", "timeupdate", "loadstart", "emptied"]) {
        try { el.addEventListener(ev, () => check(el), { passive: true }); } catch {}
      }
    }

    const play = new Proxy(nativePlay, {
      apply(t, self, args) {
        try { if (self instanceof Media) { watch(self); check(self); } } catch {}
        try { return Reflect.apply(t, self, args); } catch (e) { throw scrub(e); }
      },
    });
    shadow.set(play, nativePlay);
    proto.play = play;
  } catch {}
})();
