#!/usr/bin/env bash
# Всички готови рендери → out/*.png (около два часа на 4 ядра). Повторно пускане прескача готовите.
# Употреба: PY=/път/до/python-с-bpy bash render-all.sh [папка]
set -u
cd "$(dirname "$0")"; OUT="${1:-out}"; PY="${PY:-python3}"; mkdir -p "$OUT"
one() { local n="$1"; shift; [ -s "$OUT/$n.png" ] && return; "$PY" scene.py "$@" --out "$OUT/_$n.png" > "$OUT/$n.log" 2>&1 && mv "$OUT/_$n.png" "$OUT/$n.png" && { [ -f "$OUT/_$n.json" ] && mv "$OUT/_$n.json" "$OUT/$n.json"; :; }; echo "$(date +%T) $n"; }
one hero --part hero --w 2880 --samples 96
one herom --part herom --w 1400 --samples 96
for v in hero:2880 herom:1400; do one "${v%:*}-mask" --part "${v%:*}" --w "${v#*:}" --samples 16 --mask; done
for r in restorant burger hotel klinika salon fitnes advokati schetovodstvo imoti magazin drehi mebeli avtoservis avtokashta stroitelstvo; do one "room-$r" --part room --id "$r" --w 2000 --samples 96; done
one shaft --part shaft --w 1000 --samples 128
one cab --part cab --w 1000 --samples 128
for n in 1 2 3; do one "stage-$n" --part stage --id "$n" --w 2000 --samples 96; done
for v in door roof street; do one "$v" --part "$v" --w 2600 --samples 96; one "$v-mask" --part "$v" --w 2600 --samples 16 --mask; done
