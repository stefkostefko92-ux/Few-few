#!/usr/bin/env python3
"""Общата рамка на сайта: меню, езици, край на страницата, футър, WhatsApp и версиите на файловете.

Един източник за трите начални (scripts/generate-home.py) и за всички статични страници
(scripts/static-theme.py). Менюто пази разметката, която останалите скриптове познават:
<nav class="nav"><a><img></a><div>…</div></nav>. Имената и адресите на петте направления идват
от scripts/generate-solutions.py. Пуска се от cs-revolution/ (внася се, не се изпълнява).
"""
import functools
import hashlib
import importlib.util
import os
import re

SITE = "https://carbonstealth.eu"


def _load(name, path):
    spec = importlib.util.spec_from_file_location(name, path)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


sol = _load("sol", "scripts/generate-solutions.py")


@functools.lru_cache(maxsize=None)
def v(path):
    """/css/x.css → /css/x.css?v=<хеш>: файловете са `immutable` за година, затова адресът носи версията."""
    with open("public" + path, "rb") as f:
        return f"{path}?v={hashlib.sha1(f.read()).hexdigest()[:10]}"


def at(key, val):
    """HTML атрибут, само ако има стойност."""
    return f' {key}="{val}"' if val else ""


def img(name):
    return v(f"/brand/v4/{name}.webp")


# ── адреси и имена по език ──
U = {
    "it": dict(home="/", sectors="/settori/", cases="/case-study/", prices="/prezzi/", about="/chi-siamo/", contact="/contatti/",
               portfolio="/portfolio/", careers="/carriere/", team="/team/", blog="/blog/", glossary="/glossario/", compare="/confronti/",
               geo="/geo/", local="/servizi-locali/", tools="/strumenti/", calc="/strumenti/preventivo/", test="/test/",
               privacy="/privacy/", cookie="/cookie/", terms="/termini/", notice="/note-legali/",
               svc=["/servizi/sviluppo-siti-web/", "/servizi/ecommerce/", "/servizi/sviluppo-software/", "/servizi/erp/",
                    "/servizi/app-mobile/", "/servizi/seo/", "/servizi/hosting/"]),
    "en": dict(home="/en/", sectors="/en/industries/", cases="/en/case-studies/", prices="/en/pricing/", about="/en/about/", contact="/en/contact/",
               portfolio="/en/portfolio/", careers="/en/careers/", team="/en/team/", blog="/en/blog/", glossary="/en/glossary/", compare="/en/comparisons/",
               geo="/en/geo/", local="/en/local-services/", tools="/en/tools/", calc="/en/tools/quote-calculator/", test="/en/test/",
               privacy="/en/privacy/", cookie="/en/cookie/", terms="/en/terms/", notice="/en/legal-notice/",
               svc=["/en/services/web-development/", "/en/services/ecommerce/", "/en/services/software-development/", "/en/services/erp/",
                    "/en/services/mobile-apps/", "/en/services/seo/", "/en/services/hosting/"]),
    "bg": dict(home="/bg/", sectors="/bg/branshove/", cases="/bg/keys-studii/", prices="/bg/ceni/", about="/bg/za-nas/", contact="/bg/kontakti/",
               portfolio="/bg/portfolio/", careers="/bg/kariera/", team="/bg/ekip/", blog="/bg/blog/", glossary="/bg/rechnik/", compare="/bg/sravneniya/",
               geo="/bg/geo/", local="/bg/uslugi-lokalni/", tools="/bg/instrumenti/", calc="/bg/instrumenti/kalkulator-oferta/", test="/bg/test/",
               privacy="/bg/privacy/", cookie="/bg/cookie/", terms="/bg/usloviya/", notice="/bg/imprint/",
               svc=["/bg/uslugi/web-razrabotka/", "/bg/uslugi/ecommerce/", "/bg/uslugi/softuer/", "/bg/uslugi/erp/",
                    "/bg/uslugi/mobilni-prilozheniya/", "/bg/uslugi/seo/", "/bg/uslugi/hosting/"]),
}
T = {
    "it": dict(sol="Soluzioni", sectors="Settori", cases="Case study", prices="Prezzi", about="Chi siamo", quote="Preventivo",
               home="Carbon Stealth, pagina iniziale", menu="Menu principale", langs="Lingua", open="Apri il menu", close="Chiudi il menu", skip="Vai al contenuto",
               end="Hai un progetto?", cta="Preventivo gratuito entro 24 ore", crumbs="Percorso",
               svc=["Sviluppo siti web", "E-commerce", "Software su misura", "ERP e gestionali", "App mobile", "SEO, GEO e AEO", "Hosting e assistenza"],
               h=["Servizi", "Azienda", "Risorse", "Legale"], portfolio="Portfolio", team="Il team", careers="Lavora con noi", contact="Contatti",
               blog="Blog", glossary="Glossario", compare="Confronti", geo="Città", local="Servizi locali", tools="Strumenti gratis",
               calc="Preventivo sito web online", test="Analisi sito gratis", privacy="Privacy", cookie="Cookie", terms="Termini", notice="Note legali",
               status="Stato dei servizi", desc="Software, siti ed e-commerce, app e intelligenza artificiale per aziende in Italia, Bulgaria e in tutta l'UE.",
               seat="Sede legale: ul. Samuil 3, 2670 Bobov Dol, Bulgaria", review="Lascia una recensione su Google", table="Tabella",
               place="Bobov Dol, Bulgaria"),
    "en": dict(sol="Solutions", sectors="Industries", cases="Case studies", prices="Pricing", about="About", quote="Get a quote",
               home="Carbon Stealth, home page", menu="Main menu", langs="Language", open="Open menu", close="Close menu", skip="Skip to content",
               end="Got a project?", cta="Free quote within 24 hours", crumbs="Breadcrumb",
               svc=["Web development", "E-commerce", "Custom software", "ERP systems", "Mobile apps", "SEO, GEO and AEO", "Hosting and support"],
               h=["Services", "Company", "Resources", "Legal"], portfolio="Portfolio", team="The team", careers="Careers", contact="Contact",
               blog="Blog", glossary="Glossary", compare="Comparisons", geo="Cities", local="Local services", tools="Free tools",
               calc="Website cost calculator", test="Free website analysis", privacy="Privacy", cookie="Cookies", terms="Terms", notice="Legal notice",
               status="Service status", desc="Software, websites and e-commerce, apps and artificial intelligence for companies in Italy, Bulgaria and across the EU.",
               seat="Registered office: ul. Samuil 3, 2670 Bobov Dol, Bulgaria", review="Leave a review on Google", table="Table",
               place="Bobov Dol, Bulgaria"),
    "bg": dict(sol="Решения", sectors="Браншове", cases="Кейс стъдита", prices="Цени", about="За нас", quote="Оферта",
               home="Carbon Stealth, начална страница", menu="Основно меню", langs="Език", open="Отвори менюто", close="Затвори менюто", skip="Към съдържанието",
               end="Имате проект?", cta="Безплатна оферта до 24 часа", crumbs="Път",
               svc=["Изработка на сайтове", "Онлайн магазини", "Софтуер по поръчка", "ERP системи", "Мобилни приложения", "SEO, GEO и AEO", "Хостинг и поддръжка"],
               h=["Услуги", "Компания", "Ресурси", "Правна информация"], portfolio="Портфолио", team="Екипът", careers="Кариери", contact="Контакти",
               blog="Блог", glossary="Речник", compare="Сравнения", geo="Градове", local="Услуги по градове", tools="Безплатни инструменти",
               calc="Калкулатор за цена на сайт", test="Безплатен анализ на сайт", privacy="Поверителност", cookie="Бисквитки", terms="Условия", notice="Правни данни",
               status="Състояние на услугите", desc="Софтуер, сайтове и онлайн магазини, приложения и изкуствен интелект за фирми в България, Италия и целия ЕС.",
               seat="Седалище: ул. Самуил 3, 2670 Бобов дол, България", review="Оставете отзив в Google", table="Таблица",
               place="Бобов дол, България"),
}
LANGS = (("it", "IT", "Italiano"), ("en", "EN", "English"), ("bg", "BG", "Български"))
SOCIAL = (("LinkedIn", "https://www.linkedin.com/company/carbonstealth.vcc"), ("YouTube", "https://www.youtube.com/@CarbonStealth"),
          ("TikTok", "https://www.tiktok.com/@carbonstealthofficial"), ("GitHub", "https://github.com/carbonstealth"))
WA = "https://wa.me/393792969699"


def alternates(html):
    """hreflang на страницата → локални адреси за превключвателя на езика."""
    out = {}
    for tag in re.findall(r'<link rel="alternate" hreflang="[^>]+>', html):
        m = re.search(r'hreflang="(it|en|bg)" href="' + re.escape(SITE) + r'([^"]*)"', tag)
        if m:
            out[m.group(1)] = m.group(2) or "/"
    return out


def nav(lang, path="", alts=None, contact=None):
    """path — адресът на страницата (/prezzi/…), за да се отбележи текущият раздел."""
    t, u = T[lang], U[lang]

    def a(href, label, cls=""):
        cur = ' aria-current="page"' if path == href else ' aria-current="true"' if href != u["home"] and path.startswith(href) else ""
        return f'<a href="{href}"{cls}{cur}>{label}</a>'
    hub, cls_dd = sol.url(lang), ' class="nav-dd-t"'
    sub = "".join(a(sol.url(lang, d), d["names"][lang]) for d in sol.DIRS)
    links = (f'<span class="nav-dd">{a(hub, t["sol"], cls_dd)}<span class="nav-dd-m">{sub}</span></span>'
             + a(u["sectors"], t["sectors"]) + a(u["cases"], t["cases"]) + a(u["prices"], t["prices"]) + a(u["about"], t["about"])
             + f'<a class="pv" href="{contact or u["contact"]}">{t["quote"]}</a>')
    alts = alts or {}
    langs = "".join(
        f'<a href="{alts.get(k) or U[k]["home"]}" hreflang="{k}" lang="{k}" aria-label="{short}, {full}"' + (' aria-current="true"' if k == lang else "") + f">{short}</a>"
        for k, short, full in LANGS)
    return (f'<nav class="nav" aria-label="{t["menu"]}" data-open="{t["open"]}" data-close="{t["close"]}">'
            f'<a href="{u["home"]}" aria-label="{t["home"]}"><img src="{v("/logo-nav-2x.webp")}" width="330" height="140" alt="Carbon Stealth VCC" decoding="async"></a>'
            f'<div class="nav-m" id="cs-nav-links">{links}<span class="nav-l" role="group" aria-label="{t["langs"]}">{langs}</span></div></nav>')


def picture(name, alt, sizes="100vw", eager=False, mobile=False, size=(2880, 1800), ident=""):
    """Пейзажна сцена: 1280 / 2000 / 2880 и изрез за телефон, ако има."""
    src = f'<source media="(max-width:520px)" srcset="{img(name + "-m")}">' if mobile else ""
    load = 'fetchpriority="high" decoding="async"' if eager else 'loading="lazy" decoding="async"'
    return (f'<picture>{src}<img{at("id", ident)} src="{img(name + "-2000")}" '
            f'srcset="{img(name + "-1280")} 1280w, {img(name + "-2000")} 2000w, {img(name + "-2880")} 2880w" sizes="{sizes}" '
            f'width="{size[0]}" height="{size[1]}" alt="{alt}" {load}></picture>')


def ways():
    return (f'<div class="ways"><a href="mailto:info@carbonstealth.eu">info@carbonstealth.eu</a><a href="{WA}">+39 379 296 9699</a>'
            f'<a href="tel:+359877414874">+359 877 414 874</a></div>')


def end(lang, cta=True):
    """Краят на вътрешните страници: нишката излиза от плата. Не е заглавие — планът на страницата остава нейният."""
    t = T[lang]
    btn = f'<a class="cta" href="{U[lang]["contact"]}">{t["cta"]}</a>' if cta else ""
    return (f'<section class="end" aria-label="{t["end"]}">{picture("macro", "", "max(100vw,184vh)", size=(2880, 1440))}'
            f'<div class="z"><div><p class="h">{t["end"]}</p>{btn}</div>{ways()}</div></section>')


def footer(lang, extra=""):
    t, u = T[lang], U[lang]

    def ul(items):
        return "<ul>" + "".join(f'<li><a href="{h}"{x}>{n}</a></li>' for n, h, x in items) + "</ul>"
    k = lambda *keys: [(t[x], u[x], "") for x in keys]
    ext = ' target="_blank" rel="noopener"'
    cols = [(t["h"][0], [(n, h, "") for n, h in zip(t["svc"], u["svc"])]),
            (t["h"][1], k("about", "team", "portfolio", "cases", "sectors", "prices", "careers", "contact")),
            (t["h"][2], k("blog", "glossary", "compare", "geo", "local", "tools", "calc", "test")),
            (t["h"][3], k("privacy", "cookie", "terms", "notice") + [(t["status"], "/status/", ""), ("Sitemap", "/sitemap.xml", "")])]
    grid = "".join(f'<div><p class="fh">{h}</p>{ul(items)}</div>' for h, items in cols)
    social = ", ".join(f'<a href="{h}"{ext}>{n}</a>' for n, h in SOCIAL)
    langs = "".join(f'<a href="{U[c]["home"]}" hreflang="{c}" lang="{c}">{full}</a>' for c, _, full in LANGS)
    return (f'<footer class="foot">{extra}<div class="foot-g"><div class="foot-b"><img src="{v("/logo-nav-2x.webp")}" width="330" height="140" alt="Carbon Stealth VCC" loading="lazy" decoding="async">'
            f'<p>{t["desc"]}</p><p>{t["seat"]}<br><a href="tel:+393792969699">+39 379 296 9699</a><br><a href="tel:+359877414874">+359 877 414 874</a><br>'
            f'<a href="mailto:info@carbonstealth.eu">info@carbonstealth.eu</a></p><p>{social}<br><a href="https://share.google/0XLOlO0r1ETbGpUkZ"{ext}>{t["review"]}</a></p></div>{grid}</div>'
            f'<div class="foot-l"><span>&copy; 2025-2026 Carbon Stealth VCC, EIK 208725180, {t["place"]}</span>{langs}</div></footer>')


def wa():
    return f'<aside aria-label="WhatsApp"><a class="wa-float" href="{WA}" target="_blank" rel="noopener" aria-label="WhatsApp"><img src="{img("whatsapp")}" width="28" height="28" alt=""></a></aside>'


# ── <head>: шрифтове и стилове ──
def fonts(lang):
    """Само двата шрифта на сайта; предварително се тегли този, с който е написано заглавието."""
    face = "onest-cyrillic" if lang == "bg" else "space-grotesk-latin"
    f = next(x for x in sorted(os.listdir("public/fonts")) if re.fullmatch(face + r"-[0-9a-f]+\.woff2", x))
    return (f'<link id="cs-theme-fonts-pre" rel="preload" as="font" type="font/woff2" href="/fonts/{f}" crossorigin>'
            f'<link id="cs-theme-fonts" rel="stylesheet" href="{v("/fonts/fonts.css")}">')


JS_FLAG = '<script id="cs-js-flag">document.documentElement.classList.add("js")</script>'


def css(*names):
    return "".join(f'<link id="cs-css-{n}" rel="stylesheet" href="{v(f"/css/cs-{n}.css")}">' for n in names)


def js(*names):
    return "".join(f'<script id="cs-js-{n}" defer src="{v(f"/js/cs-{n}.js")}"></script>' for n in names)


# ── формата за контакт: началните и трите страници „Контакти“ ──
# Полетата и стойностите са договор с api/contact.php (tests/contact.test.php) — не се сменят тук.
FORM = {
    "it": dict(name="Nome e cognome", email="Email", company="Azienda", country="Paese", solution="Di cosa hai bisogno?", budget="Budget indicativo", phone="Telefono",
               message="Descrivi il tuo progetto", opt="facoltativo", pick="Scegli", send="Invia richiesta", busy="Invio in corso…",
               ok="Richiesta inviata. Ti risponderemo entro 24 ore.", err="Invio non riuscito. Riprova o scrivici direttamente a info@carbonstealth.eu",
               need="Compila nome, email e descrizione del progetto.",
               bad=dict(name="Scrivi il tuo nome.", email="Controlla l'indirizzo email.", message="Descrivi in breve il progetto."),
               gdpr="Usiamo i tuoi dati solo per rispondere alla richiesta (art. 6.1.b GDPR), come spiegato nella nostra", pp="Informativa Privacy"),
    "en": dict(name="Full name", email="Email", company="Company", country="Country", solution="What do you need?", budget="Approximate budget", phone="Phone",
               message="Describe your project", opt="optional", pick="Choose", send="Send request", busy="Sending…",
               ok="Request sent. We will reply within 24 hours.", err="Send failed. Please try again or email us at info@carbonstealth.eu",
               need="Fill in your name, email and a description of the project.",
               bad=dict(name="Enter your name.", email="Check your email address.", message="Describe the project in a few words."),
               gdpr="We use your details only to answer your request (Art. 6(1)(b) GDPR), as explained in our", pp="Privacy Policy"),
    "bg": dict(name="Име и фамилия", email="Имейл", company="Фирма", country="Държава", solution="От какво имате нужда?", budget="Приблизителен бюджет", phone="Телефон",
               message="Опишете проекта си", opt="по избор", pick="Изберете", send="Изпратете запитване", busy="Изпращане…",
               ok="Заявката е изпратена. Ще отговорим до 24 часа.", err="Изпращането е неуспешно. Опитайте отново или ни пишете на info@carbonstealth.eu",
               need="Попълнете име, имейл и описание на проекта.",
               bad=dict(name="Напишете името си.", email="Проверете имейл адреса.", message="Опишете накратко проекта."),
               gdpr="Използваме данните Ви само за да отговорим на запитването (чл. 6, пар. 1, б. „б“ GDPR), както е описано в нашата", pp="Политика за поверителност"),
}
OPTIONS = {
    "country": [("IT", ("Italia", "Italy", "Италия")), ("BG", ("Bulgaria", "Bulgaria", "България")), ("EU", ("Altro paese UE", "Other EU country", "Друга държава от ЕС")),
                ("WORLD", ("Fuori dall'UE", "Outside the EU", "Извън ЕС"))],
    "solution": [("web", ("Sito web", "Website", "Уебсайт")), ("ecommerce", ("E-commerce", "E-commerce", "Онлайн магазин")),
                 ("erp", ("ERP / gestionale", "ERP / management software", "ERP / управленска система")), ("software", ("Software su misura", "Custom software", "Софтуер по поръчка")),
                 ("app", ("App mobile", "Mobile app", "Мобилно приложение")), ("seo", ("SEO / GEO / AEO",) * 3), ("other", ("Altro", "Other", "Друго"))],
    "budget": [("lt5k", ("Fino a 5.000 €", "Under €5,000", "До 5000 €")), ("5-15k", ("5.000–15.000 €", "€5,000–15,000", "5000–15 000 €")),
               ("15-50k", ("15.000–50.000 €", "€15,000–50,000", "15 000–50 000 €")), ("gt50k", ("Oltre 50.000 €", "Over €50,000", "Над 50 000 €")),
               ("tbd", ("Da definire", "To be defined", "Предстои да уточним"))],
}


def form(lang):
    f, i = FORM[lang], [x[0] for x in LANGS].index(lang)
    opt = f' <span class="op">({f["opt"]})</span>'

    def field(name, kind="text", half=True, req=False, extra=""):
        lab = f[name] + ("" if req else opt)
        r = f' required data-bad="{f["bad"][name]}"' if req else ""
        if kind == "select":
            body = f'<select name="{name}"><option value="">{f["pick"]}</option>' + "".join(f'<option value="{k}">{n[i]}</option>' for k, n in OPTIONS[name]) + "</select>"
        elif kind == "area":
            body = f'<textarea name="{name}" rows="5" maxlength="5000"{r}></textarea>'
        else:
            body = f'<input type="{kind}" name="{name}"{r}{extra}>'
        return f'<label{at("class", half and "h2")}><span>{lab}</span>{body}</label>'
    return (f'<form class="form" id="form" data-lang="{lang}" action="/api/contact.php" method="post" novalidate>'
            + field("name", req=True, extra=' autocomplete="name" maxlength="200"') + field("email", "email", req=True, extra=' autocomplete="email"')
            + field("company", extra=' autocomplete="organization" maxlength="200"') + field("phone", "tel", extra=' autocomplete="tel"')
            + field("solution", "select") + field("budget", "select") + field("country", "select", half=False) + field("message", "area", half=False, req=True)
            + f'<p class="gdpr">{f["gdpr"]} <a href="{U[lang]["privacy"]}">{f["pp"]}</a>.</p>'
            + f'<p class="msg" role="status" aria-live="polite" hidden data-ok="{f["ok"]}" data-err="{f["err"]}" data-need="{f["need"]}"></p>'
            + f'<button class="cta" type="submit" data-busy="{f["busy"]}">{f["send"]}</button>'
            + f'<noscript><p class="gdpr"><a href="mailto:info@carbonstealth.eu">info@carbonstealth.eu</a></p></noscript></form>')
