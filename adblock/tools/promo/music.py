#!/usr/bin/env python3
"""Музиката на клипа за YouTube — композирана в код, изсвирена от записани инструменти.

Хибриден трейлър: ниски струнни ostinato, валдхорни и тромбони с мелодията, брас акорди, хор, тимпани и тайко,
барабани с пълнежи от томове, пиано в тихата сцена; от синтезатора остават само sub басът и един слой под kick-а.
Инструментите са семпли — MuseScore General (MIT; струнните са записите на VSCO 2 CE, CC0; пианото — public
domain), свирени от FluidSynth (tools/promo/midi.py); ритъмът и силата са „очовечени“ (±6 ms, ±8 velocity).
Ла минор, 120 bpm, мрежата тръгва от t0 (първият удар в клипа). Аранжиментът следва сцените: интро и ролка →
drop с мелодията → удари върху плочките → drop с брас и хор → half-time и пълна пауза преди „Skipped.“ → тиха
сцена със сравнението (без барабани) → build → последният drop → финален акорд. Вика се от audio.py ("music").
"""
import os, importlib.util
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
_spec = importlib.util.spec_from_file_location("promo_midi", os.path.join(HERE, "midi.py"))
midi = importlib.util.module_from_spec(_spec); _spec.loader.exec_module(midi)
SR = midi.SR

# General MIDI programs and drum keys
STR, STR_SLOW, TREM, CONTRA, HORN, TBONE, BRASS, CHOIR, PIANO, TIMP, TAIKO = 48, 49, 44, 43, 60, 57, 61, 52, 0, 47, 116
KICK, SNARE, CLAP, HAT, OHAT, CRASH, TOMS = 36, 38, 39, 42, 46, 49, [50, 48, 47, 45, 43, 41]
CHORDS = {"Am": ([57, 60, 64], 45), "F": ([57, 60, 65], 41), "Dm": ([57, 62, 65], 38), "E": ([56, 59, 64], 40), "C": ([55, 60, 64], 36)}
PROG = ["Am", "F", "Dm", "E"]
MELODY = {  # (16th, length in 16ths, MIDI) per bar — the horns play it an octave lower, the trombones two
    "A": [(0, 2, 81), (2, 1, 79), (3, 1, 76), (4, 2, 77), (6, 2, 76), (8, 3, 72), (11, 1, 74), (12, 2, 76), (14, 2, 72)],
    "B": [(0, 2, 77), (2, 1, 76), (3, 1, 72), (4, 2, 74), (6, 2, 72), (8, 4, 69), (12, 4, 72)],
    "C": [(0, 2, 77), (2, 1, 74), (3, 1, 69), (4, 2, 72), (6, 2, 74), (8, 3, 77), (11, 1, 76), (12, 4, 74)],
    "D": [(0, 2, 76), (2, 1, 80), (3, 1, 83), (4, 4, 80), (8, 2, 76), (10, 2, 74), (12, 4, 71)],
}
OST_ACCENT, OST_UP, OST_FIFTH = {0, 3, 6, 9, 12, 14}, {6, 14}, {10}   # 3+3+3+3+2+2, the trailer ostinato
HAT_VEL = [70, 38, 90, 45] * 4


def hz(m):
    return 440.0 * 2 ** ((np.asarray(m, float) - 69) / 12)


def floor_to(m, low):
    """Up by octaves until the note is inside the instrument (contrabass ≥ E1 = 28, cellos ≥ C2 = 36)."""
    while m < low:
        m += 12
    return m


def band(x, lo, hi):
    """FFT band-pass with soft edges (lo=0: low-pass), along axis 0."""
    n = len(x)
    X = np.fft.rfft(x, axis=0); f = np.fft.rfftfreq(n, 1 / SR)
    g = np.clip((f - lo * 0.7) / (lo * 0.3 + 1e-9), 0, 1) if lo > 0 else np.ones_like(f)
    g = g * np.clip((hi * 1.3 - f) / (hi * 0.3), 0, 1)
    return np.fft.irfft(X * (g[:, None] if x.ndim == 2 else g), n, axis=0)


def fftconv(x, k):
    n = len(x) + len(k) - 1; m = 1 << (n - 1).bit_length()
    return np.fft.irfft(np.fft.rfft(x, m) * np.fft.rfft(k, m), m)[:len(x)]


def render(TL, n, seed=0xB0A7):
    rng = np.random.default_rng(seed)
    M = TL["music"]; t0 = M["t0"]; spb = 60 / M["bpm"]; s16 = spb / 4
    B = lambda b: t0 + b * spb

    def chord_at(b):
        if 52 <= b < 64:
            return ["Am", "F", "C", "E"][int((b - 48) // 4) % 4]      # the quiet scene, into the last drop
        if 64 <= b < 71:
            return "Am" if b < 68 else ("Dm" if b < 69.5 else "E")
        return PROG[int(b // 4) % 4]

    strings, pads, brass, choir, perc, piano = (midi.Stem(k, rng) for k in ("strings", "pads", "brass", "choir", "perc", "piano"))
    strings.program(0, STR); strings.program(1, CONTRA)
    pads.program(0, STR_SLOW); pads.program(1, TREM)
    brass.program(0, HORN); brass.program(1, TBONE); brass.program(2, BRASS)
    choir.program(0, CHOIR); perc.program(0, TIMP); perc.program(1, TAIKO); piano.program(0, PIANO)
    kicks = []

    # ---------- drums (channel 9 = the GM kit) ----------
    def groove(b0, b1, half=False):
        b = b0
        while b < b1 - 1e-6:
            beat, step = b % 4, int(round((b % 4) * 4)) % 16
            if half:
                if step in (0, 10): perc.note(9, B(b), 0.2, KICK, 118); kicks.append(B(b))
                if step == 8: perc.note(9, B(b), 0.2, SNARE, 120); perc.note(9, B(b), 0.2, CLAP, 90)
            else:
                if step % 4 == 0: perc.note(9, B(b), 0.2, KICK, 115); kicks.append(B(b))
                if step == 11: perc.note(9, B(b), 0.2, KICK, 85); kicks.append(B(b))
                if step in (4, 12): perc.note(9, B(b), 0.2, SNARE, 118); perc.note(9, B(b), 0.2, CLAP, 80)
                if step % 4 == 2: perc.note(9, B(b), 0.3, OHAT, 55)
            perc.note(9, B(b), 0.05, HAT, HAT_VEL[step] * (0.8 if half else 1))
            if step == 0: perc.note(1, B(b), 0.6, 33, 110)       # a taiko on every downbeat
            b += 0.25

    def fill(b0, b1):                                           # toms, high to low, getting louder
        k = int(round((b1 - b0) * 4))
        for i in range(k):
            perc.note(9, B(b0 + i / 4), 0.2, TOMS[min(len(TOMS) - 1, i * len(TOMS) // max(1, k))], 85 + 40 * i / max(1, k - 1))

    def snare_roll(b0, b1, v0=40, v1=118):
        b = b0
        while b < b1 - 1e-6:
            x = (b - b0) / (b1 - b0); step = 0.5 if x < 0.35 else 0.25 if x < 0.7 else 0.125
            perc.note(9, B(b), 0.08, SNARE, v0 + (v1 - v0) * x)
            b += step

    def timp_roll(ta, tb, note, v0, v1):
        t, i = ta, 0
        while t < tb - 1e-6:
            perc.note(0, t, 0.1, note, v0 + (v1 - v0) * (t - ta) / (tb - ta)); t += 0.0625; i += 1

    def hit(t, chord="Am", big=1.0):                           # the brutal hit: timpani, taiko, crash, a brass chord
        perc.note(0, t, 1.2, 45, 127 * big); perc.note(1, t, 1.2, 33, 127 * big); perc.note(9, t, 2.0, CRASH, 110 * big)
        perc.note(9, t, 0.3, KICK, 127 * big); kicks.append(t)
        for m in CHORDS[chord][0] + [CHORDS[chord][1]]:
            brass.note(2, t, 0.6, m, 118 * big)

    # ---------- strings ----------
    def ostinato(b0, b1, vel=1.0):
        b = b0
        while b < b1 - 1e-6:
            step = int(round((b % 4) * 4)) % 16
            root = CHORDS[chord_at(b)][1]
            m = root + (12 if step in OST_UP else 7 if step in OST_FIFTH else 0)
            strings.note(0, B(b), s16 * 0.8, m, (116 if step in OST_ACCENT else 74) * vel)
            if step in OST_ACCENT: strings.note(0, B(b), s16 * 0.8, floor_to(m - 12, 36), 100 * vel)   # cellos an octave down
            if step % 8 == 0: strings.note(1, B(b), spb * 1.9, floor_to(root - 12, 28), 96 * vel)     # contrabass holds the root
            b += 0.25

    def chord_pad(stem, ch, ta, tb, name, vel, up=0, swell=None):
        for m in CHORDS[name][0]:
            stem.note(ch, ta, tb - ta, m + up, vel, human=False)
        if swell: stem.ramp(ch, ta, tb, *swell)

    # ---------- brass ----------
    def melody(b0, bars, vel=110, up=0):
        for j, name in enumerate(bars):
            for (st, ln, m) in MELODY[name]:
                t = B(b0 + j * 4 + st / 4); d = ln * s16 * 0.95
                brass.note(0, t, d, m - 12 + up, vel); brass.note(1, t, d, m - 24 + up, vel - 18)

    def stabs(b0, b1, vel=112):
        b = b0
        while b < b1 - 1e-6:
            if int(round((b % 4) * 4)) % 16 in (0, 3, 6, 10, 12):
                for m in CHORDS[chord_at(b)][0] + [CHORDS[chord_at(b)][0][0] - 12]:
                    brass.note(2, B(b), s16 * 1.4, m, vel)
            b += 0.25

    def choir_bars(b0, b1, vel=82):
        bar = int(b0 // 4) * 4
        while bar < b1:
            a, z = max(b0, bar), min(b1, bar + 4)
            for m in CHORDS[chord_at(a)][0]:
                choir.note(0, B(a), (z - a) * spb, m + 12, vel, human=False)
            bar += 4

    # ================= the arrangement =================
    for st, ch in ((strings, 0), (strings, 1), (pads, 0), (pads, 1), (brass, 0), (brass, 1), (brass, 2), (choir, 0)):
        st.cc(ch, 0, 11, 127)
    # intro: strings and low brass swell, a timpani roll, THE hit at 1.0 s, a snare roll into the drop
    chord_pad(pads, 0, 0.0, 1.0, "Am", 90, swell=(25, 120))
    for m in (45, 52, 57): brass.note(1, 0.15, 0.85, m, 90, human=False)
    brass.ramp(1, 0.15, 0.95, 20, 125)
    timp_roll(0.0, 0.95, 45, 30, 115)
    hit(1.0, "Am", 1.0)
    snare_roll(-2.0, 0.0)
    fill(-0.5, 0.0)
    # drop A — the melody on the horns
    groove(0, 20); ostinato(0, 20); melody(0, ["A", "B", "C", "D", "A"])
    for bar in range(0, 20, 4): chord_pad(pads, 0, B(bar), B(bar + 4), chord_at(bar), 58)
    perc.note(9, B(0), 2.0, CRASH, 118)
    fill(19, 20)
    # the 21 tiles: no groove — a timpani, a taiko and a brass stab on every broken column, rising
    for i, b in enumerate(np.arange(21, 24.01, 0.5)):
        perc.note(0, B(b), 0.8, [45, 47, 48, 50, 52, 53, 56][i], 110 + 2 * i); perc.note(1, B(b), 0.6, 33, 105 + 3 * i)
        for m in CHORDS["Am"][0]: brass.note(2, B(b), 0.28, m, 92 + 4 * i)
    pads.note(1, B(20), 4 * spb, 69, 90, human=False); pads.note(1, B(20), 4 * spb, 76, 90, human=False)
    pads.ramp(1, B(20), B(24), 30, 127)
    snare_roll(22, 24, 30, 110)
    # drop B — brass stabs and the choir (levels, lighter pages, who we stopped)
    groove(24, 41); ostinato(24, 41); stabs(24, 41); choir_bars(24, 41)
    for b in (24, 29): perc.note(9, B(b), 2.0, CRASH, 115)
    fill(40, 41)
    # half-time into the stitched-in ad, a dead stop, then „Skipped.“ lands on the downbeat
    groove(41, 43.5, half=True)
    for m in (69, 72, 76): pads.note(1, B(41), 2.5 * spb, m, 95, human=False)
    pads.ramp(1, B(41), B(43.5), 50, 127)
    for m in (33, 45): brass.note(1, B(41), 2.5 * spb, m, 100, human=False)
    timp_roll(B(42.5), B(43.5), 45, 60, 120)
    hit(B(44), "Am", 1.0)
    groove(44, 48); ostinato(44, 48); stabs(44, 48); choir_bars(44, 48)
    fill(48, 49)
    # the measured scene: no drums — the grand piano, a string pad, a soft choir; then the build
    pad_names = [(49, 52, "Am"), (52, 56, "F"), (56, 60, "C"), (60, 63.5, "E")]
    for a, z, name in pad_names:
        chord_pad(pads, 0, B(a), B(z), name, 72, swell=(70, 105))
        strings.note(1, B(a), (z - a) * spb, floor_to(CHORDS[name][1] - 12, 28), 70, human=False)
    piano.cc(0, B(49), 64, 0)
    b, i = 49.5, 0
    while b < 63.5 - 1e-6:
        if b % 2 < 1e-6: piano.cc(0, B(b) - 0.01, 64, 0); piano.cc(0, B(b) + 0.02, 64, 100)   # the pedal, per half bar
        name = chord_at(b); notes = CHORDS[name][0]
        seq = [CHORDS[name][1] + 12, notes[0], notes[1], notes[2], notes[0] + 12, notes[2], notes[1], notes[0]]
        piano.note(0, B(b), spb * 0.9, seq[i % 8] + 12, 58 + 14 * ((i % 4) == 0)); b += 0.5; i += 1
    choir_bars(56, 63.5, 58)
    snare_roll(60, 63.5, 25, 112); timp_roll(B(61), B(63.5), 40, 40, 125)
    for m in (56, 59, 64, 68): brass.note(2, B(61), 2.5 * spb, m, 105, human=False)
    brass.ramp(2, B(61), B(63.5), 25, 127); brass.cc(2, B(63.5) + 0.02, 11, 127)
    # the last drop
    hit(B(64), "Am", 1.0)
    groove(64, 71); ostinato(64, 71); stabs(64, 71); choir_bars(64, 71, 90); melody(64, ["A", "D"], 120)
    fill(70, 71)
    # the end card: everyone on one A minor, left to ring
    hit(B(71), "Am", 1.0)
    end = n / SR - B(71) - 0.3
    for m in (45, 57, 60, 64, 69): brass.note(0 if m > 50 else 1, B(71), end, m, 118, human=False)
    brass.ramp(0, B(71) + 0.5, B(71) + end, 127, 40); brass.ramp(1, B(71) + 0.5, B(71) + end, 127, 40)
    chord_pad(pads, 0, B(71), B(71) + end, "Am", 100, swell=(127, 50))
    for m in (57, 60, 64, 69): choir.note(0, B(71), end, m + 12, 95, human=False)
    strings.note(1, B(71), end, 33, 110, human=False)

    # ---------- render the instruments, then level them by role ----------
    st = {s.name: s.render(n) for s in (strings, pads, brass, choir, perc, piano)}
    rms = lambda x, a, b: np.sqrt(np.mean(x[int(a * SR):int(b * SR)] ** 2)) + 1e-9
    level = {"perc": (-14, 2.4, 12.4), "strings": (-17, 2.4, 12.4), "brass": (-16, 2.4, 12.4), "choir": (-23, 14.4, 22.9),
             "pads": (-22, 26.9, 34.15), "piano": (-20, 26.9, 34.15)}
    for k, (db, a, b) in level.items():
        st[k] *= 10 ** (db / 20) / rms(st[k], a, b)
    # the electronic floor: a clean sub on the roots and a punch under the kit's kick
    sub = np.zeros(n); kick_layer = np.zeros(n)
    for b0, b1 in ((0, 20), (24, 43.5), (44, 48), (64, 71)):
        bar = b0
        while bar < b1 - 1e-6:
            a, z = bar, min(b1, int(bar // 4) * 4 + 4)
            i0, i1 = int(B(a) * SR), int(B(z) * SR); tt = np.arange(i1 - i0) / SR
            f = hz(CHORDS[chord_at(a)][1] - 12)
            f = f if f >= 40 else f * 2
            sub[i0:i1] += np.sin(2 * np.pi * f * tt) * np.clip(tt / 0.01, 0, 1) * np.clip((tt[-1] - tt) / 0.02, 0, 1)
            bar = z
    kl = int(0.4 * SR); tk = np.arange(kl) / SR
    kick = np.tanh(np.sin(2 * np.pi * np.cumsum(45 + 90 * np.exp(-tk / 0.04)) / SR) * np.exp(-tk / 0.25) * 2.0)
    sc = np.ones(n)
    for t in kicks:
        i = int(t * SR)
        if 0 <= i < n:
            L = min(kl, n - i); kick_layer[i:i + L] += kick[:L]
            e = 1 - 0.55 * np.exp(-np.arange(L) / SR / 0.11) * np.clip(np.arange(L) / (0.004 * SR), 0, 1)
            sc[i:i + L] = np.minimum(sc[i:i + L], e)
    sub *= sc * 10 ** (-19 / 20) / (np.sqrt(np.mean(sub[int(2.4 * SR):int(12.4 * SR)] ** 2)) + 1e-9)
    kick_layer *= 10 ** (-20 / 20) / (np.sqrt(np.mean(kick_layer[int(2.4 * SR):int(12.4 * SR)] ** 2)) + 1e-9)
    # one hall for the orchestra (2.6 s, darker tail), each section its own send
    irn = int(2.8 * SR); ti = np.arange(irn) / SR
    ir = np.stack([band(rng.standard_normal(irn), 120, 6500) for _ in (0, 1)], 1) * np.exp(-ti / 0.5)[:, None]
    ir[: int(0.03 * SR)] = 0; ir /= np.sqrt((ir ** 2).sum(0))
    send = st["strings"] * 0.3 + st["pads"] * 0.45 + st["brass"] * 0.32 + st["choir"] * 0.55 + st["piano"] * 0.4 + st["perc"] * 0.12
    wet = np.stack([fftconv(send[:, c], ir[:, c]) for c in (0, 1)], 1) * 0.55
    duck = (0.75 + 0.25 * sc)[:, None]
    mix = (st["perc"] + st["strings"] * duck + st["brass"] + st["choir"] * duck + st["pads"] * duck + st["piano"] + wet +
           (sub + kick_layer)[:, None])
    a0, a1 = int(B(43.5) * SR), int(B(44) * SR)
    mix[a0:a1] = wet[a0:a1] * 0.5                          # the dead stop before „Skipped.“: only the hall rings
    mix *= 0.9 / np.percentile(np.abs(mix), 99.9)
    return np.tanh(mix * 1.05) / np.tanh(1.05)
