#!/usr/bin/env python3
"""Нашата статистика без бисквитки (/js/cs-stats.js → /api/stats.php) на всяка публична страница.

Слага <script id="cs-stats" defer …> преди </head> на всяка страница в public/ и в index.html
(началната). Адресът носи ?v=<хеш на файла>, защото nginx и service worker пазят .js дълго —
смениш ли cs-stats.js, пусни скрипта пак. Какво се брои и какво не: api/_stats.php.
Идемпотентно. Пуска се от cs-revolution/ след генераторите:  python3 scripts/stats-inject.py
"""
import glob
import hashlib
import re

RX = re.compile(r'[ \t]*<script id="cs-stats" defer src="[^"]*"></script>\n?')
SKIP = {"offline.html", "404.html"}


def main():
    v = hashlib.sha256(open("public/js/cs-stats.js", "rb").read()).hexdigest()[:10]
    tag = f'<script id="cs-stats" defer src="/js/cs-stats.js?v={v}"></script>\n'
    n = total = 0
    for p in ["index.html"] + sorted(glob.glob("public/**/*.html", recursive=True)):
        if p.rsplit("/", 1)[-1] in SKIP:
            continue
        s = open(p, encoding="utf-8").read()
        total += 1
        if tag.strip() in s:
            continue
        s2, k = re.subn(r"</head>", tag + "</head>", RX.sub("", s), count=1)
        assert k == 1, f"{p}: няма </head>"
        if s2 != s:
            open(p, "w", encoding="utf-8").write(s2)
            n += 1
    print(f"статистика: на {total} страници; променени {n}")


if __name__ == "__main__":
    main()
