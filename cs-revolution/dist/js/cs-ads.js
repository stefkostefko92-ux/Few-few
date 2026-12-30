/* Реклами от Google — само в блога и речника и само след „Приеми“. Преди избора и при отказ към Google
   не тръгва нито една заявка. Изборът се пази 6 месеца в браузъра (cs_cookie, cs_cookie_at) и се
   оттегля от Политиката за бисквитки. Кои страници носят този файл: scripts/adsense-inject.py. */
(function () {
  var SRC = "https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=ca-pub-9580994554261732";
  var HALF_YEAR = 183 * 864e5, d = document;
  var T = {
    it: ["In questa sezione possono esserci annunci di Google. Li carichiamo solo se accetti: in quel caso Google e i suoi partner usano cookie per mostrarli, misurarli e personalizzarli. Se rifiuti, leggi tutto senza annunci. Puoi cambiare idea quando vuoi:", "Politica cookie", "/cookie/", "Rifiuta", "Accetta", "Scelta sugli annunci"],
    en: ["This section may carry Google ads. We load them only if you accept: Google and its partners then use cookies to show, measure and personalise them. If you reject, you read everything without ads. You can change your mind at any time:", "Cookie policy", "/en/cookie/", "Reject", "Accept", "Choice about ads"],
    bg: ["В този раздел може да има реклами от Google. Зареждаме ги само ако приемете: тогава Google и партньорите му ползват бисквитки, за да ги показват, измерват и персонализират. Ако откажете, четете всичко без реклами. Можете да размислите по всяко време:", "Политика за бисквитки", "/bg/cookie/", "Откажи", "Приеми", "Избор за рекламите"]
  }[d.documentElement.lang] || null;

  function choice() {
    try {
      var at = Number(localStorage.getItem("cs_cookie_at"));
      return at && Date.now() - at < HALF_YEAR ? localStorage.getItem("cs_cookie") : null;
    } catch (e) { return null; }
  }
  function save(v) {
    try { localStorage.setItem("cs_cookie", v); localStorage.setItem("cs_cookie_at", String(Date.now())); } catch (e) {}
  }
  function load() {
    var s = d.createElement("script");
    s.async = true; s.src = SRC; s.crossOrigin = "anonymous";
    d.head.appendChild(s);
  }

  if (navigator.globalPrivacyControl) return;   // „не“ от браузъра важи и над по-старо „Приеми“
  var c = choice();
  if (c === "accepted") return load();
  if (c === "rejected" || !T) return;

  var css = d.createElement("style");
  css.textContent =
    ".cs-ask{position:fixed;left:0;right:0;bottom:0;z-index:9999;background:#0A0C0E;border-top:1px solid #2B3338;padding:18px max(20px,5vw);display:flex;flex-wrap:wrap;gap:14px 40px;align-items:center;justify-content:space-between}" +
    ".cs-ask p{flex:1 1 320px;max-width:62em;margin:0;font-size:15px;line-height:1.55;color:#C9D1D6}" +
    ".cs-ask a{color:#F4F7F8;text-decoration:underline;text-decoration-color:#00e5ff;text-decoration-thickness:2px;text-underline-offset:4px}" +
    ".cs-ask div{display:flex;gap:10px}" +
    ".cs-ask button{font:inherit;font-size:16px;font-weight:600;min-height:46px;min-width:124px;padding:9px 24px;border:0;border-radius:999px;background:#F4F7F8;color:#0A0C0E;cursor:pointer}" +
    ".cs-ask button:hover{background:#8af4ff}";
  d.head.appendChild(css);

  var bar = d.createElement("section"), p = d.createElement("p"), a = d.createElement("a"), box = d.createElement("div");
  bar.className = "cs-ask"; bar.setAttribute("aria-label", T[5]);
  a.href = T[2]; a.textContent = T[1];
  p.append(T[0] + " ", a);
  function button(text, value) {
    var b = d.createElement("button");
    b.type = "button"; b.textContent = text;
    b.addEventListener("click", function () { save(value); close(); if (value === "accepted") load(); });
    box.appendChild(b);
  }
  button(T[3], "rejected"); button(T[4], "accepted");
  bar.append(p, box); d.body.appendChild(bar);

  // лентата не закрива бутона за WhatsApp, нито края на страницата
  var wa = d.querySelector(".wa-float");
  function room() { var h = bar.isConnected ? bar.offsetHeight : 0; d.body.style.paddingBottom = h ? h + "px" : ""; if (wa) wa.style.bottom = h ? h + 16 + "px" : ""; }
  function close() { bar.remove(); room(); removeEventListener("resize", room); }
  addEventListener("resize", room); room();
})();
