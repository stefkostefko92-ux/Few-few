#!/usr/bin/env python3
"""Звукът на промо клипа — генериран от код, като в boy/ (без записи, без лицензи).

Дъжд (филтриран шум, стерео), нисък дрон в ла минор, гръмотевица след всеки удар от
timeline.json (близкият удар — пукот почти веднага и дълъг тътен; далечният — само тътен,
по-късно). 48 kHz, 16 бита, стерео; пик −1 dBFS. Изисква numpy.
"""
import json, os, sys, wave
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
TL = json.load(open(os.path.join(HERE, "timeline.json")))
if len(sys.argv) > 2 and sys.argv[2] != "full":
    TL = {**TL, **TL["cuts"][sys.argv[2]]}
SR, DUR = 48000, TL["duration"]
N = int(SR * DUR)
rng = np.random.default_rng(0x5A17)

def band(x, lo, hi):
    """Band-pass by FFT (brick-wall with soft edges) — fast and exact enough for texture."""
    X = np.fft.rfft(x); f = np.fft.rfftfreq(len(x), 1 / SR)
    g = np.clip((f - lo * 0.7) / (lo * 0.3 + 1e-9), 0, 1) if lo > 0 else np.ones_like(f)
    g *= np.clip((hi * 1.3 - f) / (hi * 0.3), 0, 1)
    return np.fft.irfft(X * g, len(x))

t = np.arange(N) / SR
if TL.get("loop"):
    # a loop (the vertical cut): no fade at either end — only 10 ms against a click on the seam
    fade_in = np.clip(t / 0.01, 0, 1)
    fade_out = np.clip((DUR - t) / 0.01, 0, 1)
else:
    fade_in = np.clip(t / 2.5, 0, 1)
    fade_out = np.clip((DUR - t) / 1.6, 0, 1)
out = np.zeros((N, 2))

# rain: two decorrelated noise beds + sparse droplets
for ch in range(2):
    r = band(rng.standard_normal(N), 400, 9000) * 0.05 + band(rng.standard_normal(N), 90, 600) * 0.03
    drops = np.zeros(N); idx = rng.integers(0, N, int(DUR * 90)); drops[idx] = rng.uniform(0.2, 1, len(idx))
    drops = band(drops, 1500, 7000) * 0.35
    out[:, ch] += (r + drops) * fade_in * fade_out * TL.get("rain", 1.0)

# drone: A minor, slow swell, a little detune per channel
swell = 0.55 + 0.45 * np.sin(2 * np.pi * t / 24 - 1.2)
for f, a in ((55, 0.10), (82.41, 0.05), (110, 0.05), (130.81, 0.025), (164.81, 0.02)):
    for ch, d in ((0, 0.997), (1, 1.003)):
        out[:, ch] += a * np.sin(2 * np.pi * f * d * t + ch) * swell * fade_in * fade_out * TL.get("drone", 1.0)
# the score (only cuts that ask for it). Two sources:
#  - `music.file`: a recorded take (tools/promo/music/, with its provenance record) cut to the scenes by
#    `music.edit` — each segment copies [from, from+len) of the take to `at`, with equal-power fades of
#    `in`/`out` seconds straddling its edges, an optional low-pass (`lowpass` Hz) and `gain`. Cuts land on the
#    take's own bar grid, so the groove never stumbles. Decoded by ffmpeg (FFMPEG, else ffmpeg on PATH).
#  - otherwise tools/promo/music.py, composed in code.
def score_from_file(m, n):
    import subprocess
    exe = os.environ.get("FFMPEG") or "ffmpeg"
    raw = subprocess.run([exe, "-v", "error", "-i", os.path.join(HERE, "music", m["file"]), "-f", "f32le", "-ac", "2", "-ar", str(SR), "-"],
                         capture_output=True, check=True).stdout
    take = np.frombuffer(raw, np.float32).reshape(-1, 2).astype(np.float64)
    res = np.zeros((n, 2))
    for sg in m["edit"]:
        fi, fo = sg.get("in", 0.03), sg.get("out", 0.03)
        a = sg["at"] - fi / 2                                   # placed from here …
        src0 = sg["from"] - fi / 2                              # … reading the take from here
        length = sg["len"] + fi / 2 + fo / 2
        i0, s0, L = int(round(a * SR)), int(round(src0 * SR)), int(round(length * SR))
        if s0 < 0: i0, L, s0 = i0 - s0, L + s0, 0
        L = min(L, len(take) - s0, n - i0)
        if L <= 0: continue
        x = take[s0:s0 + L].copy()
        if sg.get("lowpass"):
            x = np.stack([band(x[:, c], 0, sg["lowpass"]) for c in range(2)], axis=1)
        k = np.arange(L) / SR
        env = np.ones(L)
        if fi > 0: env *= np.sin(np.clip(k / fi, 0, 1) * np.pi / 2)
        if fo > 0: env *= np.sin(np.clip((L / SR - k) / fo, 0, 1) * np.pi / 2)
        res[i0:i0 + L] += x * (env * sg.get("gain", 1.0))[:, None]
    return res

if TL.get("music"):
    if TL["music"].get("file"):
        out += score_from_file(TL["music"], N) * TL["music"].get("g", 1.0)
    else:
        import importlib.util
        _spec = importlib.util.spec_from_file_location("promo_music", os.path.join(HERE, "music.py"))
        _music = importlib.util.module_from_spec(_spec); _spec.loader.exec_module(_music)
        out += _music.render(TL, N) * TL["music"].get("g", 1.0)

# the end card: the chord opens up (in a loop it closes again before the seam)
end = np.clip((t - TL["scenes"][-2]) / 2.0, 0, 1) * (np.clip((DUR - t) / 0.45, 0, 1) if TL.get("loop") else fade_out)
for f in (220, 261.63, 329.63):
    out[:, 0] += 0.018 * np.sin(2 * np.pi * f * t) * end
    out[:, 1] += 0.018 * np.sin(2 * np.pi * f * 1.002 * t) * end

# thunder
for s in TL["strikes"]:
    p = s["p"]; near = p >= 0.9
    t0 = s["t"] + (0.14 if near else 0.55)
    L = int(SR * (4.2 if near else 3.2)); i0 = int(t0 * SR)
    if i0 >= N: continue
    L = min(L, N - i0); tt = np.arange(L) / SR
    rumble = band(rng.standard_normal(L), 25, 190 if near else 130)
    wob = 0.6 + 0.4 * np.abs(np.sin(2 * np.pi * tt * 1.3 + rng.uniform(0, 6))) * np.abs(np.sin(2 * np.pi * tt * 0.47 + rng.uniform(0, 6)))
    envl = (1 - np.exp(-tt / 0.06)) * np.exp(-tt / (1.3 if near else 1.0)) * wob
    snd = rumble / (np.abs(rumble).max() + 1e-9) * envl * (0.9 if near else 0.55) * p
    if near:  # the crack: a short bright tearing burst on top
        c = band(rng.standard_normal(L), 900, 8000) * np.exp(-tt / 0.09) * (tt < 0.5)
        snd += c / (np.abs(c).max() + 1e-9) * 0.35 * p
    pan = (s["x"] / TL["width"]) * 0.6 + 0.2   # the cut's own width (1080 in the vertical one)
    out[i0:i0 + L, 0] += snd * (1 - pan) * 1.4
    out[i0:i0 + L, 1] += snd * pan * 1.4

# one-off effects from the cut: the glass of the ad shattering, the dark beats of the claims
for fx in TL.get("sfx", []):
    i0 = int(fx["t"] * SR)
    if i0 >= N: continue
    if fx["type"] == "shatter":
        L = min(int(SR * 1.4), N - i0); tt = np.arange(L) / SR
        burst = band(rng.standard_normal(L), 2500, 14000) * np.exp(-tt / 0.05)        # the crack
        body = band(rng.standard_normal(L), 600, 5000) * np.exp(-tt / 0.18) * 0.5      # the pane giving way
        tinkle = np.zeros(L)                                                         # pieces landing
        for _ in range(26):
            k0 = int(rng.uniform(0.08, 1.1) * SR)
            if k0 >= L: continue
            f = rng.uniform(2800, 7800); n = min(int(SR * 0.09), L - k0); kt = np.arange(n) / SR
            tinkle[k0:k0 + n] += np.sin(2 * np.pi * f * kt) * np.exp(-kt / 0.022) * rng.uniform(0.15, 0.5) * np.exp(-k0 / SR / 0.6)
        snd = burst / (np.abs(burst).max() + 1e-9) * 0.75 + body / (np.abs(body).max() + 1e-9) * 0.35 + tinkle * 0.6
        out[i0:i0 + L, 0] += snd * 0.95; out[i0:i0 + L, 1] += snd * 1.05
    elif fx["type"] == "thump":
        L = min(int(SR * 0.6), N - i0); tt = np.arange(L) / SR
        f = 58 * np.exp(-tt / 0.25) + 34                                             # a falling sub hit
        snd = np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-tt / 0.16) * 0.8
        snd += band(rng.standard_normal(L), 80, 400) * np.exp(-tt / 0.03) * 0.25
        out[i0:i0 + L, 0] += snd; out[i0:i0 + L, 1] += snd
    elif fx["type"] == "slam":
        # the brutal hit: a sub drop (90 → 32 Hz), a saturated body and a hard transient on top
        g = fx.get("g", 1.0)
        L = min(int(SR * 1.6), N - i0); tt = np.arange(L) / SR
        f = 32 + 58 * np.exp(-tt / 0.12)
        sub = np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-tt / 0.55)
        body = np.tanh(band(rng.standard_normal(L), 60, 900) * 6) * np.exp(-tt / 0.07) * 0.55
        click = band(rng.standard_normal(L), 2000, 12000) * np.exp(-tt / 0.008) * 0.6
        snd = np.tanh((sub * 1.1 + body + click) * 1.6) * 0.85 * g
        out[i0:i0 + L, 0] += snd; out[i0:i0 + L, 1] += snd
    elif fx["type"] == "hit":
        # a short punch for each word that lands (kick + snap)
        g = fx.get("g", 1.0)
        L = min(int(SR * 0.45), N - i0); tt = np.arange(L) / SR
        f = 48 + 110 * np.exp(-tt / 0.03)
        kick = np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-tt / 0.14)
        snap = band(rng.standard_normal(L), 1200, 9000) * np.exp(-tt / 0.025) * 0.35
        snd = np.tanh((kick + snap) * 1.8) * 0.6 * g
        out[i0:i0 + L, 0] += snd; out[i0:i0 + L, 1] += snd
    elif fx["type"] == "riser":
        # tension into the hit at t: rising filtered noise + a rising tone, cut dead at t
        dur = fx.get("len", 1.6); g = fx.get("g", 1.0)
        a0 = max(0, int((fx["t"] - dur) * SR)); L = i0 - a0
        if L > 0:
            tt = np.arange(L) / SR; x = tt / dur
            nz = band(rng.standard_normal(L), 300, 9000) * x ** 2.2 * 0.22
            tone = np.sin(2 * np.pi * np.cumsum(180 + 900 * x ** 2) / SR) * x ** 3 * 0.12
            snd = (nz + tone) * g
            out[a0:i0, 0] += snd; out[a0:i0, 1] += snd
    elif fx["type"] == "glitch":
        # a few bit-crushed stutters (digital, not a flash: the picture glitch is a shift, not a strobe)
        g = fx.get("g", 1.0)
        L = min(int(SR * 0.32), N - i0)
        src = band(rng.standard_normal(L), 400, 7000)
        crushed = np.round(src * 3) / 3
        gate = ((np.arange(L) // int(SR * 0.04)) % 2 == 0).astype(float)
        snd = crushed * gate * np.exp(-np.arange(L) / SR / 0.2) * 0.35 * g
        out[i0:i0 + L, 0] += snd * 1.1; out[i0:i0 + L, 1] += snd * 0.9

# a driving beat (only cuts that ask for it): four-on-the-floor kick + a distorted bass on A, off-beat hats
bt = TL.get("beat")
if bt:
    spb = 60 / bt["bpm"]; g = bt.get("g", 1.0)
    for (b0, b1) in bt["spans"]:
        k = 0
        while b0 + k * spb < b1 - 0.05:
            tb = b0 + k * spb; i0 = int(tb * SR); L = min(int(SR * min(spb, 0.5)), N - i0)
            if L <= 0: break
            tt = np.arange(L) / SR
            f = 46 + 120 * np.exp(-tt / 0.025)
            kick = np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-tt / 0.16)
            bass_f = 55 * (1.5 if (k // 4) % 4 == 3 else 1.0)                    # A, and E every 4th bar
            ph = np.cumsum(np.full(L, bass_f)) / SR
            bass = np.tanh(((ph % 1) * 2 - 1) * 3) * np.clip(tt / 0.02, 0, 1) * np.exp(-tt / 0.3) * 0.32
            out[i0:i0 + L, 0] += (np.tanh(kick * 1.6) * 0.55 + bass) * g
            out[i0:i0 + L, 1] += (np.tanh(kick * 1.6) * 0.55 + bass) * g
            ih = int((tb + spb / 2) * SR); Lh = min(int(SR * 0.06), N - ih)
            if Lh > 0:
                hh = band(rng.standard_normal(Lh), 6000, 16000) * np.exp(-np.arange(Lh) / SR / 0.015) * 0.12 * g
                out[ih:ih + Lh, 0] += hh * 0.8; out[ih:ih + Lh, 1] += hh * 1.2
            k += 1

# the silence before a hit (everything ducks, then the slam lands on nothing)
for dk in TL.get("ducks", []):
    a0, a1 = int(dk["from"] * SR), int(dk["to"] * SR)
    if a0 >= N: continue
    a1 = min(a1, N); ramp = int(SR * 0.03)
    env = np.ones(N); env[a0:a1] = dk.get("level", 0.08)
    env[max(0, a0 - ramp):a0] = np.linspace(1, dk.get("level", 0.08), a0 - max(0, a0 - ramp))
    out *= env[:, None]

out = np.tanh(out * 1.2)                       # soft limiter
out *= 10 ** (-1 / 20) / np.abs(out).max()     # peak −1 dBFS
pcm = (out * 32767).astype("<i2")
path = sys.argv[1] if len(sys.argv) > 1 else os.path.join(HERE, "audio.wav")
with wave.open(path, "wb") as w:
    w.setnchannels(2); w.setsampwidth(2); w.setframerate(SR); w.writeframes(pcm.tobytes())
print("audio", path, f"{DUR}s")
