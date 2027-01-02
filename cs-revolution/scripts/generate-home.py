#!/usr/bin/env python3
"""Трите начални: public/index.html (it), public/en/index.html, public/bg/index.html.

Чист HTML — всичко се вижда и без JS. Думите са в scripts/home/content.py, мета данните и JSON-LD в
scripts/home/head-<език>.html, цените в src/pricing.json, менюто и футърът в scripts/site_shell.py.
Движението (нишката, кабината, вратите) е public/js/cs-home.js, видът — public/css/cs-home.css.
Идемпотентно. Пуска се от cs-revolution/ преди static-theme.py (темата не пипа началните).
"""
import html
import json
import os
import re
import sys

sys.dont_write_bytecode = True
sys.path.insert(0, "scripts")
sys.path.insert(0, "scripts/home")
import content as C  # noqa: E402
import site_shell as X  # noqa: E402

PRICING = json.load(open("src/pricing.json", encoding="utf-8"))
PATH = {"it": "public/index.html", "en": "public/en/index.html", "bg": "public/bg/index.html"}
CASES = {"it": "/case-study/", "en": "/en/case-studies/", "bg": "/bg/keys-studii/"}
e = html.escape

# Езикът на „/“: изборът на човека (?lang= или по-ранен клик) води към неговата начална; часовата зона
# на София праща към българската само при първо идване отвън. Роботите идват без избор → италианската.
LANG_JS = ("""<script id="cs-lang">(function(l){try{var q=(l.search.match(/[?&]lang=(it|en|bg)\\b/)||[])[1],s=localStorage,"""
           """same=document.referrer.indexOf(l.origin+"/")===0;if(q)s.setItem("cs_lang",q);var t=q||(same?"":s.getItem("cs_lang"));"""
           """if(!t&&!same&&Intl.DateTimeFormat().resolvedOptions().timeZone==="Europe/Sofia")t="bg";"""
           """if(t==="en"||t==="bg")l.replace("/"+t+"/"+l.hash)}catch(x){}})(location)</script>""")


def eur(n, lang):
    s = f"{n:,}"
    return s + " €" if lang == "en" else s.replace(",", " " if lang == "bg" else ".") + " €"


def small(name, alt, w, h, cls="", ident=""):
    return f'<img{X.at("id", ident)}{X.at("class", cls)} src="{X.img(name)}" width="{w}" height="{h}" alt="{alt}" loading="lazy" decoding="async">'


def link(href, label):
    return f'<a href="{href}">{label}</a>'


def h1_of(path):
    """заглавието на статията — от самата страница, за да не се разминат"""
    return re.sub(r"<[^>]+>", "", re.search(r"<h1[^>]*>(.*?)</h1>", open(path, encoding="utf-8").read(), re.S)[1]).strip()


def shot(slug, alt, sizes):
    return (f'<img src="{X.v(f"/work/{slug}-480.webp")}" srcset="{X.v(f"/work/{slug}-480.webp")} 480w, {X.v(f"/work/{slug}.webp")} 960w" '
            f'sizes="{sizes}" width="960" height="600" alt="{alt}" loading="lazy" decoding="async">')


def cabin(upto=5, last=None):
    """Кабината с пластовете, които вече са сложени; .in = сложен, .y = слага се сега."""
    order = [f["slab"] for f in C.FLOORS]
    out = small("cabin", "", 476, 608)
    for j, k in enumerate(order):
        cls = f"sl {k}" + (" in" if j < upto and j != last else "") + (" y" if j == last else "")
        out += small("slab-" + k, "", 420, 175, cls)
    return out


def page(lang):
    i, t, u, su = C.LANGS.index(lang), C.t(lang), X.U[lang], X.sol.L[lang]["u"]
    ui, dirs = PRICING["ui"][lang], {d["key"]: d for d in X.sol.DIRS}
    ext = ' target="_blank" rel="noopener"'
    quote = X.T[lang]["cta"]
    o = []

    # ── начало: пейзажът, водещият текст, станът ──
    o.append(f'<div class="hero">{X.picture("hero", t["alt_hero"], "max(100vw,1120px)", eager=True, mobile=True, ident="i1")}<h1>{t["h1"]}</h1></div>')
    o.append(f'<div class="lead" id="l1"><p class="big">{t["lead"]}</p><p>{t["desc"]}</p><a class="cta" href="#contact">{quote}</a></div>')
    o.append(f'<div class="loom">{X.picture("loom", t["alt_loom"], "max(100vw,720px)", mobile=True, size=(2880, 1440), ident="i2")}'
             f'<p class="cap l">{t["before"]}</p><p class="cap r">{t["after"]}</p></div>')

    # ── сградата: петте направления ──
    fl = ""
    for j, f in enumerate(C.FLOORS):
        d = dirs.get(f["dir"])
        name = (d["names"][lang] if d else f["name"][i]).replace("e-commerce", '<span class="nb">e-commerce</span>')
        text = d["t"][lang]["promise"] if d else f["text"][i]
        go = (X.sol.url(lang, d), C.GO[f["dir"]][i]) if d else (u["svc"][6], f["go"][i])
        lis = "".join(f'<li>{link(u["svc"][n], x[i]) if n is not None else x[i]}</li>' for n, x in f["links"])
        fig = (f'<figure><img src="{X.img("floor-%d-s" % f["k"])}" width="900" height="514" alt="{t["floor"]} {f["k"]}: {f["alt"][i]}" loading="lazy" decoding="async">'
               f'<i>{cabin(j, j)}</i></figure>')
        fl += (f'<section class="fl" id="p{f["k"]}" style="--k:{f["k"]}">{fig}<h3>{name}</h3><p>{text}</p><ul>{lis}</ul><a class="go" href="{go[0]}">{go[1]}</a></section>')
    o.append(f'<div class="b" id="solutions"><img class="tw" id="tw" src="{X.img("tower-1400")}" srcset="{X.img("tower-1400")} 1400w, {X.img("tower-2400")} 2400w" sizes="76vw" '
             f'width="1400" height="3418" alt="{t["alt_tower"]}" loading="lazy" decoding="async">{small("wheel", "", 236, 236, "wh", "wh")}'
             f'<div class="cab" id="cab" aria-hidden="true">{cabin(0)}</div>' + "".join(f'<i class="dim" style="--k:{f["k"]}"></i>' for f in C.FLOORS)
             + f'<div class="fl in0"><h2>{t["tower_h"]}</h2><p>{t["tower_p"]}</p><a class="go" href="{X.sol.url(lang)}">{t["all_sol"]}</a></div>{fl}</div>')
    o.append(f'<div class="cop off" role="navigation" aria-label="{t["floors"]}">' + "".join(f'<a href="#p{f["k"]}" aria-label="{t["floor"]} {f["k"]}">{f["k"]}</a>' for f in C.FLOORS) + "</div>")

    # ── вратите: уредът и четирите проекта ──
    names = {"base": C.FLOORS[4]["name"][i], "gear": dirs["industrial"]["names"][lang], "core": dirs["ai"]["names"][lang],
             "logic": dirs["business"]["names"][lang], "lid": dirs["web"]["names"][lang]}
    dev = "".join(small("layer-" + k, t["alt_dev"] if k == "lid" else "", 1200, 781) for k in names)
    labels = "".join(f'<span class="lb" aria-hidden="true">{n}</span>' for n in names.values())
    cards = "".join(f'<div class="card" data-k="{b["k"]}" aria-hidden="true">{shot(b["shot"], "", "(max-width:900px) 69vw, 37vw")}</div>' for b in C.BUILT)
    steps = f'<div class="tx" data-k="0 1"><h2>{t["built_h"]}</h2><p>{t["built_p"]}</p></div>'
    for b in C.BUILT:
        href = su[b["url"]] if b["url"] else b["live"]
        live = f'<a href="{b["live"]}"{ext}>{b["live"].replace("https://", "")}</a>' if b["live"] and b["url"] else ""
        steps += (f'<div class="tx" data-k="{b["k"]}"><p class="s">{dirs[b["dir"]]["names"][lang]}</p><h3>{b["name"]}</h3><p>{b["text"][i]}</p>'
                  f'<p class="lk"><a href="{href}"{ext if not b["url"] else ""}>{t["see"]}</a>{live}</p></div>')
    steps += f'<div class="tx" data-k="6"><h2>{t["one_h"]}</h2><p>{t["one_p"]}</p><a class="cta k" href="#contact">{quote}</a></div>'
    o.append(f'<section class="st" id="st" data-doors="{X.img("doors-2880")}"><span class="at" id="proof"></span><div class="pin"><div class="sh"></div><div class="dev">{dev}</div>{labels}{cards}{steps}'
             f'<div class="dr" aria-hidden="true"></div><div class="dr r" aria-hidden="true"></div></div></section>')

    # ── студиото (светло) ──
    s = []
    works = "".join(f'<li><a href="{url}"{ext}>{shot(slug, "", "(max-width:600px) 78vw, 480px")}<b>{(bg if lang == "bg" and bg else name)}</b><span>{txt[i]}</span></a></li>' for slug, url, name, bg, txt in C.WORKS)
    s.append(f'<section class="wk" id="portfolio"><div class="hd"><h2>{t["more_h"]}</h2><div class="ar"><button type="button" aria-label="{t["prev"]}"></button><button type="button" class="n" aria-label="{t["next"]}"></button></div></div>'
             f'<ul class="ws" tabindex="0" aria-label="{t["more_h"]}">{works}</ul>'
             f'<p class="un">{t["more_p"]} <a href="https://portfolio.carbonstealth.eu/"{ext}>portfolio.carbonstealth.eu</a></p></section>')

    pr = "".join(f'<li><a href="{url}"{ext}><b>{n}</b><span>{txt[i]}</span></a></li>' for n, url, txt in C.PRODUCTS)
    s.append(f'<section class="sec pd" id="products"><h2>{t["prod_h"]}</h2><div class="pd-g"><div class="ab"><h3><a href="{C.ADBLOCK["url"]}"{ext}>Supreme AdBlock</a></h3><p>{C.ADBLOCK["text"][i]}</p>'
             f'<p class="q">{t["publisher"]}</p><a class="cta" href="{C.ADBLOCK["store"]}"{ext}>{t["store"]}</a></div><ul class="rows">{pr}</ul></div></section>')

    lab = "".join(f"<li>{x}</li>" for x in t["lab_l"])
    s.append(f'<section class="sec lab" id="lab">{small("layer-gear", t["alt_lab"], 1200, 781)}<div><h2>{t["lab_h"]}</h2><p>{t["lab_p"]}</p><ul>{lab}</ul><a class="cta" href="#contact">{t["lab_cta"]}</a></div></section>')

    sect = "".join(f'<li><a href="{u["sectors"]}{slug}/">{n[i]}</a></li>' for slug, n in C.SECTORS)
    s.append(f'<section class="sec se" id="sectors"><h2>{t["sect_h"]}</h2><div class="se-g"><a class="se-1" href="{su["asc"]}"><span class="im">{cabin(5)}</span><h3>{t["sect_first"]}</h3><span>{t["sect_tag"]}</span></a>'
             f'<ul class="big">{sect}<li><a class="all" href="{u["sectors"]}">{t["sect_all"]}</a></li></ul></div></section>')

    tiers = ""
    for p in PRICING["tiers"]:
        feats = "".join(f"<li>{e(f, False)}</li>" for f in p["features"][lang])
        tiers += (f'<article class="t{" pop" if p["popular"] else ""}"><h3>{p["name"][lang]}</h3><p class="tg">{p["tag"][lang]}{f" <i>{ui["popular"]}</i>" if p["popular"] else ""}</p>'
                  f'<p class="eu">{eur(p["price"][lang], lang)}</p><p class="vt">{p["otherVat"][lang]}</p><p>{p["desc"][lang]}</p><ul>{feats}</ul>'
                  f'<p class="vt">{ui["delivery"]}: {p["days"][0]}–{p["days"][1]} {ui["days"]}</p><a href="#contact">{ui["choose"]}</a></article>')
    adds = "".join(f'<li><span>{a["name"][lang]}</span><span><b>{eur(a["price"][lang], lang)}</b> {ui["monthly"] if a["kind"] == "monthly" else ui["once"]}<br>{a["otherVat"][lang]}</span></li>' for a in PRICING["addons"])
    s.append(f'<section class="sec pc" id="pricing"><h2>{ui["h1"].rstrip(".")}</h2><p class="in">{ui["lede"]}</p><div class="tiers">{tiers}</div>'
             f'<div class="ad"><h3>{ui["addonsTitle"]}</h3><ul>{adds}</ul></div><div class="pn"><a class="cta" href="{u["prices"]}">{t["price_all"]}</a><p>{t["price_note"]}</p></div>'
             f'<p class="un">{t["tools_p"]} <a href="{u["calc"]}">{t["tools_calc"]}</a> <a href="{u["test"]}">{t["tools_test"]}</a></p></section>')

    st = "".join(f"<div><dt>{l}</dt><dd>{n}</dd></div>" for n, l in t["stats"])
    geo = " ".join(f'<a href="{u["geo"]}{c[0]}/">{c[1 + i]}</a>' for c in C.CITIES)
    s.append(f'<section class="sec ab-u" id="about"><h2>{t["about_h"]}</h2><div class="ab-g"><div><p>{t["about_p"]}</p><p>{t["why"]}</p><p class="un"><a href="{u["about"]}">{t["about_more"]}</a></p></div><dl>{st}</dl></div>'
             f'<div class="cv" id="coverage"><h3>{t["cov_h"]}</h3><p>{t["cov_p"]}</p><div class="km" aria-hidden="true"><b>{t["a"]}</b><i></i><b>{t["b"]}</b></div>'
             f'<p class="ct"><span>{t["cities"]}:</span> {geo} <a class="all" href="{u["geo"]}">{t["cities_all"]}</a></p></div></section>')

    g = dirs["games"]
    s.append(f'<section class="gm" id="games"><div><h2>{g["names"][lang]}</h2><p>{t["games_p"]}</p><a class="cta" href="{X.sol.url(lang, g)}">{t["games_l"]}</a></div>{shot("nexus-dominion", "Nexus Dominion", "(max-width:900px) 92vw, 46vw")}</section>')

    qa = "".join(f'<details name="faq" itemscope itemprop="mainEntity" itemtype="https://schema.org/Question"><summary><h3 itemprop="name">{q}</h3></summary>'
                 f'<div itemscope itemprop="acceptedAnswer" itemtype="https://schema.org/Answer"><p itemprop="text">{a}</p></div></details>' for q, a in C.FAQ[lang])
    blog = u["home"] + "blog/"
    guides = "".join(f'<li><a href="{blog}{g}/">{h1_of(f"public{blog}{g}/index.html")}</a></li>' for g in C.GUIDES)
    s.append(f'<section class="sec fq" id="faq" itemscope itemtype="https://schema.org/FAQPage"><h2>{t["faq_h"]}</h2><div>{qa}<h3 class="gd">{t["guides_h"]}</h3><ul class="gd">{guides}</ul></div></section>')
    o.append('<div class="lt">' + "\n".join(s) + "</div>")

    # ── краят: нишката, формата, знакът ──
    o.append(f'<section class="end ho" id="contact">{X.picture("macro", "", "max(100vw,184vh)", size=(2880, 1440), ident="i3")}<div class="z"><div class="who"><h2>{t["form_h"]}</h2><p>{t["form_p"]}</p>{X.ways()}</div>{X.form(lang)}</div></section>')
    o.append(f'<div class="logo"><img src="{X.v("/brand/cs-scene.webp")}" srcset="{X.v("/brand/cs-scene-800.webp")} 800w, {X.v("/brand/cs-scene.webp")} 1254w" sizes="(max-width:600px) 86vw, 520px" width="1254" height="1254" alt="{t["alt_scene"]}" loading="lazy" decoding="async"></div>')

    head = open(f"scripts/home/head-{lang}.html", encoding="utf-8").read().strip()
    alts = {k: X.U[k]["home"] for k in X.U}
    return (f'<!DOCTYPE html>\n<html lang="{lang}">\n<head>\n<meta charset="UTF-8">\n<meta name="viewport" content="width=device-width,initial-scale=1">\n'
            + (LANG_JS + "\n" if lang == "it" else "") + X.JS_FLAG + "\n" + head + "\n"
            + f'<link rel="preload" as="image" type="image/webp" href="{X.img("hero-m")}" media="(max-width:520px)" fetchpriority="high">\n'
            + X.fonts(lang) + X.css("site", "home") + "\n" + X.js("site", "home") + "\n</head>\n<body class=\"home\">\n"
            + f'<a class="skip" href="#main">{X.T[lang]["skip"]}</a>\n' + X.nav(lang, u["home"], alts, "#contact") + '\n<canvas id="t" aria-hidden="true"></canvas>\n<main id="main">\n'
            + "\n".join(o) + "\n</main>\n" + X.footer(lang) + "\n" + X.wa() + "\n</body>\n</html>\n")


def main():
    for lang, p in PATH.items():
        s = page(lang)
        old = open(p, encoding="utf-8").read() if os.path.exists(p) else ""
        if s != old:
            open(p, "w", encoding="utf-8").write(s)
        print(f"{p}: {len(s.encode()) // 1024} KB{'' if s != old else ' (без промяна)'}")


if __name__ == "__main__":
    main()
