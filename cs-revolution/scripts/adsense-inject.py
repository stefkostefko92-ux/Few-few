#!/usr/bin/env python3
"""Google AdSense само в блога и речника, само след съгласие (решение от 21.12.2026).

До 21.12.2026 рекламният скрипт беше на всичките 420 страници (решение от 18.09.2026): и на
услугите, цените и контактите, където чужда реклама отвежда клиента и бави страницата.

Какво прави (идемпотентно, след генераторите):
  * маха стария таг (cs-ads-npa + adsbygoogle.js) от всяка статична страница;
  * на страниците от AD_DIRS слага /js/cs-ads.js — той пита посетителя и зарежда AdSense чак
    след „Приеми“; при отказ няма заявка към Google;
  * google-adsense-account (мета таг без бисквитка) стои на същите страници и на началната
    (index.html) — с него Google потвърждава, че сайтът е наш.
Google иска сертифицирано съобщение за съгласие в ЕИП (AdSense → Privacy & messaging), затова след
„Приеми“ може да се покаже и неговият прозорец. ads.txt остава в public/. CSP в nginx пуска
домейните на Google само за тези раздели (картата $cs_csp) — при нов раздел смени и двете места.

Пуска се от cs-revolution/:  python3 scripts/adsense-inject.py
"""
import glob
import hashlib
import re

AD_DIRS = ("public/blog/", "public/en/blog/", "public/bg/blog/",
           "public/glossario/", "public/en/glossary/", "public/bg/rechnik/")
META = '<meta name="google-adsense-account" content="ca-pub-9580994554261732">'
OLD_RX = re.compile(r'<script id="cs-ads-npa">.*?</script>|<script async src="https://pagead2\.googlesyndication\.com/[^"]*"[^>]*></script>', re.S)
NEW_RX = re.compile(re.escape(META) + r'|<script id="cs-ads" defer src="[^"]*"></script>')


def version(path):
    """Хеш на съдържанието: nginx пази .js една година, затова промяната трябва да смени адреса."""
    return hashlib.sha256(open(path, "rb").read()).hexdigest()[:10]


def main():
    tag = f'{META}<script id="cs-ads" defer src="/js/cs-ads.js?v={version("public/js/cs-ads.js")}"></script>'
    changed = ads = 0
    for p in sorted(glob.glob("public/**/*.html", recursive=True)):
        s = open(p, encoding="utf-8").read()
        s2 = OLD_RX.sub("", s)
        if not p.startswith(AD_DIRS):
            s2 = NEW_RX.sub("", s2)
        else:
            ads += 1
            if tag not in s2:  # иначе двата инжектора си разменят местата при всяко пускане
                s2, n = re.subn(r"</head>", tag + "</head>", NEW_RX.sub("", s2), count=1)
                assert n == 1, f"{p}: няма </head>"
        if s2 != s:
            open(p, "w", encoding="utf-8").write(s2)
            changed += 1
    print(f"adsense: реклами след съгласие на {ads} страници (блог и речник); променени {changed}")


if __name__ == "__main__":
    main()
