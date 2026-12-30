// site.js — общото за страниците на хъба: меню, запомненият език, прегледът на устройства и формата.
// Нула зависимости, нищо не върви само. Сцените на началната са в home.js, конфигураторът в quote.js.
document.documentElement.classList.add("js");
(function () {
  var Q = function (s, r) { return [].slice.call((r || document).querySelectorAll(s)); };

  // --- меню: до 900px е бутон (същата граница като на carbonstealth.eu) ---
  var nav = document.querySelector("nav.nav");
  if (nav) {
    var menu = document.getElementById("menu"), b = document.createElement("button"), mq = matchMedia("(max-width:900px)");
    b.type = "button"; b.className = "nav-toggle"; b.setAttribute("aria-controls", "menu");
    b.innerHTML = "<span></span><span></span><span></span>";
    var set = function (o) {
      nav.classList.toggle("open", o); b.setAttribute("aria-expanded", String(o)); b.setAttribute("aria-label", nav.dataset[o ? "close" : "open"]);
      document.documentElement.style.overflow = o ? "hidden" : "";
    };
    nav.insertBefore(b, menu); set(false);
    b.addEventListener("click", function () { set(!nav.classList.contains("open")); });
    menu.addEventListener("click", function (e) { if (e.target.closest("a")) set(false); });
    addEventListener("keydown", function (e) { if (e.key === "Escape" && nav.classList.contains("open")) { set(false); b.focus(); } });
    nav.addEventListener("focusout", function (e) { if (nav.classList.contains("open") && e.relatedTarget && !nav.contains(e.relatedTarget)) set(false); });
    mq.addEventListener("change", function () { set(false); });
    var solid = function () { nav.classList.toggle("solid", scrollY > 24); };
    addEventListener("scroll", solid, { passive: true }); solid();
  }

  // --- езикът се помни за корена „/“ (root.js) ---
  try { localStorage.setItem("cs-lang", document.documentElement.lang); } catch (e) {}

  // --- преглед на устройства ---
  var modal = document.getElementById("devmodal");
  if (modal) {
    var fr = modal.querySelector(".dev-frame"), ifr = modal.querySelector("iframe"), name = modal.querySelector(".dev-name"), openA = modal.querySelector(".dev-open"), sw = Q(".dev-switch button", modal), close = modal.querySelector(".dev-close"), back = null;
    var size = function (w) { fr.style.setProperty("--w", w + "px"); fr.classList.toggle("phone", w === "390"); sw.forEach(function (x) { var on = x.dataset.w === w; x.classList.toggle("on", on); x.setAttribute("aria-pressed", String(on)); }); };
    var hide = function () { modal.hidden = true; ifr.src = "about:blank"; document.documentElement.style.overflow = ""; if (back) back.focus(); };
    Q("[data-device]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        back = btn; name.textContent = btn.dataset.name; openA.href = btn.dataset.device; ifr.title = btn.dataset.name; ifr.src = btn.dataset.device;
        size("390"); modal.hidden = false; document.documentElement.style.overflow = "hidden"; close.focus();
      });
    });
    sw.forEach(function (x) { x.addEventListener("click", function () { size(x.dataset.w); }); });
    close.addEventListener("click", hide);
    modal.addEventListener("click", function (e) { if (e.target.classList.contains("dev-stage")) hide(); });
    modal.addEventListener("keydown", function (e) {
      if (e.key === "Escape") return hide();
      if (e.key !== "Tab") return;
      var f = Q("button,a[href],iframe", modal), a = f[0], z = f[f.length - 1];
      if (e.shiftKey && document.activeElement === a) { e.preventDefault(); z.focus(); } else if (!e.shiftKey && document.activeElement === z) { e.preventDefault(); a.focus(); }
    });
  }

  // --- формата: JSON към /api/contact, отговорът излиза на място; ?demo=<id> избира демото ---
  var form = document.getElementById("cform");
  if (form) {
    var T = JSON.parse(form.dataset.t), out = form.querySelector(".c-status"), send = form.querySelector("[type=submit]");
    var want = new URLSearchParams(location.search).get("demo"), sel = form.elements.demo;
    if (want && [].some.call(sel.options, function (o) { return o.value === want; })) sel.value = want;
    var say = function (k, err) { out.textContent = T[k]; out.classList.toggle("err", !!err); };
    // телефон: докато формата е на екрана, кръглият бутон за WhatsApp не лежи върху полетата
    if ("IntersectionObserver" in window) new IntersectionObserver(function (en) { document.body.classList.toggle("at-form", en[0].isIntersecting); }).observe(form);
    // грешката стои до самото поле: на телефон съобщението при бутона е извън екрана
    var good = function (e) { return e.checkValidity() && (e.type !== "email" || /\.[^.@\s]+$/.test(e.value.trim())); };
    var flag = function (e, bad) {
      var box = e.parentNode, t = box.querySelector(".bad");
      if (!bad) { e.removeAttribute("aria-invalid"); if (t) t.remove(); return; }
      e.setAttribute("aria-invalid", "true");
      if (!t && e.dataset.bad) { t = document.createElement("span"); t.className = "bad"; t.textContent = e.dataset.bad; box.appendChild(t); }
    };
    var mark = function () { var first = null; Q("input,textarea", form).forEach(function (e) { if (e.name === "website") return; var bad = !good(e); flag(e, bad); if (bad) first = first || e; }); return first; };
    form.addEventListener("input", function (e) { if (e.target.getAttribute("aria-invalid") && good(e.target)) flag(e.target, false); });
    form.addEventListener("submit", function (e) {
      e.preventDefault();
      var bad = mark(); if (bad) { say("invalid", true); bad.focus(); return; }
      var data = {}; new FormData(form).forEach(function (v, k) { data[k] = v; });
      send.disabled = true; say("sending");
      fetch(form.action, { method: "POST", headers: { "content-type": "application/json", accept: "application/json" }, body: JSON.stringify(data) })
        .then(function (r) { if (r.ok) { say("sent"); form.reset(); } else say(r.status === 400 || r.status === 422 ? "invalid" : "error", true); })
        .catch(function () { say("error", true); })
        .then(function () { send.disabled = false; out.scrollIntoView({ block: "nearest" }); });
    });
  }
})();
