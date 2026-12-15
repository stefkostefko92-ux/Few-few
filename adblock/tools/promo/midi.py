#!/usr/bin/env python3
"""MIDI → audio for the promo score: a minimal Standard MIDI File writer and FluidSynth.

The instruments are recorded samples, not oscillators: the MuseScore General soundfont (MIT; its ensemble
strings are VSCO 2 CE recordings, CC0; the grand piano is public domain) played by FluidSynth. Install:
    apt-get install fluidsynth musescore-general-soundfont
or point SOUNDFONT at another .sf2/.sf3 and FLUIDSYNTH at the binary. Rendering is deterministic.
"""
import os, shutil, struct, subprocess, tempfile, wave
import numpy as np

SR = 48000
SOUNDFONTS = ["/usr/share/sounds/sf3/MuseScore_General_Full.sf3", "/usr/share/sounds/sf3/MuseScore_General.sf3",
              "/usr/share/sounds/sf2/FluidR3_GM.sf2"]


def soundfont():
    for p in [os.environ.get("SOUNDFONT")] + SOUNDFONTS:
        if p and os.path.exists(p):
            return p
    raise SystemExit("promo score: no soundfont — apt-get install fluidsynth musescore-general-soundfont (or set SOUNDFONT)")


def _vlq(n):
    b = [n & 0x7F]; n >>= 7
    while n:
        b.append((n & 0x7F) | 0x80); n >>= 7
    return bytes(reversed(b))


class Stem:
    """One instrument group: notes, programs and controller ramps on absolute seconds (960 ticks/s at 120 bpm)."""

    def __init__(self, name, rng):
        self.name, self.rng, self.ev = name, rng, []

    def _t(self, s):
        return max(0, int(round(s * 960)))

    def program(self, ch, prog, t=0.0, bank=0):
        if bank and ch != 9:  # bank select (MSB) before the program; channel 10 is the kit (bank 128 by itself)
            self.ev.append((self._t(t), 0, bytes([0xB0 | ch, 0, bank])))
            self.ev.append((self._t(t), 0, bytes([0xB0 | ch, 32, 0])))
        self.ev.append((self._t(t), 0, bytes([0xC0 | ch, prog])))

    def cc(self, ch, t, ctrl, val):
        self.ev.append((self._t(t), 1, bytes([0xB0 | ch, ctrl, max(0, min(127, int(val)))])))

    def ramp(self, ch, t0, t1, v0, v1, ctrl=11, step=0.05):
        k = max(1, int((t1 - t0) / step))
        for i in range(k + 1):
            self.cc(ch, t0 + (t1 - t0) * i / k, ctrl, v0 + (v1 - v0) * i / k)

    def note(self, ch, t, dur, n, vel, human=True):
        if human:  # a player is never on the grid to the sample, nor equally loud twice
            t += self.rng.uniform(-0.006, 0.006); vel += self.rng.integers(-8, 9)
        vel = max(1, min(127, int(vel)))
        self.ev.append((self._t(t), 2, bytes([0x90 | ch, n, vel])))
        self.ev.append((self._t(t + max(0.03, dur)), 0, bytes([0x80 | ch, n, 0])))

    def write(self, path):
        data, last = _vlq(0) + b"\xff\x51\x03" + (500000).to_bytes(3, "big"), 0
        for t, _, msg in sorted(self.ev, key=lambda e: (e[0], e[1])):
            data += _vlq(t - last) + msg; last = t
        data += _vlq(0) + b"\xff\x2f\x00"
        with open(path, "wb") as f:
            f.write(b"MThd" + struct.pack(">IHHH", 6, 0, 1, 480) + b"MTrk" + struct.pack(">I", len(data)) + data)

    def render(self, n):
        """→ float stereo (n, 2), dry (our own reverb comes later)."""
        fs = os.environ.get("FLUIDSYNTH") or shutil.which("fluidsynth")
        if not fs:
            raise SystemExit("promo score: fluidsynth not found — apt-get install fluidsynth (or set FLUIDSYNTH)")
        with tempfile.TemporaryDirectory() as d:
            mid, wav = os.path.join(d, self.name + ".mid"), os.path.join(d, self.name + ".wav")
            self.write(mid)
            subprocess.run([fs, "-ni", "-q", "-R", "0", "-C", "0", "-g", "0.5", "-r", str(SR), "-o", "synth.polyphony=512",
                            "-O", "s16", "-T", "wav", "-F", wav, soundfont(), mid], check=True, stdout=subprocess.DEVNULL)
            with wave.open(wav) as w:
                x = np.frombuffer(w.readframes(w.getnframes()), "<i2").astype(float).reshape(-1, w.getnchannels()) / 32768
        out = np.zeros((n, 2)); m = min(n, len(x)); out[:m] = x[:m, :2] if x.shape[1] >= 2 else np.repeat(x[:m], 2, 1)
        return out
