// Stand-in for google-analytics.com/analytics.js|ga.js and googletagmanager.com/gtag/js|gtm.js (rules/surrogates.json).
// Nothing is sent anywhere. The page keeps working: every callback the page waits for runs —
// analytics.js `hitCallback`, gtag's `event_callback` (e.g. the Google Ads conversion snippet that only navigates in
// its callback) and GTM's `eventCallback` — and the anti-flicker snippet's `dataLayer.hide.end()` is called, so a page
// hidden until GTM loads is shown at once. No `google_tag_manager`/`google_tag_data` globals (as in uBO's stand-ins):
// pages and tests read those as "the real script ran". Loaded twice (gtag + gtm on one page) it still answers each
// callback once, and it never replaces a `ga` that is already a working tracker.
(function () {
  "use strict";
  var w = window;
  var noopfn = function () {};
  var run = function (fn) { if (typeof fn === "function") { try { fn(); } catch (e) {} } };
  // analytics.js / ga.js — not over a real (self-hosted) analytics.js or an earlier copy of this stand-in
  if (!(w.ga && w.ga.loaded)) {
    var ga = function () {
      var a = arguments, last = a.length ? a[a.length - 1] : null;
      if (typeof last === "function") run(last);
      else if (last && typeof last === "object") run(last.hitCallback);
    };
    ga.create = function () { return { get: noopfn, set: noopfn, send: noopfn }; };
    ga.getByName = function () { return null; };
    ga.getAll = function () { return []; };
    ga.remove = noopfn; ga.loaded = true;
    var queued = w.ga && Array.isArray(w.ga.q) ? w.ga.q : [];
    ga.q = [];
    try { w.ga = ga; } catch (e) {}
    if (w.ga === ga) queued.forEach(function (args) { try { ga.apply(null, args); } catch (e) {} });
  }
  if (!w._gaq) try { w._gaq = { push: noopfn }; } catch (e) {}
  // gtag.js / gtm.js: the page's own dataLayer (an array) keeps working; only the callbacks are answered — once
  var dl = w.dataLayer;
  if (!dl || typeof dl !== "object" || dl.__saStandin) return;
  try { Object.defineProperty(dl, "__saStandin", { value: true }); } catch (e) {}
  if (dl.hide && typeof dl.hide.end === "function") { run(dl.hide.end); try { dl.hide.end = noopfn; } catch (e) {} }
  var answer = function (item) {
    if (!item || typeof item !== "object") return;
    run(item.eventCallback);
    // gtag() pushes its `arguments`: ["event", name, { event_callback }]
    if (item[0] === "event" && item[2] && typeof item[2] === "object") run(item[2].event_callback);
  };
  if (typeof dl.push === "function") {
    var push = dl.push;
    try {
      dl.push = function () {
        for (var i = 0; i < arguments.length; i++) answer(arguments[i]);
        return push.apply(this, arguments);
      };
    } catch (e) {}
  }
  if (Array.isArray(dl)) dl.slice().forEach(answer);
})();
