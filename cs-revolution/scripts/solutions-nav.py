#!/usr/bin/env python3
"""Страниците на услугите казват към кое решение принадлежат („Fa parte di …“ под заглавието). Идемпотентно.

Менюто, футърът и блоковете на началните вече не са тук: рамката е в scripts/site_shell.py (слага я
static-theme.py), началните — в scripts/generate-home.py. Пуска се от scripts/regen.sh.
Имената и адресите на направленията идват от scripts/generate-solutions.py (един източник).
"""
import importlib.util
import re

spec = importlib.util.spec_from_file_location("sol", "scripts/generate-solutions.py")
sol = importlib.util.module_from_spec(spec)
spec.loader.exec_module(sol)
DIRS, URL = sol.DIRS, sol.url

# ── страниците на услугите → направление (ключ в DIRS; None = общата основа → хъба) ──
SERVICE_DIR = {
    "servizi/sviluppo-siti-web": "web", "servizi/ecommerce": "web", "servizi/app-mobile": "web", "servizi/seo": "web",
    "servizi/erp": "business", "servizi/sviluppo-software": "business", "servizi/hosting": None,
    "en/services/web-development": "web", "en/services/ecommerce": "web", "en/services/mobile-apps": "web", "en/services/seo": "web",
    "en/services/erp": "business", "en/services/software-development": "business", "en/services/hosting": None,
    "bg/uslugi/web-razrabotka": "web", "bg/uslugi/ecommerce": "web", "bg/uslugi/mobilni-prilozheniya": "web", "bg/uslugi/seo": "web",
    "bg/uslugi/erp": "business", "bg/uslugi/softuer": "business", "bg/uslugi/hosting": None,
}
PART_OF = {"it": ("Fa parte di", "base comune di tutte le soluzioni"),
           "en": ("Part of", "the common foundation of all solutions"),
           "bg": ("Част от", "общата основа на всички решения")}
DIR_RX = re.compile(r'<p class="cs-dir">.*?</p>', re.S)


def part_of(lang, key):
    lab, base = PART_OF[lang]
    if key is None:
        return f'<p class="cs-dir">{lab}: <a href="{URL(lang)}">{base}</a></p>'
    d = next(x for x in DIRS if x["key"] == key)
    return f'<p class="cs-dir">{lab}: <a href="{URL(lang, d)}">{d["names"][lang]}</a></p>'


def main():
    n = 0
    for key, d in SERVICE_DIR.items():
        p = f"public/{key}/index.html"
        s = open(p, encoding="utf-8").read()
        lang = key[:2] if key[:3] in ("en/", "bg/") else "it"
        o, k = re.subn(r"(<div class=\"hero-s\">.*?</h1>)", lambda m: m.group(1) + part_of(lang, d), DIR_RX.sub("", s), count=1, flags=re.S)
        assert k == 1, f"{p}: няма глава"
        if o != s:
            open(p, "w", encoding="utf-8").write(o)
            n += 1
    print(f"solutions-nav: {len(SERVICE_DIR)} услуги с направление; променени {n}")


if __name__ == "__main__":
    main()
