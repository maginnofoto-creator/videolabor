"""Kleine Synthese-Engine für die Videolabor-Hintergrundmusik. Alles selbst erzeugt, keine Samples."""
import numpy as np
from scipy import signal

SR = 44100
rng = np.random.default_rng(7)


def mf(m):
    return 440.0 * 2 ** ((m - 69) / 12.0)


def tt(dur):
    return np.arange(int(dur * SR)) / SR


def env(n, a=0.005, r=0.05, sustain_len=None):
    """Einfache AR-Hüllkurve über n Samples (Attack am Anfang, Release am Ende)."""
    e = np.ones(n)
    na, nr = max(1, int(a * SR)), max(1, int(r * SR))
    na = min(na, n)
    e[:na] = np.linspace(0, 1, na)
    nr = min(nr, n)
    e[n - nr:] *= np.linspace(1, 0, nr)
    return e


def lp(x, fc, order=2):
    sos = signal.butter(order, min(fc, SR * 0.45), 'low', fs=SR, output='sos')
    return signal.sosfilt(sos, x, axis=-1)


def hp(x, fc, order=2):
    sos = signal.butter(order, fc, 'high', fs=SR, output='sos')
    return signal.sosfilt(sos, x, axis=-1)


def bp(x, lo, hi, order=2):
    sos = signal.butter(order, [lo, min(hi, SR * 0.45)], 'band', fs=SR, output='sos')
    return signal.sosfilt(sos, x, axis=-1)


def saw(f, t, maxf=6000, phase=0.0):
    """Bandbegrenzter Sägezahn (additiv bis maxf)."""
    k = int(max(1, min(60, maxf // f)))
    y = np.zeros_like(t)
    for i in range(1, k + 1):
        y += np.sin(2 * np.pi * i * f * t + phase * i) / i
    return y * (2 / np.pi)


def square(f, t, maxf=5000):
    k = int(max(1, min(40, maxf // f)))
    y = np.zeros_like(t)
    for i in range(1, k + 1, 2):
        y += np.sin(2 * np.pi * i * f * t) / i
    return y * (4 / np.pi)


class Mix:
    def __init__(self, dur):
        self.n = int(dur * SR) + SR * 4
        self.dry = np.zeros((2, self.n))
        self.rev = np.zeros((2, self.n))
        self.bus = {}

    def add(self, sig, t0, pan=0.0, gain=1.0, rev=0.0, bus=None):
        s = int(t0 * SR)
        if s >= self.n:
            return
        sig = sig[: self.n - s] * gain
        l, r = np.cos((pan + 1) * np.pi / 4), np.sin((pan + 1) * np.pi / 4)
        target = self.dry if bus is None else self.bus.setdefault(bus, np.zeros((2, self.n)))
        if sig.ndim == 1:
            target[0, s:s + len(sig)] += sig * l * 1.414
            target[1, s:s + len(sig)] += sig * r * 1.414
            if rev:
                self.rev[0, s:s + len(sig)] += sig * l * rev
                self.rev[1, s:s + len(sig)] += sig * r * rev
        else:
            target[:, s:s + sig.shape[1]] += sig
            if rev:
                self.rev[:, s:s + sig.shape[1]] += sig * rev

    def render(self, decay=2.2, rev_lp=6000, duck=None, duck_bus=(), master_lp=None, drive=1.0):
        out = self.dry.copy()
        for name, b in self.bus.items():
            if duck is not None and name in duck_bus:
                b = b * duck[None, : b.shape[1]]
            out += b
        if np.abs(self.rev).max() > 0:
            ir_len = int(decay * SR)
            tir = np.arange(ir_len) / SR
            irs = []
            for ch in range(2):
                ir = rng.standard_normal(ir_len) * np.exp(-tir * 6.9 / decay)
                ir[: int(0.012 * SR)] = 0  # kleines Pre-Delay
                irs.append(lp(ir, rev_lp))
            wet = np.stack([signal.fftconvolve(self.rev[c], irs[c])[: self.n] for c in range(2)])
            wet = hp(wet, 180)
            out += wet / np.sqrt(np.sum(irs[0] ** 2)) * 0.6
        out = hp(out, 28)
        if master_lp:
            out = lp(out, master_lp)
        out = np.tanh(out * drive) / np.tanh(drive)
        return out


def duck_curve(n, kicks, depth=0.6, rel=0.18):
    """Sidechain-Pumpen: Lautstärke geht bei jedem Kick runter."""
    g = np.ones(n)
    tr = np.arange(int(rel * 2.5 * SR)) / SR
    shape = 1 - depth * np.exp(-tr / rel * 2.2)
    for k in kicks:
        s = int(k * SR)
        e = min(n, s + len(shape))
        g[s:e] = np.minimum(g[s:e], shape[: e - s])
    return g


# ---------- Instrumente ----------
def rhodes(m, dur, vel=1.0):
    f = mf(m)
    t = tt(dur + 0.6)
    I = 1.3 * np.exp(-t * 3.0) + 0.12
    y = np.sin(2 * np.pi * f * t + I * np.sin(2 * np.pi * f * t))
    y += 0.12 * np.sin(2 * np.pi * 7.02 * f * t) * np.exp(-t * 9)  # leichter Glockenton
    a = np.exp(-t * 0.9)
    rel = np.ones_like(t)
    nr = int(dur * SR)
    rel[nr:] = np.exp(-(t[nr:] - dur) * 9)
    return y * a * rel * env(len(t), 0.004, 0.02) * vel * 0.35


def epiano_chord(notes, dur, vel=1.0, spread=0.012):
    out = np.zeros(int((dur + 0.6 + spread * len(notes)) * SR))
    for i, m in enumerate(notes):
        s = int(i * spread * SR)
        x = rhodes(m, dur, vel * (0.9 + 0.2 * rng.random()))
        out[s:s + len(x)] += x
    return out


def piano(m, dur, vel=1.0):
    f = mf(m)
    t = tt(dur + 1.2)
    y = np.zeros_like(t)
    for k in range(1, 9):
        fk = f * k * (1 + 0.0004 * k * k)
        if fk > 12000:
            break
        y += np.sin(2 * np.pi * fk * t) / k ** 1.25 * np.exp(-t * (0.7 + 0.55 * k))
    nr = int(dur * SR)
    y[nr:] *= np.exp(-(t[nr:] - dur) * 7)
    return y * env(len(t), 0.002, 0.05) * vel * 0.3


def pad(notes, dur, att=0.9, rel=1.3, cutoff=1800, det=0.006, voices=3, bright=0.0):
    t = tt(dur + rel)
    y = np.zeros_like(t)
    for m in notes:
        f = mf(m)
        for v in range(voices):
            d = (v - (voices - 1) / 2) * det
            y += saw(f * (1 + d), t, maxf=cutoff * 2, phase=rng.random() * 6.28)
    y = lp(y, cutoff * (1 + bright))
    e = np.ones_like(t)
    na = int(att * SR)
    e[:na] = np.linspace(0, 1, na) ** 1.5
    nr = int(dur * SR)
    e[nr:] = np.linspace(1, 0, len(t) - nr) ** 2
    return y * e * 0.08 / np.sqrt(len(notes))


def supersaw(notes, dur, cutoff=5000, voices=7, det=0.012, att=0.01, rel=0.2):
    t = tt(dur + rel)
    y = np.zeros_like(t)
    for m in notes:
        f = mf(m)
        for v in range(voices):
            d = (v - (voices - 1) / 2) / ((voices - 1) / 2) * det
            y += saw(f * (1 + d), t, maxf=cutoff * 1.5, phase=rng.random() * 6.28)
    y = lp(y, cutoff)
    return y * env(len(t), att, rel) * 0.05 / np.sqrt(len(notes))


def pluck(m, dur=1.5, decay=0.996, bright=0.5):
    """Karplus-Strong-Zupfton (Gitarre/Harfe-artig)."""
    f = mf(m)
    N = int(SR / f)
    n = int(dur * SR)
    x = np.zeros(n)
    burst = rng.uniform(-1, 1, N)
    burst = lp(burst, 2000 + 8000 * bright)
    x[:N] = burst
    a = np.zeros(N + 2)
    a[0] = 1
    a[N] = -0.5 * decay
    a[N + 1] = -0.5 * decay
    y = signal.lfilter([1.0], a, x)
    return y * env(n, 0.001, 0.05) * 0.5


def bass(m, dur, kind='sine', drive=1.5, cutoff=900):
    f = mf(m)
    t = tt(dur + 0.05)
    if kind == 'sine':
        y = np.sin(2 * np.pi * f * t) + 0.25 * np.sin(2 * np.pi * 2 * f * t)
    else:
        y = saw(f, t, maxf=cutoff * 2) * 0.7 + np.sin(2 * np.pi * f * t) * 0.6
        y = lp(y, cutoff)
    y = np.tanh(y * drive) / np.tanh(drive)
    return y * env(len(t), 0.004, 0.05) * 0.5


def lead(m, dur, kind='saw', vib=0.0, cutoff=4000):
    f = mf(m)
    t = tt(dur + 0.1)
    ph = 2 * np.pi * f * t + vib * np.sin(2 * np.pi * 5.5 * t) * np.minimum(1, t * 2)
    if kind == 'whistle':
        y = np.sin(ph) + 0.08 * np.sin(2 * ph)
    elif kind == 'square':
        y = sum(np.sin(k * ph) / k for k in range(1, 12, 2))
        y = lp(y, cutoff)
    else:
        y = sum(np.sin(k * ph) / k for k in range(1, 20))
        y = lp(y, cutoff)
    return y * env(len(t), 0.01, 0.08) * 0.25


def kick(lofi=False, hard=False):
    t = tt(0.5)
    fr = 48 + (140 if hard else 110) * np.exp(-t * 32)
    ph = 2 * np.pi * np.cumsum(fr) / SR
    y = np.sin(ph) * np.exp(-t * (7 if not lofi else 9))
    click = rng.standard_normal(len(t)) * np.exp(-t * 400) * (0.25 if hard else 0.12)
    y = y + hp(click, 1500)
    if hard:
        y = np.tanh(y * 1.8)
    if lofi:
        y = lp(y, 2500)
    return y * 0.9


def snare(lofi=False):
    t = tt(0.35)
    n = bp(rng.standard_normal(len(t)), 1200, 8000) * np.exp(-t * 17)
    tone = np.sin(2 * np.pi * 185 * t) * np.exp(-t * 28) * 0.6
    y = n * 0.8 + tone
    if lofi:
        y = lp(y, 4500)
    return y * 0.55


def clap():
    t = tt(0.4)
    noise = bp(rng.standard_normal(len(t)), 900, 3500)
    e = np.zeros_like(t)
    for d in (0, 0.011, 0.022):
        s = int(d * SR)
        e[s:] += np.exp(-(t[s:] - d) * 90)
    e += np.exp(-np.maximum(0, t - 0.03) * 14) * (t > 0.03) * 0.5
    return noise * e * 0.5


def hat(open_=False, lofi=False):
    t = tt(0.4 if open_ else 0.08)
    y = hp(rng.standard_normal(len(t)), 7000) * np.exp(-t * (11 if open_ else 70))
    if lofi:
        y = lp(y, 9000)
    return y * 0.22


def shaker():
    t = tt(0.12)
    y = bp(rng.standard_normal(len(t)), 4000, 11000) * (np.sin(np.pi * t / 0.12) ** 2)
    return y * 0.12


def tom(m=40, dur=1.2, hard=1.0):
    t = tt(dur)
    fr = mf(m) * (1 + 0.6 * np.exp(-t * 20))
    ph = 2 * np.pi * np.cumsum(fr) / SR
    y = np.sin(ph) * np.exp(-t * 3.2) + lp(rng.standard_normal(len(t)), 900) * np.exp(-t * 14) * 0.5
    return np.tanh(y * 1.5 * hard) * 0.7


def crash(dur=2.5):
    t = tt(dur)
    return hp(rng.standard_normal(len(t)), 4500) * np.exp(-t * 1.6) * 0.18


def riser(dur):
    t = tt(dur)
    n = rng.standard_normal(len(t))
    out = np.zeros_like(t)
    seg = int(0.05 * SR)
    for s in range(0, len(t), seg):
        fc = 400 + 9000 * (s / len(t)) ** 2
        out[s:s + seg] = bp(n[max(0, s - 2000):s + seg], fc * 0.7, fc * 1.4)[-len(out[s:s + seg]):]
    sweep = np.sin(2 * np.pi * np.cumsum(200 + 800 * (t / dur) ** 2) / SR) * 0.15
    return (out * 0.5 + sweep) * (t / dur) ** 2


def swell(dur):
    t = tt(dur)
    return hp(rng.standard_normal(len(t)), 3000) * (t / dur) ** 3 * 0.2


def vinyl(dur):
    t = tt(dur)
    hiss = lp(rng.standard_normal(len(t)), 5000) * 0.006
    cr = np.zeros(len(t))
    idx = rng.integers(0, len(t), int(dur * 9))
    cr[idx] = rng.uniform(-1, 1, len(idx)) * rng.uniform(0.05, 0.35, len(idx))
    cr = bp(cr, 800, 6000)
    return hiss + cr * 0.5
