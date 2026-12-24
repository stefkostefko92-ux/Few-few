// Applies chrome.i18n messages to the extension's own pages (popup/options).
// Markup opts in with data-i18n="key" (textContent), data-i18n-title="key"
// (title attribute), data-i18n-aria-label="key" (accessible name) and
// data-i18n-placeholder="key". Missing messages leave the
// bundled English text untouched, so a half-translated locale never blanks UI.
(function () {
  function t(key, subs) {
    try { return chrome.i18n.getMessage(key, subs) || ""; } catch (e) { return ""; }
  }
  // 6.2.4: the browser we run in, for the few strings that name it (Edge Add-ons 1.1.2: an extension must not
  // name another browser). Brands first (Chromium browsers), then the Firefox user agent; Chrome is the default.
  function browser() {
    try {
      var b = ((navigator.userAgentData && navigator.userAgentData.brands) || []).map(function (x) { return x.brand; }).join("|");
      if (/Edge/.test(b)) return "Microsoft Edge";
      if (/Opera/.test(b)) return "Opera";
      if (/Brave/.test(b)) return "Brave";
      if (/Firefox\//.test(navigator.userAgent || "")) return "Firefox";
    } catch (e) {}
    return "Chrome";
  }
  function apply(root) {
    root.querySelectorAll("[data-i18n]").forEach(function (el) {
      var m = t(el.getAttribute("data-i18n"), el.hasAttribute("data-i18n-browser") ? [browser()] : undefined);
      if (m) el.textContent = m;
    });
    root.querySelectorAll("[data-i18n-title]").forEach(function (el) {
      var m = t(el.getAttribute("data-i18n-title"));
      if (m) el.setAttribute("title", m);
    });
    root.querySelectorAll("[data-i18n-aria-label]").forEach(function (el) {
      var m = t(el.getAttribute("data-i18n-aria-label"));
      if (m) el.setAttribute("aria-label", m);
    });
    root.querySelectorAll("[data-i18n-placeholder]").forEach(function (el) {
      var m = t(el.getAttribute("data-i18n-placeholder"));
      if (m) el.setAttribute("placeholder", m);
    });
    // full tag: slice(0, 2) turned fil into fi (Finnish) and zh-TW into zh
    try { document.documentElement.lang = chrome.i18n.getUILanguage() || "en"; } catch (e) {}
    // Arabic, Hebrew, Persian, Urdu: right-to-left (Chrome's own @@bidi_dir).
    try { document.documentElement.dir = chrome.i18n.getMessage("@@bidi_dir") || "ltr"; } catch (e) {}
  }
  window.saI18n = { t: t, apply: apply, browser: browser };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", function () { apply(document); });
  else apply(document);
})();
