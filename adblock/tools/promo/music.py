#!/usr/bin/env python3
"""Музиката на клипа за YouTube — композирана и синтезирана в код (без записи, без лицензи, като в boy/).

Ла минор, 120 bpm, мрежата тръгва от t0 (2.4 s — първият удар в клипа). Хармонията i–VI–iv–V (Am F Dm E).
Инструменти: kick/clap/хетове/crash и ролки; sub + изкривен reese бас с sidechain; supersaw стабове и падове;
водеща мелодия с glide и ping-pong ехо; FM арпеджио; реверб чрез конволюция. Аранжиментът следва сцените:
интро → drop → стабове върху плочките → drop със стабове → half-time и пауза преди „Skipped.“ → тиха
сцена със сравнението (без барабани) → build → последният drop → финален акорд.
Вика се от audio.py, когато cut-ът има "music". Изисква само numpy.
"""
import numpy as np

SR = 48000
CHORDS = {  # voicing (MIDI), reese root
    "Am": ([57, 60, 64], 45), "F": ([57, 60, 65], 41), "Dm": ([57, 62, 65], 38), "E": ([56, 59, 64], 40), "C": ([55, 60, 64], 36),
}
PROG = ["Am", "F", "Dm", "E"]
LEAD = {  # (16th step, length in 16ths, MIDI) per bar of the hook
    "A": [(0, 2, 81), (2, 1, 79), (3, 1, 76), (4, 2, 77), (6, 2, 76), (8, 3, 72), (11, 1, 74), (12, 2, 76), (14, 2, 72)],
    "B": [(0, 2, 77), (2, 1, 76), (3, 1, 72), (4, 2, 74), (6, 2, 72), (8, 4, 69), (12, 4, 72)],
    "C": [(0, 2, 77), (2, 1, 74), (3, 1, 69), (4, 2, 72), (6, 2, 74), (8, 3, 77), (11, 1, 76), (12, 4, 74)],
    "D": [(0, 2, 76), (2, 1, 80), (3, 1, 83), (4, 4, 80), (8, 2, 76), (10, 2, 74), (12, 4, 71)],
}
BASS_STEPS = [0, 3, 6, 8, 11, 13, 14]       # the reese riff (16ths), octave up on 6 and 14
HATS_VEL = [0.55, 0.25, 0.8, 0.3] * 4


def hz(m):
    return 440.0 * 2 ** ((np.asarray(m, float) - 69) / 12)


def band(x, lo, hi):
    """FFT band-pass with soft edges (lo=0: low-pass), along axis 0."""
    n = len(x)
    if n < 8:
        return x
    X = np.fft.rfft(x, axis=0); f = np.fft.rfftfreq(n, 1 / SR)
    g = np.clip((f - lo * 0.7) / (lo * 0.3 + 1e-9), 0, 1) if lo > 0 else np.ones_like(f)
    g = g * np.clip((hi * 1.3 - f) / (hi * 0.3), 0, 1)
    return np.fft.irfft(X * (g[:, None] if x.ndim == 2 else g), n, axis=0)


def fftconv(x, k):
    n = len(x) + len(k) - 1; m = 1 << (n - 1).bit_length()
    return np.fft.irfft(np.fft.rfft(x, m) * np.fft.rfft(k, m), m)[:len(x)]


def saw(f, n, ph0=0.0):
    """Band-limited saw (polyBLEP); f may be a constant or a per-sample array."""
    dt = np.broadcast_to(np.asarray(f, float) / SR, (n,)).copy()
    ph = (ph0 + np.cumsum(dt)) % 1.0
    y = 2 * ph - 1
    a = ph < dt; x = ph[a] / dt[a]; y[a] -= x + x - x * x - 1
    b = ph > 1 - dt; x = (ph[b] - 1) / dt[b]; y[b] -= x * x + x + x + 1
    return y


def adsr(n, a=0.004, d=0.15, s=0.7, r=0.03):
    t = np.arange(n) / SR; L = n / SR
    e = np.where(t < a, t / max(a, 1e-4), s + (1 - s) * np.exp(-(t - a) / max(d, 1e-4)))
    return e * np.clip((L - t) / max(r, 1e-4), 0, 1)


class Bus:
    def __init__(self, n):
        self.x = np.zeros((n, 2))

    def add(self, t0, sig, gain=1.0, pan=0.0):
        i0 = int(round(t0 * SR)); N = len(self.x)
        if i0 >= N or len(sig) == 0:
            return
        if i0 < 0:
            sig = sig[-i0:]; i0 = 0
        sig = sig[:N - i0]
        if sig.ndim == 2:
            self.x[i0:i0 + len(sig)] += sig * gain
            return
        l, r = np.cos((pan + 1) * np.pi / 4) * 1.4142, np.sin((pan + 1) * np.pi / 4) * 1.4142
        self.x[i0:i0 + len(sig), 0] += sig * gain * l
        self.x[i0:i0 + len(sig), 1] += sig * gain * r


def render(TL, n, seed=0xB0A7):
    rng = np.random.default_rng(seed)
    M = TL["music"]; t0 = M["t0"]; spb = 60 / M["bpm"]
    B = lambda b: t0 + b * spb                      # beat → seconds
    S16 = spb / 4

    def chord_at(b):                                # the bar's chord (Am F Dm E from bar 0)
        if 52 <= b < 64:                            # the quiet scene: Am F C E into the last drop
            return ["Am", "F", "C", "E"][int((b - 48) // 4) % 4]
        if 64 <= b < 71:
            return "Am" if b < 68 else ("Dm" if b < 69.5 else "E")
        return PROG[int(b // 4) % 4]

    # ---------- one-shots ----------
    def kick():
        k = int(0.45 * SR); t = np.arange(k) / SR
        f = 46 + 110 * np.exp(-t / 0.04) + 900 * np.exp(-t / 0.0025)
        body = np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-t / 0.3)
        click = band(rng.standard_normal(k), 1500, 9000) * np.exp(-t / 0.003) * 0.35
        return np.tanh((body + click) * 2.2) * 0.9

    def clap():
        k = int(0.55 * SR); t = np.arange(k) / SR
        nz = band(rng.standard_normal(k), 900, 4200)
        e = sum(np.exp(-np.maximum(t - d, 0) / 0.007) * (t >= d) for d in (0, 0.012, 0.024)) + 0.6 * np.exp(-np.maximum(t - 0.03, 0) / 0.13) * (t >= 0.03)
        body = np.sin(2 * np.pi * 195 * t) * np.exp(-t / 0.06) * 0.5 + np.sin(2 * np.pi * 330 * t) * np.exp(-t / 0.04) * 0.25
        return np.tanh((nz / (np.abs(nz).max() + 1e-9) * e * 0.9 + body) * 1.6)

    def hat(open_=False):
        k = int((0.35 if open_ else 0.08) * SR); t = np.arange(k) / SR
        nz = band(rng.standard_normal(k), 7000, 16000)
        ring = sum(np.sin(2 * np.pi * f * t) for f in (3250, 4870, 6620, 8130)) * 0.08
        return (nz / (np.abs(nz).max() + 1e-9) + ring) * np.exp(-t / (0.11 if open_ else 0.02))

    def crash():
        k = int(3.0 * SR); t = np.arange(k) / SR
        nz = band(rng.standard_normal(k), 3500, 16000)
        ring = sum(np.sin(2 * np.pi * f * t + rng.uniform(0, 6)) for f in (2830, 3710, 5150, 6390, 7930, 9120)) * 0.05
        return (nz / (np.abs(nz).max() + 1e-9) * 0.8 + ring) * np.exp(-t / 1.1) * np.clip(t / 0.002, 0, 1)

    K, C, H, HO, CR = kick(), clap(), hat(), hat(True), crash()
    drums, bass, sub, keys, lead, rev, sc_times = Bus(n), Bus(n), Bus(n), Bus(n), Bus(n), Bus(n), []

    def k_at(t, g=1.0):
        drums.add(t, K, g); sc_times.append((t, g))

    def groove(b0, b1, half=False, hats=True):
        b = b0
        while b < b1 - 1e-6:
            beat = b % 4
            if half:
                if abs(beat) < 1e-6 or abs(beat - 2.5) < 1e-6: k_at(B(b))
                if abs(beat - 2) < 1e-6: drums.add(B(b), C, 0.6); rev.add(B(b), C, 0.25)
            else:
                if abs(beat - round(beat)) < 1e-6: k_at(B(b))
                if abs(beat - 2.75) < 1e-6: k_at(B(b), 0.7)
                if abs(beat - 1) < 1e-6 or abs(beat - 3) < 1e-6: drums.add(B(b), C, 0.6); rev.add(B(b), C, 0.25)
                if abs(beat % 1 - 0.5) < 1e-6 and hats: drums.add(B(b), HO, 0.12, 0.25)
            if hats:
                step = int(round((b % 4) * 4)) % 16
                drums.add(B(b), H, 0.2 * HATS_VEL[step] * (1.0 if not half else 0.8), -0.2 if step % 2 else 0.15)
            b += 0.25

    def roll(b0, b1, g0=0.15, g1=0.6):
        b, i = b0, 0
        while b < b1 - 1e-6:
            x = (b - b0) / (b1 - b0)
            step = 0.5 if x < 0.4 else 0.25 if x < 0.75 else 0.125
            drums.add(B(b), C, g0 + (g1 - g0) * x ** 1.5, (-0.3 if i % 2 else 0.3) * x); rev.add(B(b), C, 0.1)
            b += step; i += 1

    # ---------- bass: sub + reese, note by note ----------
    def reese_note(t, m, dur, bright=0.0, g=1.0):
        k = int(dur * SR)
        if k < 32: return
        f = hz(m); tt = np.arange(k) / SR
        x = (saw(f * 2 ** (12 / 1200), k, rng.uniform()) + saw(f * 2 ** (-12 / 1200), k, rng.uniform()) + 0.6 * saw(f / 2, k, rng.uniform())) / 2.6
        e = np.clip(np.exp(-tt / 0.12) + bright, 0, 1)
        y = band(x, 30, 380) * (1 - e) + band(x, 30, 2600) * e
        y = band(np.tanh(y * 3.2), 30, 3800) * adsr(k, 0.004, 0.2, 0.85, 0.02)
        bass.add(t, y, 0.55 * g)
        sm = m - 12 if hz(m - 12) >= 40 else m
        s = np.sin(2 * np.pi * hz(sm) * tt + 0.3 * np.sin(2 * np.pi * hz(sm) * 2 * tt)) * adsr(k, 0.003, 0.3, 0.9, 0.02)
        sub.add(t, np.tanh(s * 1.4), 0.7 * g)

    def riff(b0, b1, oct_up=False, g=1.0):
        bar0 = int(b0 // 4) * 4
        for bar in range(bar0, int(np.ceil(b1 / 4)) * 4, 4):
            hits = [bar + s / 4 for s in BASS_STEPS]
            for i, h in enumerate(hits):
                if h < b0 - 1e-6 or h >= b1 - 1e-6: continue
                nxt = min(hits[i + 1] if i + 1 < len(hits) else bar + 4, b1)
                m = CHORDS[chord_at(h)][1] + (12 if BASS_STEPS[i] in (6, 14) or (oct_up and i % 2) else 0)
                reese_note(B(h), m, (nxt - h) * spb * 0.92, g=g)

    # ---------- keys: supersaw stabs and pads, FM arpeggio ----------
    DET = [-22, -14, -6, 0, 6, 14, 22]

    def supersaw(t, notes, dur, a, d, s, r, cut, g, bus=keys):
        k = int(dur * SR)
        out = np.zeros((k, 2))
        for m in notes:
            for j, c in enumerate(DET):
                v = saw(hz(m) * 2 ** (c / 1200), k, rng.uniform())
                pan = (j - 3) / 3 * 0.7
                out[:, 0] += v * np.cos((pan + 1) * np.pi / 4); out[:, 1] += v * np.sin((pan + 1) * np.pi / 4)
        out = band(out / (len(notes) * 4), 90, cut) * adsr(k, a, d, s, r)[:, None]
        bus.add(t, out, g); rev.add(t, out, g * 0.6)

    def stabs(b0, b1, g=1.0):
        b = b0
        while b < b1 - 1e-6:
            if int(round((b % 4) * 4)) in (0, 3, 6, 10, 12):
                notes = [m + 12 for m in CHORDS[chord_at(b)][0]]
                supersaw(B(b), notes + [notes[0] - 12], 0.36, 0.003, 0.16, 0.18, 0.05, 6500, 3.0 * g)
            b += 0.25

    def pad(ta, tb, name, cut=1800, a=0.5, g=1.0):
        supersaw(ta, CHORDS[name][0] + [CHORDS[name][0][0] - 12], tb - ta, a, 0.8, 0.85, 0.6, cut, 0.45 * g)

    def arp(b0, b1, g=1.0):
        b, i = b0, 0
        while b < b1 - 1e-6:
            notes = CHORDS[chord_at(b)][0]
            m = (notes + [notes[0] + 12])[[0, 1, 2, 3, 2, 1, 3, 2][i % 8]] + 12
            k = int(0.42 * SR); tt = np.arange(k) / SR; f = hz(m)
            y = np.sin(2 * np.pi * f * tt + 2.4 * np.exp(-tt / 0.07) * np.sin(2 * np.pi * f * 2 * tt)) * np.exp(-tt / 0.22) * np.clip(tt / 0.002, 0, 1)
            pan = 0.45 * np.sin(i * 0.9)
            keys.add(B(b), y, 0.16 * g * (0.55 + 0.45 * ((b - b0) / max(1e-6, b1 - b0))), pan); rev.add(B(b), y, 0.12 * g, -pan)
            b += 0.25; i += 1

    # ---------- lead: one continuous line per phrase, with glide ----------
    def phrase(b0, bars, g=1.0, octave=False):
        ta, L = B(b0), int(len(bars) * 4 * spb * SR)
        target = np.full(L, np.nan); gate = np.zeros(L)
        for j, name in enumerate(bars):
            for (st, ln, m) in LEAD[name]:
                i0 = int((j * 4 + st / 4) * spb * SR); i1 = int((j * 4 + (st + ln) / 4) * spb * SR)
                target[i0:i1] = np.log(hz(m)); gate[i0:i1 - int(0.012 * SR)] = 1
        idx = np.where(~np.isnan(target), np.arange(L), 0); np.maximum.accumulate(idx, out=idx)
        target = target[idx]; target[np.isnan(target)] = np.log(hz(69))
        kern = np.exp(-np.arange(int(0.12 * SR)) / SR / 0.018); kern /= kern.sum()
        pad_ = np.concatenate([np.full(len(kern), target[0]), target])
        f = np.exp(fftconv(pad_, kern)[len(kern):]) * (1 + 0.004 * np.sin(2 * np.pi * 5.6 * np.arange(L) / SR))
        gk = np.exp(-np.arange(int(0.01 * SR)) / SR / 0.004); gk /= gk.sum()
        env = np.clip(fftconv(gate, gk), 0, 1)
        x = 0.5 * saw(f * 1.004, L) + 0.5 * saw(f / 1.004, L) + 0.3 * (saw(f, L) - saw(f, L, 0.5)) + 0.25 * np.sin(np.cumsum(2 * np.pi * f / 2 / SR))
        if octave: x += 0.35 * saw(f * 2, L)
        y = band(np.tanh(x * 1.3), 120, 5200) * env * 0.55 * g
        lead.add(ta, y); rev.add(ta, y, 0.5)
        for rep in range(1, 5):                     # ping-pong echo, a dotted eighth apart
            d = rep * 0.75 * spb
            lead.add(ta + d, band(y, 300, 3500), 0.33 ** rep, -0.8 if rep % 2 else 0.8)

    # ================= the arrangement =================
    # intro (0 → t0): a dark swell, then a snare roll into the first drop
    pad(0.0, t0 + 0.2, "Am", cut=900, a=0.6, g=0.9)
    sub.add(0.0, np.tanh(np.sin(2 * np.pi * 55 * np.arange(int((t0 + 0.1) * SR)) / SR) * 1.2) * adsr(int((t0 + 0.1) * SR), 0.4, 1, 1, 0.08), 0.5)
    roll(-2.0, 0.0, 0.08, 0.55)
    for t in (B(0), B(24), B(44), B(64)):
        drums.add(t, CR, 0.32, 0.2); rev.add(t, CR, 0.2)
    # drop A — the hook (YouTube, trackers)
    groove(0, 20); riff(0, 20); phrase(0, ["A", "B", "C", "D", "A"])
    for bar in range(0, 20, 4):                    # a dark bed under the hook, so the harmony is there
        pad(B(bar), B(bar + 4), chord_at(bar), cut=2400, a=0.05, g=0.55)
    # the 21 tiles: no groove, a bass stab on every broken column, the filter opening up
    for i, b in enumerate(np.arange(21, 24.01, 0.5)):
        k_at(B(b), 0.85); reese_note(B(b), 45 + (12 if i % 2 else 0), 0.22, bright=i / 7, g=1.1)
        drums.add(B(b), C, 0.25 + 0.05 * i); rev.add(B(b), C, 0.15)
    roll(22, 24, 0.1, 0.45)
    # drop B — stabs (levels, lighter pages, who we stopped)
    groove(24, 41); riff(24, 41); stabs(24, 41)
    # half-time into the stitched-in ad, a dead stop, then „Skipped.“ lands on the downbeat
    groove(41, 43.5, half=True); riff(41, 43.5, g=0.9)
    groove(44, 48); riff(44, 48, oct_up=True); stabs(44, 48)
    roll(48, 49, 0.2, 0.4)
    # the measured scene: no drums — pads, an arpeggio, a slow sub; then the build
    pad(B(49), B(52), "Am", cut=1400, g=1.4); pad(B(52), B(56), "F", cut=1700, g=1.4); pad(B(56), B(60), "C", cut=2200, g=1.4); pad(B(60), B(63.5), "E", cut=3200, g=1.4)
    arp(50, 63.5)
    for (a, b) in ((49, 52), (52, 56), (56, 60), (60, 63.5)):
        m = CHORDS[chord_at(a)][1] - 12 if hz(CHORDS[chord_at(a)][1] - 12) >= 40 else CHORDS[chord_at(a)][1]
        k = int((b - a) * spb * SR); tt = np.arange(k) / SR
        sub.add(B(a), np.sin(2 * np.pi * hz(m) * tt) * adsr(k, 0.3, 1, 1, 0.2), 0.35)
    roll(60, 63.5, 0.05, 0.6)
    # the last drop
    groove(64, 71); riff(64, 71, oct_up=True); stabs(64, 71, g=1.1); phrase(64, ["A", "D"], g=1.05, octave=True)
    # the end card: one big chord and the sub, left to ring
    k_at(B(71), 1.0); drums.add(B(71), CR, 0.4); rev.add(B(71), CR, 0.3)
    supersaw(B(71), [45, 57, 64, 69, 72, 76], n / SR - B(71), 0.003, 1.2, 0.35, 1.6, 4200, 0.7)
    tt = np.arange(n - int(B(71) * SR)) / SR
    sub.add(B(71), np.tanh(np.sin(2 * np.pi * 55 * tt) * 1.3) * np.exp(-tt / 1.4), 0.8)

    # ---------- mix ----------
    sc = np.ones(n)                                  # sidechain: everything melodic breathes with the kick
    for (t, g) in sc_times:
        i = int(t * SR)
        if i >= n: continue
        L = min(int(0.35 * SR), n - i); e = 1 - 0.65 * g * np.exp(-np.arange(L) / SR / 0.1) * np.clip(np.arange(L) / (0.004 * SR), 0, 1)
        sc[i:i + L] = np.minimum(sc[i:i + L], e)
    irn = int(2.6 * SR); ti = np.arange(irn) / SR
    ir = np.stack([band(rng.standard_normal(irn), 150, 7000), band(rng.standard_normal(irn), 150, 7000)], 1) * np.exp(-ti / 0.42)[:, None]
    ir[: int(0.025 * SR)] = 0; ir /= np.sqrt((ir ** 2).sum(0))      # unit energy: the tail is as loud as what feeds it
    wet = np.stack([fftconv(rev.x[:, c], ir[:, c]) for c in (0, 1)], 1) * 0.4
    mix = drums.x * 0.75 + sub.x * (0.55 + 0.45 * sc)[:, None] * 0.7 + bass.x * sc[:, None] * 0.9 + keys.x * sc[:, None] * 0.9 + lead.x * (0.7 + 0.3 * sc)[:, None] * 0.9 + wet * 0.9
    # the dead stop before „Skipped.“ (only the reverb tail is left)
    a0, a1 = int(B(43.5) * SR), int(B(44) * SR)
    mix[a0:a1] = wet[a0:a1] * 0.5
    # the master: the loud 0.1 % touches the soft limiter, nothing else is squashed (the film's slams sit on top)
    mix *= 0.95 / np.percentile(np.abs(mix), 99.9)
    return np.tanh(mix)
