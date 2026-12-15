#!/usr/bin/env python3
"""Музиката на клипа за YouTube — композирана в код, изсвирена от записани инструменти.

Епичен поп-трейлър с кука: един мотив от 2 такта (същият ритъм всеки такт, мелодията върви по акордите
Am–F–Dm–E) на цигулки и роял в октави — чува се в първия drop, връща се на „Skipped.“, тихо на рояла при
сравнението и с цялата сила накрая. Отдолу виолончела и контрабаси в осмини, валдхорни на вълни, хор в
големите места, Power комплект + маршов барабан, тимпани, тайко и концертен бас барабан за ударите.
Инструментите са семпли — MuseScore General (MIT; струнните секции са записите на VSCO 2 CE, CC0; маршовите
барабани са MuseScore Drumline, CC0; рояла — public domain), свирени от FluidSynth (tools/promo/midi.py);
ритъмът и силата са очовечени. 120 bpm от t0. Вика се от audio.py, когато cut-ът има "music".
"""
import os, importlib.util
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
_spec = importlib.util.spec_from_file_location("promo_midi", os.path.join(HERE, "midi.py"))
midi = importlib.util.module_from_spec(_spec); _spec.loader.exec_module(midi)
SR = midi.SR

CHORDS = {"Am": ([57, 60, 64], 45), "F": ([57, 60, 65], 41), "Dm": ([57, 62, 65], 38), "E": ([56, 59, 64], 40), "C": ([55, 60, 64], 36)}
PROG = ["Am", "F", "Dm", "E"]
RHYTHM = [(0, 2), (2, 1), (3, 1), (4, 2), (6, 2), (8, 1), (9, 1), (10, 2), (12, 2), (14, 2)]   # the hook's rhythm, every bar
HOOK = {"Am": [76, 76, 74, 76, 81, 79, 76, 74, 72, 74], "F": [72, 72, 69, 72, 77, 76, 72, 69, 72, 72],
        "Dm": [74, 74, 72, 74, 77, 76, 74, 72, 69, 72], "E": [71, 71, 68, 71, 76, 74, 71, 68, 64, 64],
        "C": [72, 72, 67, 72, 76, 74, 72, 67, 64, 67]}
KICK, SNARE, CLAP, HAT, OHAT, CRASH, CRASH2, TOMS = 36, 38, 39, 42, 46, 49, 57, [50, 48, 47, 45, 43, 41]
MS_HIT, MS_ACC, MS_TAP = 60, 55, 52        # MuseScore Drumline snare: head, accent shot, tap (probed by ear-free energy scan)


def hz(m):
    return 440.0 * 2 ** ((np.asarray(m, float) - 69) / 12)


def band(x, lo, hi):
    n = len(x); X = np.fft.rfft(x, axis=0); f = np.fft.rfftfreq(n, 1 / SR)
    g = (np.clip((f - lo * 0.7) / (lo * 0.3 + 1e-9), 0, 1) if lo > 0 else np.ones_like(f)) * np.clip((hi * 1.3 - f) / (hi * 0.3), 0, 1)
    return np.fft.irfft(X * (g[:, None] if x.ndim == 2 else g), n, axis=0)


def fftconv(x, k):
    n = len(x) + len(k) - 1; m = 1 << (n - 1).bit_length()
    return np.fft.irfft(np.fft.rfft(x, m) * np.fft.rfft(k, m), m)[:len(x)]


def render(TL, n, seed=0xB0A7):
    rng = np.random.default_rng(seed)
    M = TL["music"]; t0 = M["t0"]; spb = 60 / M["bpm"]; s16 = spb / 4
    B = lambda b: t0 + b * spb

    def chord_at(b):
        if 52 <= b < 64: return ["Am", "F", "C", "E"][int((b - 48) // 4) % 4]
        if 64 <= b < 71: return "Am" if b < 68 else "E"                   # the last drop resolves on the end card
        return PROG[int(b // 4) % 4]

    S = {k: midi.Stem(k, rng) for k in ("drums", "march", "perc", "low", "high", "piano", "brass", "choir")}
    S["drums"].program(9, 16)                      # the Power kit
    S["march"].program(9, 56)                      # the marching snare (MuseScore Drumline)
    p = S["perc"]; p.program(0, 47); p.program(1, 116); p.program(2, 116, bank=8)       # timpani, taiko, concert bass drum
    lo = S["low"]; lo.program(0, 48, bank=40); lo.program(1, 48, bank=50); lo.program(2, 49, bank=40); lo.program(3, 49, bank=50)
    hi = S["high"]; hi.program(0, 48, bank=20); hi.program(1, 48, bank=25); hi.program(2, 49, bank=20); hi.program(3, 49, bank=30)
    hi.program(4, 44, bank=20); hi.program(5, 45, bank=20)                               # violins tremolo, pizzicato
    S["piano"].program(0, 0)
    br = S["brass"]; br.program(0, 60); br.program(1, 57); br.program(2, 61)
    S["choir"].program(0, 52); S["choir"].program(1, 53)
    for k, chs in (("low", 4), ("high", 6), ("brass", 3), ("choir", 2), ("piano", 1)):
        for c in range(chs): S[k].cc(c, 0, 11, 127)
    kicks = []
    d, ms = S["drums"], S["march"]

    # ---------- rhythm ----------
    def groove(b0, b1, half=False, march=True):
        b = b0
        while b < b1 - 1e-6:
            st = int(round((b % 4) * 4)) % 16
            if half:
                if st in (0, 10): d.note(9, B(b), 0.2, KICK, 120); kicks.append(B(b))
                if st == 8: d.note(9, B(b), 0.2, SNARE, 122); d.note(9, B(b), 0.2, CLAP, 100)
            else:
                if st in (0, 8, 11): d.note(9, B(b), 0.2, KICK, 122 if st != 11 else 100); kicks.append(B(b))
                if st in (4, 12): d.note(9, B(b), 0.2, SNARE, 120); d.note(9, B(b), 0.2, CLAP, 105)
                if st % 4 == 2: d.note(9, B(b), 0.4, OHAT, 62)
                if march:   # the drumline under it: accents on the hook's rhythm, taps between
                    acc = st in (0, 3, 6, 8, 11, 14)
                    ms.note(9, B(b), 0.1, MS_ACC if acc else MS_TAP, 118 if acc else 62)
            d.note(9, B(b), 0.05, HAT, (78, 40, 92, 48)[st % 4] * (0.8 if half else 1))
            if st == 0: p.note(1, B(b), 0.8, 33, 112)
            b += 0.25

    def fill(b0, b1):
        k = int(round((b1 - b0) * 4))
        for i in range(k):
            d.note(9, B(b0 + i / 4), 0.2, TOMS[min(5, i * 6 // max(1, k))], 90 + 37 * i / max(1, k - 1))
            ms.note(9, B(b0 + i / 4), 0.08, MS_HIT, 80 + 40 * i / max(1, k - 1)); ms.note(9, B(b0 + i / 4 + 0.125), 0.08, MS_HIT, 70 + 40 * i / max(1, k - 1))

    def roll(b0, b1, v0=35, v1=122):
        b = b0
        while b < b1 - 1e-6:
            x = (b - b0) / (b1 - b0); ms.note(9, B(b), 0.06, MS_HIT, v0 + (v1 - v0) * x)
            b += 0.25 if x < 0.4 else 0.125 if x < 0.75 else 0.0625

    def timp_roll(ta, tb, note, v0, v1):
        t = ta
        while t < tb - 1e-6:
            p.note(0, t, 0.1, note, v0 + (v1 - v0) * (t - ta) / (tb - ta)); t += 0.0625

    def hit(t, chord="Am", big=1.0):
        p.note(0, t, 1.5, 45, 127 * big); p.note(1, t, 1.2, 33, 127 * big); p.note(2, t, 2.0, 36, 127 * big)
        d.note(9, t, 2.0, CRASH, 118 * big); d.note(9, t, 2.0, CRASH2, 100 * big); d.note(9, t, 0.3, KICK, 127 * big); kicks.append(t)
        for m in CHORDS[chord][0] + [CHORDS[chord][1]]: br.note(2, t, 0.7, m, 120 * big)
        lo.note(2, t, 1.2, CHORDS[chord][1] - 12, 120 * big); lo.note(3, t, 1.2, CHORDS[chord][1] - 12, 120 * big)

    # ---------- the hook and the bed ----------
    def hook(b0, b1, vel=112, piano=True, octave=0, quiet=False):
        b = int(b0 // 4) * 4
        while b < b1 - 1e-6:
            notes = HOOK[chord_at(b)]
            for (st, ln), m in zip(RHYTHM, notes):
                t = b + st / 4
                if t < b0 - 1e-6 or t >= b1 - 1e-6: continue
                dur = ln * s16 * (0.55 if ln == 1 else 0.85)
                if not quiet:
                    hi.note(0, B(t), dur, m + octave, vel); hi.note(1, B(t), dur, m - 12 + octave, vel - 14)
                if piano:
                    S["piano"].note(0, B(t), dur * 1.3, m + 12 + octave, vel - (40 if quiet else 8))
                    S["piano"].note(0, B(t), dur * 1.3, m + octave, vel - (46 if quiet else 18))
            b += 4

    def chug(b0, b1, vel=1.0):   # celli and basses in eighths, the root and its octave
        b = b0
        while b < b1 - 1e-6:
            root = CHORDS[chord_at(b)][1]; st = int(round((b % 4) * 4)) % 16
            m = root + (12 if st in (6, 14) else 0)
            lo.note(0, B(b), spb * 0.42, m, (118 if st % 8 == 0 else 92) * vel); lo.note(1, B(b), spb * 0.42, max(28, m - 12), (110 if st % 8 == 0 else 86) * vel)
            b += 0.5

    def bed(b0, b1, ch_hi=2, vel=78, choir=False, horns=True):
        bar = int(b0 // 4) * 4
        while bar < b1 - 1e-6:
            a, z = max(b0, bar), min(b1, bar + 4); name = chord_at(a); up = CHORDS[name][0]
            for m in up: hi.note(ch_hi, B(a), (z - a) * spb, m + 12, vel, human=False)
            hi.note(3, B(a), (z - a) * spb, up[0], vel - 10, human=False)
            if horns:
                for m in up: br.note(0, B(a), (z - a) * spb, m - 12, vel + 10, human=False)
                br.ramp(0, B(a), B(a) + (z - a) * spb * 0.6, 60, 127)
            if choir:
                for m in up: S["choir"].note(0, B(a), (z - a) * spb, m + 12, vel, human=False)
            bar += 4

    def stabs(b0, b1):
        b = b0
        while b < b1 - 1e-6:
            if int(round((b % 4) * 4)) % 16 in (0, 3, 6, 10, 12):
                for m in CHORDS[chord_at(b)][0]: br.note(2, B(b), s16 * 1.3, m, 112)
            b += 0.25

    # ================= the arrangement (scenes in timeline.json) =================
    # intro: tremolo and a timpani roll grow under the ad, THE hit at 1.0 s, the drumline rolls into the drop
    for m in (57, 64, 69): hi.note(4, 0.0, 1.0, m, 100, human=False)
    hi.ramp(4, 0.0, 0.95, 20, 127); timp_roll(0.0, 0.95, 45, 30, 118)
    hit(1.0, "Am")
    roll(-2.6, 0.0); fill(-0.5, 0.0)
    # drop A — the hook (YouTube 6.1.1, trackers in search)
    groove(0, 20); chug(0, 20); hook(0, 20); bed(0, 20, vel=70)
    fill(19, 20)
    # the 21 tiles — pizzicato and timpani rising on every broken column, no groove
    for i, b in enumerate(np.arange(21, 24.01, 0.5)):
        p.note(0, B(b), 0.8, [45, 47, 48, 50, 52, 53, 56][i], 108 + 3 * i); p.note(2, B(b), 0.8, 36, 100 + 4 * i)
        for m in CHORDS["Am"][0]: hi.note(5, B(b), 0.3, m + 12, 96 + 4 * i)
    hi.note(4, B(20), 4 * spb, 69, 90, human=False); hi.note(4, B(20), 4 * spb, 76, 90, human=False); hi.ramp(4, B(20), B(24), 25, 127)
    roll(22, 24, 30, 118)
    # drop B — brass stabs, choir, violins long above (levels, lighter pages, who we stopped)
    hit(B(24), "F", 0.9)
    groove(24, 41); chug(24, 41); stabs(24, 41); bed(24, 41, vel=84, choir=True)
    fill(40, 41)
    # half-time into the stitched-in ad, a dead stop, then „Skipped.“ — and the hook comes back
    groove(41, 43.5, half=True)
    for m in (69, 72, 76): hi.note(4, B(41), 2.5 * spb, m, 96, human=False)
    hi.ramp(4, B(41), B(43.5), 40, 127); timp_roll(B(42.5), B(43.5), 45, 60, 122)
    hit(B(44), "Am")
    groove(44, 48); chug(44, 48); hook(44, 48); bed(44, 48, vel=84, choir=True)
    fill(48, 49)
    # the measured scene: no drums — the hook alone on the piano, strings slow, a soft choir; then the build
    for a, z, name in ((49, 52, "Am"), (52, 56, "F"), (56, 60, "C"), (60, 63.5, "E")):
        for m in CHORDS[name][0]: hi.note(2, B(a), (z - a) * spb, m + 12, 62, human=False); lo.note(2, B(a), (z - a) * spb, m - 12, 66, human=False)
        lo.note(3, B(a), (z - a) * spb, CHORDS[name][1] - 12, 70, human=False)
    S["piano"].cc(0, B(49), 64, 100)
    hook(52, 60, vel=96, piano=True, quiet=True)
    S["choir"].ramp(1, B(56), B(63.5), 30, 110)
    for m in (64, 68, 71): S["choir"].note(1, B(56), 7.5 * spb, m, 80, human=False)
    roll(60, 63.5, 25, 124); timp_roll(B(61), B(63.5), 40, 40, 126)
    for m in (69, 71, 76): hi.note(4, B(61), 2.5 * spb, m, 100, human=False)
    hi.ramp(4, B(61), B(63.5), 30, 127)
    for m in (52, 56, 59, 64): br.note(2, B(61), 2.5 * spb, m, 108, human=False)
    br.ramp(2, B(61), B(63.5), 25, 127); br.cc(2, B(63.5) + 0.02, 11, 127)
    # the last drop — everything, the hook on violins, piano and horns
    hit(B(64), "Am")
    groove(64, 71); chug(64, 71); hook(64, 71, vel=122); stabs(64, 71); bed(64, 71, vel=92, choir=True, horns=False)
    for (st, ln), m in zip(RHYTHM, HOOK["Am"]):
        br.note(0, B(64 + st / 4), ln * s16 * 0.85, m - 12, 118)
    fill(70, 71)
    # the end card: one A minor for everybody, left to ring
    hit(B(71), "Am")
    end = n / SR - B(71) - 0.3
    for m in (57, 60, 64, 69): hi.note(2, B(71), end, m + 12, 110, human=False); S["choir"].note(0, B(71), end, m + 12, 100, human=False)
    for m in (45, 52, 57): br.note(0, B(71), end, m, 118, human=False); lo.note(2, B(71), end, m - 12, 115, human=False)
    for m in (45, 57, 64, 69, 72): S["piano"].note(0, B(71), end, m, 110, human=False)
    for st_, c in ((hi, 2), (br, 0), (S["choir"], 0), (lo, 2)): st_.ramp(c, B(71) + 0.6, B(71) + end, 127, 35)

    # ---------- render, level by role, a hall, the electronic floor ----------
    st = {k: s.render(n) for k, s in S.items()}
    rms = lambda x, a, b: np.sqrt(np.mean(x[int(a * SR):int(b * SR)] ** 2)) + 1e-9
    for k, db, a, b in (("drums", -15, 2.4, 12.4), ("march", -22, 2.4, 12.4), ("perc", -21, 2.4, 12.4), ("low", -17, 2.4, 12.4),
                        ("high", -16, 2.4, 12.4), ("piano", -19, 2.4, 12.4), ("brass", -21, 14.4, 22.9), ("choir", -24, 14.4, 22.9)):
        st[k] *= 10 ** (db / 20) / rms(st[k], a, b)
    sub, kick_layer, sc = np.zeros(n), np.zeros(n), np.ones(n)
    for b0, b1 in ((0, 20), (24, 43.5), (44, 48), (64, 71)):
        bar = b0
        while bar < b1 - 1e-6:
            z = min(b1, int(bar // 4) * 4 + 4); i0, i1 = int(B(bar) * SR), int(B(z) * SR); tt = np.arange(i1 - i0) / SR
            f = hz(CHORDS[chord_at(bar)][1] - 12); f = f if f >= 40 else f * 2
            sub[i0:i1] += np.sin(2 * np.pi * f * tt) * np.clip(tt / 0.01, 0, 1) * np.clip((tt[-1] - tt) / 0.02, 0, 1)
            bar = z
    kl = int(0.4 * SR); tk = np.arange(kl) / SR
    kick = np.tanh(np.sin(2 * np.pi * np.cumsum(45 + 90 * np.exp(-tk / 0.04)) / SR) * np.exp(-tk / 0.25) * 2.0)
    for t in kicks:
        i = int(t * SR)
        if 0 <= i < n:
            L = min(kl, n - i); kick_layer[i:i + L] += kick[:L]
            e = 1 - 0.5 * np.exp(-np.arange(L) / SR / 0.11) * np.clip(np.arange(L) / (0.004 * SR), 0, 1)
            sc[i:i + L] = np.minimum(sc[i:i + L], e)
    sub *= sc * 10 ** (-20 / 20) / rms(sub, 2.4, 12.4); kick_layer *= 10 ** (-21 / 20) / rms(kick_layer, 2.4, 12.4)
    irn = int(2.8 * SR); ti = np.arange(irn) / SR
    ir = np.stack([band(rng.standard_normal(irn), 120, 7000) for _ in (0, 1)], 1) * np.exp(-ti / 0.48)[:, None]
    ir[: int(0.025 * SR)] = 0; ir /= np.sqrt((ir ** 2).sum(0))
    send = st["high"] * 0.32 + st["low"] * 0.22 + st["piano"] * 0.3 + st["brass"] * 0.35 + st["choir"] * 0.55 + st["perc"] * 0.2 + st["march"] * 0.12
    wet = np.stack([fftconv(send[:, c], ir[:, c]) for c in (0, 1)], 1) * 0.5
    duck = (0.8 + 0.2 * sc)[:, None]
    mix = st["drums"] + st["march"] + st["perc"] + (st["low"] + st["high"] + st["brass"] + st["choir"]) * duck + st["piano"] + wet + (sub + kick_layer)[:, None]
    a0, a1 = int(B(43.5) * SR), int(B(44) * SR)
    mix[a0:a1] = wet[a0:a1] * 0.5
    mix *= 0.9 / np.percentile(np.abs(mix), 99.9)
    return np.tanh(mix * 1.05) / np.tanh(1.05)
