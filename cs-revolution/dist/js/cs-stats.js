/* Броим отваряния и контакти на нашия сървър (/api/stats.php): без бисквитка, без запис в браузъра,
   без идентификатор. Do Not Track и Global Privacy Control спират броенето още тук. */
(function () {
  var n = navigator;
  if (n.doNotTrack === "1" || n.globalPrivacyControl) return;
  function send(type, from) {
    try {
      var body = JSON.stringify({ t: type, p: location.pathname, r: from || "" });
      if (!n.sendBeacon || !n.sendBeacon("/api/stats.php", body)) {
        fetch("/api/stats.php", { method: "POST", body: body, keepalive: true }).catch(function () {});
      }
    } catch (e) {}
  }
  // само името на препращащия сайт, никога адреса; презареждане и „назад“ не са ново посещение
  var from = "", nav = window.performance && performance.getEntriesByType && performance.getEntriesByType("navigation")[0];
  try { from = nav && nav.type !== "navigate" ? location.hostname : document.referrer ? new URL(document.referrer).hostname : ""; } catch (e) {}
  send("view", from);
  document.addEventListener("click", function (e) {
    var a = e.target.closest && e.target.closest("a[href]"), h = a ? a.getAttribute("href") : "";
    if (/^https:\/\/(wa\.me|api\.whatsapp\.com)\//.test(h)) send("whatsapp");
    else if (/^tel:/.test(h)) send("phone");
    else if (/^mailto:/.test(h)) send("email");
  }, true);
  // формата на началната страница вика csTrack("generate_lead") след успешно изпращане
  window.csTrack = function (name) { if (name === "generate_lead") send("form"); };
})();
