/* Общото за всяка страница: меню, език, форма за контакт, service worker. Без зависимости. */
(function () {
  var d = document, root = d.documentElement, nav = d.querySelector("nav.nav");

  if (nav) {
    // менюто става плътно, щом страницата тръгне
    var solid = function () { nav.classList.toggle("solid", scrollY > (d.body.classList.contains("home") ? innerHeight * .45 : 24)); };
    addEventListener("scroll", solid, { passive: true }); solid();

    // телефон и таблет (≤900px): бутон; Escape и връзка вътре го затварят
    var box = nav.querySelector(".nav-m"), b = d.createElement("button");
    b.type = "button"; b.className = "nav-toggle"; b.innerHTML = "<span></span><span></span><span></span>";
    b.setAttribute("aria-controls", box.id);
    var set = function (o) {
      nav.classList.toggle("open", o); b.setAttribute("aria-expanded", String(o));
      b.setAttribute("aria-label", nav.getAttribute(o ? "data-close" : "data-open")); d.body.style.overflow = o ? "hidden" : "";
    };
    set(false); nav.insertBefore(b, box);
    b.addEventListener("click", function () { set(!nav.classList.contains("open")); });
    box.addEventListener("click", function (e) { if (e.target.closest("a")) set(false); });
    d.addEventListener("keydown", function (e) { if (e.key === "Escape" && nav.classList.contains("open")) { set(false); b.focus(); } });
    matchMedia("(min-width:901px)").addEventListener("change", function (m) { if (m.matches) set(false); });
  }

  // изборът на език се помни: „/“ го чете при следващо идване отвън
  d.addEventListener("click", function (e) {
    var a = e.target.closest && e.target.closest("a[hreflang]");
    if (a) try { localStorage.setItem("cs_lang", a.getAttribute("hreflang")); } catch (x) {}
  });

  var f = d.getElementById("form");
  if (f) {
    var msg = f.querySelector(".msg"), send = f.querySelector("button[type=submit]"), label = send.textContent, started = false;
    var say = function (t, bad) { msg.textContent = t; msg.classList.toggle("err", !!bad); msg.hidden = false; };
    var track = function (n, p) { if (window.csTrack) window.csTrack(n, p); };
    f.addEventListener("focusin", function () { if (!started) { started = true; track("form_start", { form: "contact" }); } });
    f.addEventListener("submit", function (e) {
      e.preventDefault();
      if (send.disabled) return;
      var v = {}, bad = null;
      ["name", "email", "phone", "message", "company", "country", "solution", "budget"].forEach(function (k) {
        var el = f.elements[k], x = el.value.trim(); v[k] = el.value;
        var wrong = el.required && (!x || (k === "email" && !el.checkValidity()));
        if (wrong) { el.setAttribute("aria-invalid", "true"); bad = bad || el; } else el.removeAttribute("aria-invalid");
      });
      if (bad) { say(msg.getAttribute("data-need"), true); bad.focus(); return; }
      v.lang = f.getAttribute("data-lang"); v._gotcha = "";
      send.disabled = true; send.textContent = send.getAttribute("data-busy");
      fetch("/api/contact.php", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(v) })
        .then(function (r) { return r.json(); })
        .then(function (r) {
          if (!r.ok) throw 0;
          track("generate_lead", { form: "contact", solution: v.solution, budget: v.budget, country: v.country, lang: v.lang });
          f.reset(); say(msg.getAttribute("data-ok"));
        })
        .catch(function () { say(msg.getAttribute("data-err"), true); })
        .then(function () { send.disabled = false; send.textContent = label; });
    });
  }

  if ("serviceWorker" in navigator) addEventListener("load", function () { navigator.serviceWorker.register("/sw.js").catch(function () {}); });
})();
