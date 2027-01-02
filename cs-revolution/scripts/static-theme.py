#!/usr/bin/env python3
"""Видът на вътрешните страници (~420 × 3 езика): меню, сцена, светло студио, край и футър.

Генераторите дават съдържание в прост скелет; този скрипт го облича. Скелетът („суров“ вид):
    <nav class="nav">…</nav> <div class="hero-s"><div class="w">…<h1>…</div></div> <div class="w">…</div> <div class="ft">…</div>
Всичко, което темата добавя, е между маркери (<!--cs-head-->, <!--+-->…<!--/+-->, <!--cs-end-->), затова се маха
без остатък. Скриптовете, които пипат съдържанието, искат суровия вид — веригата е в scripts/regen.sh:

    python3 scripts/static-theme.py --off     # съблича
    … генератори и пост-процесори …
    python3 scripts/static-theme.py           # облича (последен; идемпотентен)

Рамката е от scripts/site_shell.py, стилът — public/css/cs-site.css + cs-page.css. Началните не минават оттук
(scripts/generate-home.py)."""
import glob
import json
import os
import re
import struct
import sys
from html import escape, unescape

sys.dont_write_bytecode = True
sys.path.insert(0, "scripts")
import site_shell as X  # noqa: E402

HOME = {"public/index.html", "public/en/index.html", "public/bg/index.html"}
A, B = "<!--+-->", "<!--/+-->"          # начало/край на вмъкнато от темата
add = lambda s: A + s + B if s else ""   # noqa: E731
VOID = {"br", "img", "input", "meta", "link", "hr", "source", "wbr", "col"}

# ── къде каква сцена ─────────────────────────────────────────────────────
SEG = {}  # /<език>/<раздел>/ → ключ
for _l, _names in {
    "it": "servizi soluzioni settori geo servizi-locali blog glossario confronti case-study prezzi portfolio chi-siamo team carriere contatti strumenti test note-legali privacy cookie termini",
    "en": "services solutions industries geo local-services blog glossary comparisons case-studies pricing portfolio about team careers contact tools test legal-notice privacy cookie terms",
    "bg": "uslugi resheniya branshove geo uslugi-lokalni blog rechnik sravneniya keys-studii ceni portfolio za-nas ekip kariera kontakti instrumenti test imprint privacy cookie usloviya",
}.items():
    for _k, _n in zip("services solutions sectors geo local blog glossary compare cases prices portfolio about team careers contact tools test legal legal legal legal".split(), _names.split()):
        SEG[(_l, _n)] = _k
SLAB = {4: "logic", 3: "gear", 2: "lid", 1: "core", 0: "base"}
SVC_FLOOR = {u: f for l in X.U for u, f in zip(X.U[l]["svc"], (2, 2, 4, 4, 2, 2, 0))}
DIR_FLOOR = {X.sol.url(l, d): f for l in X.U for d in X.sol.DIRS for k, f in (("business", 4), ("industrial", 3), ("web", 2), ("ai", 1), ("games", 1)) if d["key"] == k}
SECT_FLOOR = {"produzione-industria": 3, "artigiani-officine": 3, "ecommerce-alimentari": 2, "moda-abbigliamento": 2, "ristoranti": 0, "hotel-turismo": 0,
              "palestre-fitness": 0, "immobiliare": 4, "avvocati": 4, "servizi-professionali": 4, "studi-medici": 0, "scuole-formazione": 4}


def scene(url, lang):
    """(вид на сцената, етаж или None)"""
    parts = [x for x in url.split("/") if x]
    if parts and parts[0] in ("en", "bg"):
        parts = parts[1:]
    if not parts:
        return "plain", None
    k, sub = SEG.get((lang, parts[0]), "legal"), len(parts) > 1
    if k == "services":
        return "room", SVC_FLOOR[url]
    if k == "solutions":
        return ("room", DIR_FLOOR[url]) if sub else ("dev", None)
    if k == "sectors":
        return ("roof", None) if parts[-1] == "ascensori" or not sub else ("room", SECT_FLOOR.get(parts[-1], 4))
    return {"geo": "land", "local": "land", "blog": "loom", "glossary": "loom", "compare": "loom", "cases": "door" if sub else "dev", "prices": "dev", "portfolio": "dev",
            "tools": "dev", "about": "roof", "team": "roof", "careers": "roof", "contact": "form"}.get(k, "plain"), None


def webp_size(path):
    b = open(path, "rb").read(40)
    if b[12:16] == b"VP8X":
        return 1 + int.from_bytes(b[24:27], "little"), 1 + int.from_bytes(b[27:30], "little")
    if b[12:16] == b"VP8L":
        n = struct.unpack("<I", b[21:25])[0]
        return (n & 0x3FFF) + 1, ((n >> 14) & 0x3FFF) + 1
    return struct.unpack("<HH", b[26:30])


def small(name, cls="", alt="", lazy=False):
    w, h = webp_size(f"public/brand/v4/{name}.webp")
    return f'<img{X.at("class", cls)} src="{X.img(name)}" width="{w}" height="{h}" alt="{alt}"{" loading=lazy" if lazy else ""} decoding="async">'


def wide(name, sizes):
    """снимка с втори, малък размер „-s“ — главната сцена, тегли се веднага"""
    w, h = webp_size(f"public/brand/v4/{name}.webp")
    ws = webp_size(f"public/brand/v4/{name}-s.webp")[0]
    return (f'<img class="bg" src="{X.img(name)}" srcset="{X.img(name + "-s")} {ws}w, {X.img(name)} {w}w" sizes="{sizes}" width="{w}" height="{h}" '
            f'alt="" fetchpriority="high" decoding="async">')


def backdrop(kind, floor, shot):
    if kind == "room":
        return ('<div class="sc rm">' + wide(f"floor-{floor}", "(max-width:900px) 100vw, 64vw") + "<i>" + small("cabin")
                + small("slab-" + SLAB[floor], "sl") + "</i></div>")
    if kind == "roof":
        return '<div class="sc">' + wide("roof", "(max-width:900px) 160vw, 78vw") + "</div>"
    if kind == "dev":
        return '<div class="sc dv">' + "".join(small(f"layer-{k}-s", f"l{j}") for j, k in enumerate(("base", "gear", "core", "logic", "lid"))) + "</div>"
    if kind == "door":
        return f'<div class="sc drs">{B}{shot}{A}<i></i><i></i></div>'
    if kind == "loom":
        return '<div class="sc">' + X.picture("loom", "", "(max-width:900px) 160vw, 100vw", eager=True, mobile=True, size=(2880, 1440)) + "</div>"
    if kind == "land":
        return '<div class="sc">' + X.picture("hero", "", "(max-width:900px) 150vw, 100vw", eager=True, mobile=True) + "</div>"
    if kind == "form":
        return '<div class="sc">' + X.picture("macro", "", "(max-width:900px) 200vw, 100vw", eager=True, size=(2880, 1440)) + "</div>"
    return ""


# ── събличане ────────────────────────────────────────────────────────────
OFF = [(re.compile(r"<!--cs-head-->.*?<!--/cs-head-->\n?", re.S), ""),
       (re.compile(r"<!--cs-end-->.*?<!--/cs-end-->", re.S), '<div class="ft"></div>')]
MOVED = re.compile(r"<!--mv-->(.*?)<!--/mv-->", re.S)   # преместено от съдържанието в главата → връща се най-отпред
mv = lambda s: f"<!--mv-->{s}<!--/mv-->"   # noqa: E731


def off(s):
    moved = "".join(MOVED.findall(s))
    s = MOVED.sub("", s)
    for rx, to in OFF:
        s = rx.sub(to, s)
    s = re.sub(re.escape(A) + ".*?" + re.escape(B), "", s, flags=re.S)
    s = re.sub(r'<div class="hero-s [^"]*">', '<div class="hero-s">', s)
    s = s.replace('<nav class="nav lit"', '<nav class="nav"')
    if moved:
        s = re.sub(r'(</div></div><div class="w">)', lambda m: m[1] + moved, s, count=1)
    return s


# ── изчистване на стария вид (генераторите още го носят): стилове, етикети с главни букви, стрелки, номера ──
STYLE = [  # вграден стил → клас
    (r"background:linear-gradient\(135deg,rgba\(0,229,255,0\.1\)", "cta-box"), (r"border-left:3px solid", "step"), (r"padding:14px 32px;background:#00e5ff", "cta"),
    (r"display:flex;flex-wrap:wrap;gap:8px", "chips"), (r"display:inline-block;padding:8px 14px", "chip"), (r"border-bottom:1px solid rgba\(245,245,240,\.06\);padding:20px 0", "post"),
    (r"display:grid;grid-template-columns:repeat\(auto-fit", "rules"), (r"text-align:center;padding:20px;background:#0e0e14", "rule"),
    (r"display:flex;flex-wrap:wrap;gap:10px", "btns"), (r"font:inherit;padding:10px 16px", "btn"),
]
KEEP = {"seo", "geo", "aeo", "erp", "eu", "ue", "ес", "ai", "cms", "api", "gdpr", "it", "en", "bg", "vps", "vat", "iva", "ddс", "ддс", "ssl", "ux", "ui", "wcag", "aa", "pwa", "cdn", "dns", "cta"}
TECH = {"node.js": "Node.js", "typescript": "TypeScript", "postgresql": "PostgreSQL", "sqlite": "SQLite", "next.js": "Next.js", "three.js": "Three.js", "php": "PHP", "html": "HTML",
        "css": "CSS", "js": "JS", "ejs": "EJS", "etl": "ETL", "qr": "QR", "open data": "open data", "responsive": "responsive"}


def caps(t):
    """„CHI SIAMO“ → „Chi siamo“; съкращенията остават. Текст, който не е целият с главни, не се пипа."""
    raw = unescape(t)
    letters = [c for c in raw if c.isalpha()]
    if len(letters) < 5 or not all(c.isupper() for c in letters):
        return t
    if " / " in raw and raw.lower().split(" / ")[0].strip(" ·") in TECH or " / " in raw and "/" in raw[:14] and raw.split(" / ")[0].lower() in ("react", "express"):
        return escape(", ".join(TECH.get(x.lower(), x.capitalize()) for x in raw.replace("·", "").strip().split(" / ")), quote=False) + " "
    words = [w if re.sub(r"\W", "", w).lower() in KEEP else w.lower() for w in raw.split(" ")]
    out = " ".join(words)
    out = out.replace("encrypt", "Encrypt")
    return escape(re.sub(r"^(\W*)([^\W\d_])", lambda m: m[1] + m[2].upper(), out), quote=False)   # „3 LINGUE“ → „3 lingue“


ARROW = re.compile(r"\s*(?:&rarr;|&#8599;|→|↗)\s*(?=</)")


MONTHS = {"it": "gennaio febbraio marzo aprile maggio giugno luglio agosto settembre ottobre novembre dicembre".split(),
          "en": "January February March April May June July August September October November December".split(),
          "bg": "януари февруари март април май юни юли август септември октомври ноември декември".split()}
LANG = re.compile(r'<html[^>]*lang="(it|en|bg)"')


def clean(s):
    lang = (LANG.search(s) or [0, "it"])[1]
    head, body = s.split("<body", 1)
    head = re.sub(r"<style\b[^>]*>.*?</style>\s*", "", head, flags=re.S)
    head = re.sub(r'<link\b[^>]*(?:fonts\.g|/fonts/|cs-bench|rel="?preconnect)[^>]*>\s*', "", head)
    head = re.sub(r'<script id="cs-js-flag">.*?</script>\s*', "", head, flags=re.S)
    body = re.sub(r"<style\b[^>]*>.*?</style>\s*", "", body, flags=re.S)
    body = re.sub(r'<script id="cs-(?:nav-js|cal-js|live-boot|consent-js)"[^>]*>.*?</script>\s*', "", body, flags=re.S)
    body = re.sub(r"<script>if\('serviceWorker' in navigator\).*?</script>\s*", "", body, flags=re.S)
    body = re.sub(r'<a class="wa-float".*?</a>\s*', "", body, flags=re.S)
    parts = re.split(r"(<script\b.*?</script>)", body, flags=re.S)
    for n in range(0, len(parts), 2):
        b = re.sub(r"<svg\b.*?</svg>\s*", "", parts[n], flags=re.S)   # без SVG (правило на репото)

        def restyle(m):
            tag, st = m[0], m[1]
            name = next((c for rx, c in STYLE if re.search(rx, st)), "")
            tag = tag.replace(f' style="{st}"', "")
            if name and "class=" not in tag:
                tag = re.sub(r"^<\w+", lambda k: k[0] + f' class="{name}"', tag)
            return tag
        b = re.sub(r'<\w+[^>]*? style="([^"]*)"[^>]*>', restyle, b)
        b = re.sub(r'<div class="tag">[^<]*</div>|<nav class="bc".*?</nav>\s*', "", b, flags=re.S)
        b = re.sub(r'<span class="k">//[^<]*</span>', "", b)
        b = re.sub(r'(<span class="k">)\d+ · ', r"\1", b)
        b = re.sub(r'(<p class="blog-date">)(\d{4})-(\d\d)-(\d\d)</p>', lambda m: f"{m[1]}{int(m[4])} {MONTHS[lang][int(m[3]) - 1]} {m[2]}</p>", b)
        b = ARROW.sub("", b)
        b = re.sub(r"(<(?:a|h1|h2|h3|span|p|div)\b[^>]*>)([^<]+)(?=<)", lambda m: m[1] + caps(m[2]), b)
        # стъпките: номерът е в реда на списъка, не в текста
        b = re.sub(r'(?:<div class="step"><h3>(?:\d+\.\s*)?.*?</h3><p>.*?</p></div>\s*){2,}',
                   lambda m: '<ol class="flow">' + re.sub(r'<div class="step"><h3>(?:\d+\.\s*)?(.*?)</h3><p>(.*?)</p></div>\s*', r"<li><h3>\1</h3><p>\2</p></li>", m[0], flags=re.S) + "</ol>", b, flags=re.S)
        b = re.sub(r'<ul class="proc">(.*?)</ul>', lambda m: '<ol class="proc">' + re.sub(r"<strong>\d+\.</strong>\s*", "", m[1]) + "</ol>", b, flags=re.S)
        b = re.sub(r"""<p class=['"]price['"]>(?!<b>)(.*?) — (.*?)</p>""", r'<p class="price"><b>\1</b> \2</p>', b)
        b = re.sub(r"(<h2>)\d{3} · ", r"\1", b)
        # „свързани термини“: връзките бяха хапчета без разделител — сега е изречение със запетаи
        b = re.sub(r'((?:Termini correlati|Related terms|Свързани термини):\s*)((?:<a [^>]*>[^<]*</a>\s*,?\s*)+)', lambda m: m[1] + ", ".join(re.findall(r"<a [^>]*>[^<]*</a>", m[2])), b)
        parts[n] = b
    body = "".join(parts)
    # правните страници нямаха меню и глава
    m = re.search(r'<a [^>]*class="bk">.*?</a>\s*<div class="lg">.*?</div>\s*(<h1>.*?</h1>)(.*?)(?=<div class="ft|<script|</body>)', body, re.S)
    if m:
        body = body.replace(m[0], f'<nav class="nav"></nav><div class="hero-s"><div class="w">{m[1]}</div></div><div class="w">{m[2].strip()}</div>')
    # „свързани услуги“ стояха под футъра
    m = re.search(r'<div class="related-svc".*?</div>\s*(?=(?:<script|</body>|<!--))', body, re.S)
    if m and '<div class="ft' in body and body.index(m[0]) > body.index('<div class="ft'):
        body = body.replace(m[0], "", 1).replace('<div class="ft', m[0].strip() + '<div class="ft', 1)
    body = re.sub(r'<div class="ft[^"]*">.*?</div>', "", body, flags=re.S)
    k = [m.start() for m in re.finditer(r"<script\b|</body>", body)]
    # последното видимо съдържание; скриптовете се маскират (в /cookie/ има текст и след скрипт — той не бива да пада под футъра)
    seen = re.sub(r"<script\b.*?</script>", lambda m: " " * len(m[0]), body, flags=re.S)
    after = max([m.end() for m in re.finditer(r"</(?:div|section|p|ul|ol|table)>|<!--/cs-related-->", seen)] or [0])
    cut = next((x for x in k if x >= after), body.index("</body>"))
    return head + "<body" + body[:cut].rstrip() + '<div class="ft"></div>' + body[cut:]


# ── подреждане: всяко <h2> с това под него става ред „заглавие | текст“ ──
def nodes(s):
    """елементите на най-горно ниво: (таг, целият низ)"""
    out, d, st, name = [], 0, 0, ""
    for m in re.finditer(r"<!--.*?-->|<script\b.*?</script>|<(/?)([a-zA-Z][a-zA-Z0-9]*)((?:[^>\"']|\"[^\"]*\"|'[^']*')*)>", s, re.S):
        t = (m[2] or "").lower()
        if not t:   # коментар или скрипт
            if d == 0:
                out += [("#", s[st:m.start()]), ("!", m[0])]
                st = m.end()
            continue
        if d == 0 and not m[1]:
            if s[st:m.start()].strip():
                out.append(("#", s[st:m.start()]))
            st, name = m.start(), t
        if t in VOID:
            if d == 0:
                out.append((t, s[st:m.end()]))
                st = m.end()
            continue
        d += -1 if m[1] else 1
        if d == 0:
            out.append((name, s[st:m.end()]))
            st = m.end()
    assert d == 0, "незатворен елемент"
    if s[st:].strip():
        out.append(("#", s[st:]))
    return out


WIDE = re.compile(r'class="(?:cards|grid|tiers|proofs|cs-grid2?|addons|table-wrap|cities|rules|tool|post)[" ]')
FLAT = re.compile(r'^<(?:article|section|div)(?: id="[^"]*")?(?: data-[a-z]+="[^"]*")?>')   # обвивка без клас → съдържанието ѝ се подрежда заедно с останалото


def lay(html, left=""):
    """HTML на една колона → редове .s; left = какво стои вляво от увода"""
    group, out = [], []

    def flush():
        if not "".join(x for _, x in group).strip():
            group.clear()
            return
        h = group[0][1] if group[0][0] == "h2" else ""
        rest = "".join(x for _, x in (group[1:] if h else group))
        cls = "s"
        if 'class="flow"' in rest:
            cls += " wv"
        elif 'class="work-shot"' in rest and rest.count('class="work-shot"') == 1 and PORT[0]:
            cls += " pj"
        elif WIDE.search(rest):
            cls += " wd"
        elif not h:
            cls += " in"
        lead = h or (add(f'<div class="lf">{LEFT[0]}</div>') if LEFT[0] and not out else "")
        if not h:
            LEFT[0] = LEFT[0] if out else ""
        pic = add('<div class="im">' + X.picture("loom", "", "100vw", size=(2880, 1440)) + "</div>") if "wv" in cls else ""
        out.append(add(f'<section class="{cls}">') + lead + pic + add('<div class="c">') + rest + add("</div></section>"))
        group.clear()

    LEFT = [left]
    todo = nodes(html)
    while todo:
        t, x = todo.pop(0)
        if t in ("article", "section", "div") and FLAT.match(x):
            m = FLAT.match(x)
            inner = x[m.end():x.rindex("</")]
            if "<h2" in inner:
                if m[0].count("="):   # има id/data → пазим самата обвивка
                    flush()
                    out.append(m[0] + lay(inner) + x[x.rindex("</"):])
                else:
                    todo = nodes(inner) + todo
                continue
        if t == "div" and 'class="cta-box"' in x[:40]:
            flush()
            out.append(add('<section class="s bx">') + x + add("</section>"))
            continue
        starts = t == "h2" or (PORT[0] and 'class="work-shot"' in x)
        if starts and not (PORT[0] and t == "h2" and group and 'class="work-shot"' in group[0][1]):
            flush()
        group.append((t, x))
    flush()
    return "".join(out)


PORT = [False]
QUOTE = {"it": "Richiedi un preventivo gratuito", "en": "Request a free quote", "bg": "Заявете безплатна оферта"}


def crumbs(s, lang):
    """видимите трохи = BreadcrumbList от JSON-LD на същата страница"""
    for m in re.finditer(r'<script type="application/ld\+json">(.*?)</script>', s, re.S):
        try:
            d = json.loads(m[1])
        except ValueError:
            continue
        for g in (d if isinstance(d, list) else d.get("@graph", [d])):
            if g.get("@type") == "BreadcrumbList":
                it = sorted(g["itemListElement"], key=lambda x: x["position"])
                h1 = re.search(r"<h1[^>]*>(.*?)</h1>", s, re.S)
                last = re.sub(r" [|] Carbon Stealth.*", "", it[-1]["name"])
                last = "" if h1 and unescape(re.sub("<[^>]+>", "", h1[1])).strip().lower() == last.strip().lower() else f'<span aria-current="page">{escape(last, quote=False)}</span>'
                a = "".join(f'<a href="{(x["item"]["@id"] if isinstance(x["item"], dict) else x["item"]).replace(X.SITE, "") or "/"}">{escape(x["name"], quote=False)}</a>' for x in it[:-1])
                return f'<nav class="bc" aria-label="{X.T[lang]["crumbs"]}">{a}{last}</nav>'
    return ""


def fit(m):
    """<title> над 65 знака се реже в Google: опашката „ | Carbon Stealth“ отпада (името на сайта Google показва отделно)."""
    t = m[1]
    if len(unescape(t)) > 65 and t.endswith(" | Carbon Stealth"):
        t = t[: -len(" | Carbon Stealth")]
    return f"<title>{t}</title>"


def on(path, s):
    lang = (LANG.search(s) or [0, "it"])[1]
    url = "/" + path[len("public/"):].replace("index.html", "")
    kind, floor = scene(url, lang)
    s = re.sub(r"<title>([^<]*)</title>", fit, s, count=1)
    s = re.sub(r"(/(?:work|brand/svc)/[a-z0-9-]+\.webp)(?:\?v=[0-9a-f]{10})?", lambda m: X.v(m[1]), s)   # адресът носи версията (nginx: immutable, 1 г.)
    # таблици, които се плъзгат настрани, трябва да се стигат с клавиатура
    s = re.sub(r'<div class="(ctbl|table-wrap)">', lambda m: f'<div class="{m[1]}" tabindex="0" role="region" aria-label="{X.T[lang]["table"]}">', s)

    m = re.search(r'(<nav class="nav".*?</nav>)\s*<div class="hero-s">(.*?)</div>\s*</div>\s*(?=<div class="w)', s, re.S)
    e = s.index('<div class="ft">')
    assert m and m.end() < e, "няма скелет"
    hero, main = m[2], s[m.end():e]
    shot = ""
    if kind == "door":
        k = re.search(r'<img class="work-shot"[^>]*>', main)
        if k:
            shot, main = mv(k[0]), main.replace(k[0], "", 1)
        else:
            kind = "loom"
    alts = X.alternates(s)
    contact = X.U[lang]["contact"] if kind != "form" else "#form"
    nav = X.nav(lang, url, alts, contact)
    if kind == "dev":
        nav = nav.replace('<nav class="nav"', '<nav class="nav lit"', 1)
    bc = crumbs(s, lang)
    hero = re.sub(r'(<div class="w">)', lambda k: k[1] + add(bc), hero, count=1)
    sect = SEG.get((lang, (url.strip("/").split("/") + [""])[0 if lang == "it" else 1]), "")
    # краткият увод се качва в главата, ако тя е само заглавие; страниците, които продават, получават и бутон
    k = re.match(r'<div class="w">\s*(<p>(?:(?!</p>).)*</p>)', main, re.S)
    if k and "<p" not in hero.replace('<p class="cs-dir"', "") and len(re.sub(r"<[^>]+>", "", unescape(k[1]))) <= 320:
        main = main.replace(k[1], "", 1)
        hero = hero.replace("</h1>", "</h1>" + mv(k[1]), 1)
    if sect in ("services", "solutions", "sectors", "geo", "local", "prices") and 'class="cta"' not in hero:
        hero += add(f'<a class="cta" href="{contact}">{QUOTE[lang]}</a>')
    PORT[0] = SEG.get((lang, [x for x in url.split("/") if x][-1])) == "portfolio"
    left = small(f"layer-{SLAB[floor]}-s", lazy=True) if kind == "room" and floor is not None and sect in ("services", "solutions") else ""
    # всяка колона .w (и .seo-body) се подрежда; .cs-related и .related-svc са готови секции
    out, first = [], True
    for t, x in nodes(main):
        k = re.match(r'<div class="(w|w seo-body|seo-body)"([^>]*)>', x)
        if k:
            out.append(k[0] + lay(x[k.end():x.rindex("</")], left if first else "") + "</div>")
            first = False
        else:
            out.append(x)
    form = f'<div class="fm" id="contact">{X.form(lang)}</div>' if kind == "form" else ""
    if form:   # връзката „пишете ни“ водеше към формата на началната; формата вече е тук
        hero_cta = re.compile(r'<a class="cta" href="[^"]*#contact">.*?</a>\s*(?:&nbsp;)?\s*', re.S)
        out = [hero_cta.sub("", x) for x in out]
    body = (add(f'<a class="skip" href="#main">{X.T[lang]["skip"]}</a>') + nav + add('<main id="main">')
            + f'<div class="hero-s k-{kind}">' + add(backdrop(kind, floor, shot)) + hero + "</div>" + add(form) + "</div>"
            + add('<div class="pg">') + "".join(out) + add("</div></main>")
            + "<!--cs-end-->" + (X.end(lang) if kind not in ("form", "plain") else "") + X.footer(lang) + X.wa() + "<!--/cs-end-->")
    s = s[:m.start()] + body + s[e + len('<div class="ft"></div>'):]
    head = "<!--cs-head-->" + X.JS_FLAG + X.fonts(lang) + X.css("site", "page") + X.js("site") + "<!--/cs-head-->\n"
    return s.replace("</head>", head + "</head>", 1)


# страници с ръчна разметка: обновяваме само маркираните места (offline.html е самостоятелна — няма какво да тегли)
OWN = {"public/404.html", "public/status/index.html", "public/test/index.html", "public/en/test/index.html", "public/bg/test/index.html"}
ALONE = {"public/offline.html"}


def own(path, s):
    lang = (LANG.search(s) or [0, "it"])[1]
    url = "/" + path[len("public/"):].replace("index.html", "")
    put = lambda name, html: re.subn(f"<!--cs-{name}-->.*?<!--/cs-{name}-->", lambda _: f"<!--cs-{name}-->{html}<!--/cs-{name}-->", s, count=1, flags=re.S)
    alts = X.alternates(s)
    alone = "/test/" not in url
    pic = re.search(r"<!--cs-pic (\w+)-->", s)[1]
    img = small("doors-1600") if pic == "doors" else X.picture(pic, "", "(max-width:900px) 150vw, 100vw", eager=True, mobile=True)
    for name, html in (("head", X.JS_FLAG + X.fonts(lang) + X.css("site", "page", "tool") + X.js("site")),
                       ("nav", f'<a class="skip" href="#main">{X.T[lang]["skip"]}</a>' + X.nav(lang, url, alts)),
                       ("end", ("" if alone else X.end(lang)) + X.footer(lang) + X.wa())):
        s, k = put(name, html)
        assert k == 1, f"липсва маркер {name}"
    return re.sub(r"<!--cs-pic \w+-->.*?<!--/cs-pic-->", lambda _: f'<!--cs-pic {pic}--><div class="sc">{img}</div><!--/cs-pic-->', s, count=1, flags=re.S)


def main():
    bare = "--off" in sys.argv
    n = bad = 0
    for p in sorted(glob.glob("public/**/*.html", recursive=True)):
        if p in HOME or p in ALONE or (p in OWN and bare):
            continue
        s = open(p, encoding="utf-8").read()
        try:
            o = own(p, s) if p in OWN else clean(off(s))
            if not bare and p not in OWN:
                o = on(p, o)
        except (AssertionError, ValueError, KeyError) as x:
            print("ГРЕШКА", p, type(x).__name__, x)
            bad += 1
            continue
        if o != s:
            open(p, "w", encoding="utf-8").write(o)
            n += 1
    print(f"static-theme{' --off' if bare else ''}: обновени {n} страници" + (f", с грешка {bad}" if bad else ""))
    sys.exit(1 if bad else 0)


if __name__ == "__main__":
    main()
