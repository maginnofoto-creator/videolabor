"""Die sechs Stücke der Videolabor-Musikbibliothek. Aufruf: python3 tracks.py <name|all>"""
import sys, subprocess, numpy as np
from scipy.io import wavfile
from synth import *


def chord_notes(root, kind, base=48):
    iv = {'maj7': [0, 4, 7, 11], 'm7': [0, 3, 7, 10], '7': [0, 4, 7, 10], 'maj9': [0, 4, 7, 11, 14], 'm9': [0, 3, 7, 10, 14],
          'maj': [0, 4, 7], 'min': [0, 3, 7], 'add9': [0, 4, 7, 14], 'madd9': [0, 3, 7, 14], '6': [0, 4, 7, 9], 'sus2': [0, 2, 7], '5': [0, 7, 12]}[kind]
    return [root + i for i in iv]


def voice(notes, lo=52, hi=72):
    """Akkordtöne in einen angenehmen Bereich legen."""
    out = []
    for n in notes:
        while n < lo: n += 12
        while n > hi: n -= 12
        out.append(n)
    return sorted(set(out))


# ---------------------------------------------------------------- 1 Lo-Fi Chill
def lofi():
    bpm = 78; b = 60 / bpm; bar = 4 * b; sw = 0.13 * b
    prog = [(53, 'maj9'), (52, 'm7'), (50, 'm9'), (48, 'maj9')]  # Fmaj9 Em7 Dm9 Cmaj9
    bars = 32; M = Mix(bars * bar)
    M.add(vinyl(bars * bar + 2), 0, gain=1.0)
    mel = [72, 74, 76, 79, 76, 74, 72, 69]
    for i in range(bars):
        t0 = i * bar; r, k = prog[i % 4]; ch = voice(chord_notes(r, k), 53, 76)
        sec = 'intro' if i < 4 else 'out' if i >= 28 else 'B' if 12 <= i < 20 else 'A'
        M.add(epiano_chord(ch, b * 1.6, 0.8), t0, pan=-0.1, rev=0.35, gain=1.8)
        M.add(epiano_chord(ch, b * 1.3, 0.6), t0 + 2.5 * b + sw, pan=0.1, rev=0.35, gain=1.8)
        if sec != 'intro':
            M.add(bass(r - 12, b * 1.8), t0, gain=0.7)
            M.add(bass(r - 12 + (7 if i % 2 else 12), b * 0.9), t0 + 2.5 * b + sw, gain=0.6)
        if sec in ('A', 'B'):
            for kb in (0, 1.5, 2.5): M.add(kick(lofi=True), t0 + kb * b + (sw if kb % 1 else 0), gain=0.9)
            for sb in (1, 3): M.add(snare(lofi=True), t0 + sb * b, gain=0.55, rev=0.15, pan=0.05)
            for h in range(8):
                M.add(hat(lofi=True), t0 + h * b / 2 + (sw if h % 2 else 0), pan=0.3, gain=0.5 + 0.35 * (h % 2 == 0) + 0.1 * rng.random())
        if sec == 'B':
            for j in range(4):
                n = mel[(i * 4 + j) % len(mel)]
                if rng.random() < 0.75:
                    M.add(rhodes(n, b * 0.8, 0.7), t0 + j * b + (sw if j % 2 else 0), pan=0.25, rev=0.5, gain=1.6)
    return M.render(decay=2.5, master_lp=8500, drive=1.2), 'Lo-Fi Chill'


# ---------------------------------------------------------------- 2 Sonnenuntergang (Ambient)
def sunset():
    bpm = 72; b = 60 / bpm; bar = 4 * b
    prog = [(57, 'madd9'), (53, 'maj7'), (48, 'add9'), (55, '6')]  # Am(add9) Fmaj7 C(add9) G6
    bars = 28; M = Mix(bars * bar)
    for i in range(bars):
        t0 = i * bar; r, k = prog[i % 4]; ch = voice(chord_notes(r, k), 55, 76)
        M.add(pad(ch, bar, att=1.2, rel=1.6, cutoff=1500), t0, rev=0.6, gain=1.3)
        M.add(bass(r - 24 if r - 24 >= 33 else r - 12, bar * 0.95), t0, gain=0.55)
        if i >= 2 and i < 26:
            arp = voice(chord_notes(r, k), 67, 88); seq = arp + arp[::-1][1:-1]
            for j in range(8):
                n = seq[j % len(seq)]
                pl = pluck(n, 1.6, 0.995, 0.35)
                M.add(pl, t0 + j * b / 2, pan=-0.35 + 0.7 * (j % 2), gain=0.55, rev=0.5)
                M.add(pl, t0 + j * b / 2 + 0.75 * b, pan=0.35 - 0.7 * (j % 2), gain=0.2, rev=0.6)  # Echo
        if 8 <= i < 24:
            for h in range(8): M.add(shaker(), t0 + h * b / 2, pan=0.4, gain=0.7 + 0.4 * (h % 2))
            for kb in (0, 2): M.add(kick(lofi=True), t0 + kb * b, gain=0.45)
    return M.render(decay=3.5, rev_lp=5000, drive=1.0), 'Sonnenuntergang'


# ---------------------------------------------------------------- 3 Sommer Groove (peppig)
def summer():
    bpm = 112; b = 60 / bpm; bar = 4 * b
    prog = [(55, 'maj'), (50, 'maj'), (52, 'min'), (48, 'maj')]  # G D Em C
    bars = 40; M = Mix(bars * bar)
    hook = [(0, 79, 0.5), (0.5, 81, 0.5), (1, 83, 1), (2.5, 81, 0.5), (3, 79, 1), (4, 76, 0.5), (4.5, 79, 0.5), (5, 81, 1.5), (6.5, 79, 0.5), (7, 76, 1)]
    for i in range(bars):
        t0 = i * bar; r, k = prog[i % 4]; ch = voice(chord_notes(r, k), 55, 72)
        sec = 'intro' if i < 2 else 'out' if i >= 36 else 'B' if (12 <= i < 20 or 28 <= i < 36) else 'A'
        # Gitarren-Skank auf den Offbeats
        for j in range(4):
            for q, n in enumerate(ch + [ch[0] + 12]):
                M.add(pluck(n, 0.35, 0.99, 0.7), t0 + j * b + b / 2 + q * 0.008, pan=0.4, gain=0.5, rev=0.12)
        M.add(epiano_chord(ch, bar * 0.95, 0.45), t0, pan=-0.3, rev=0.2, gain=0.8)
        if sec != 'intro':
            bl = [(0, 0, 0.45), (0.75, 12, 0.2), (1.5, 7, 0.4), (2, 0, 0.45), (2.75, 12, 0.2), (3.5, 7, 0.4)]
            for p, iv, d in bl: M.add(bass(r - 12 + iv, d * b * 1.6, 'saw', 1.8, 700), t0 + p * b, gain=0.75)
            for kb in (0, 2, 3.5): M.add(kick(), t0 + kb * b, gain=0.85)
            for sb in (1, 3): M.add(clap(), t0 + sb * b, gain=0.6, rev=0.2)
            for h in range(16): M.add(hat(), t0 + h * b / 4, pan=0.25, gain=0.35 + 0.35 * (h % 2 == 0))
        if sec == 'B':
            half = (i % 2) * 4
            for p, n, d in hook:
                if half <= p < half + 4:
                    M.add(lead(n, d * b * 0.9, 'whistle', vib=0.6), t0 + (p - half) * b, pan=0.05, gain=0.8, rev=0.35)
        if sec == 'intro':
            for h in range(8): M.add(hat(), t0 + h * b / 2, pan=0.25, gain=0.45)
        if i in (4, 12, 20, 28): M.add(crash(), t0, gain=0.6, pan=-0.2)
    return M.render(decay=1.8, drive=1.3), 'Sommer Groove'


# ---------------------------------------------------------------- 4 Offroad Drive (peppig, rockig)
def offroad():
    bpm = 124; b = 60 / bpm; bar = 4 * b
    prog = [(52, '5'), (48, '5'), (55, '5'), (50, '5')]  # E5 C5 G5 D5
    bars = 48; M = Mix(bars * bar)
    riff = [76, 79, 81, 79, 76, 74, 76, 71]
    for i in range(bars):
        t0 = i * bar; r, k = prog[i % 4]; ch = chord_notes(r, k)
        sec = 'intro' if i < 8 else 'out' if i >= 44 else 'C' if (16 <= i < 24 or 32 <= i < 44) else 'V'
        if sec in ('intro', 'V'):
            for j in range(8):  # gedämpfte Achtel
                g = supersaw(ch, b * 0.35, cutoff=1400 if sec == 'intro' else 2200, voices=3, det=0.004)
                M.add(np.tanh(g * 10) * 0.18, t0 + j * b / 2, pan=-0.35 if j % 2 else 0.35, gain=0.9)
        else:
            g = supersaw(ch, bar * 0.98, cutoff=3200, voices=5, det=0.006, att=0.005)
            M.add(np.tanh(g * 9) * 0.2, t0, pan=-0.4, gain=0.9, rev=0.1)
            M.add(np.tanh(g * 9) * 0.2, t0 + 0.012, pan=0.4, gain=0.9, rev=0.1)
            for j in range(8):
                n = riff[j]
                M.add(lead(n, b * 0.45, 'saw', vib=0.3, cutoff=3500), t0 + j * b / 2, pan=0.1, gain=0.55, rev=0.25)
        if sec != 'intro' or i >= 4:
            for j in range(8): M.add(bass(r - 12, b * 0.42, 'saw', 2.5, 900), t0 + j * b / 2, gain=0.7)
        if sec != 'intro':
            for kb in (0, 1.5, 2, 3.5 if i % 2 else 2.75): M.add(kick(hard=True), t0 + kb * b, gain=0.9)
            for sb in (1, 3): M.add(snare(), t0 + sb * b, gain=0.75, rev=0.25)
            for h in range(8): M.add(hat(open_=(sec == 'C' and h % 2 == 1)), t0 + h * b / 2, pan=0.3, gain=0.6)
        elif i >= 4:
            for h in range(8): M.add(hat(), t0 + h * b / 2, pan=0.3, gain=0.5)
        if i in (8, 16, 24, 32, 44): M.add(crash(), t0, gain=0.9, pan=0.2)
        if i in (15, 31):
            for s in range(8): M.add(snare(), t0 + 2 * b + s * b / 4, gain=0.4 + s * 0.06)
    return M.render(decay=1.5, drive=1.6), 'Offroad Drive'


# ---------------------------------------------------------------- 5 Elektro (EDM)
def electro():
    bpm = 128; b = 60 / bpm; bar = 4 * b
    prog = [(57, 'min'), (53, 'maj'), (48, 'maj'), (55, 'maj')]  # Am F C G
    bars = 52; M = Mix(bars * bar)
    kicks = []
    for i in range(bars):
        t0 = i * bar; r, k = prog[i % 4]; ch = voice(chord_notes(r, k), 57, 76)
        sec = 'intro' if i < 8 else 'build' if i < 16 else 'drop' if i < 32 else 'break' if i < 40 else 'drop2' if i < 48 else 'out'
        if sec in ('intro', 'break', 'out'):
            M.add(pad(ch, bar, att=0.6, rel=0.8, cutoff=900 if sec == 'intro' else 1400), t0, rev=0.5, gain=1.2)
        if sec == 'build':
            cut = 800 + 4000 * ((i - 8) / 8)
            for j in range(8): M.add(supersaw(ch, b * 0.4, cutoff=cut, voices=5), t0 + j * b / 2, gain=0.9, rev=0.3, bus='saw')
            n = 4 if i < 12 else 8 if i < 15 else 16
            for s in range(n): M.add(snare(), t0 + s * bar / n, gain=0.25 + 0.35 * (i - 8) / 8, rev=0.2)
            if i == 12: M.add(riser(4 * bar), t0, gain=0.9, rev=0.3)
        if sec in ('drop', 'drop2'):
            M.add(supersaw(ch, bar * 0.98, cutoff=6000, voices=7, det=0.014), t0, gain=1.0, rev=0.25, bus='saw')
            M.add(supersaw([n + 12 for n in ch], bar * 0.98, cutoff=7000, voices=5, det=0.018), t0, gain=0.45, rev=0.3, bus='saw', pan=0.2)
            for j in range(4): M.add(bass(r - 24 if r - 24 >= 33 else r - 12, b * 0.45, 'saw', 2.2, 800), t0 + j * b + b / 2, gain=0.8, bus='bass')
            arp = ch + [ch[0] + 12]
            for j in range(16): M.add(lead(arp[j % len(arp)] + 12, b * 0.22, 'square', cutoff=5000), t0 + j * b / 4, gain=0.35, pan=-0.3 + 0.6 * (j % 2), rev=0.3)
        if sec in ('intro', 'drop', 'drop2', 'out') or (sec == 'build' and i < 15):
            for kb in range(4):
                if sec == 'out' and i >= 50: break
                M.add(kick(hard=True), t0 + kb * b, gain=0.95); kicks.append(t0 + kb * b)
        if sec in ('drop', 'drop2', 'intro', 'build'):
            for h in range(4): M.add(hat(open_=True), t0 + h * b + b / 2, pan=0.25, gain=0.45)
        if sec in ('drop', 'drop2'):
            for sb in (1, 3): M.add(clap(), t0 + sb * b, gain=0.6, rev=0.25)
        if i in (16, 40): M.add(crash(3), t0, gain=0.9)
    dc = duck_curve(M.n, kicks, depth=0.7)
    return M.render(decay=2.2, duck=dc, duck_bus=('saw', 'bass'), drive=1.5), 'Elektro Energie'


# ---------------------------------------------------------------- 6 Episch (Cinematic)
def epic():
    bpm = 90; b = 60 / bpm; bar = 4 * b
    prog = [(50, 'min'), (46, 'maj'), (53, 'maj'), (48, 'maj')]  # Dm Bb F C
    bars = 32; M = Mix(bars * bar)
    for i in range(bars):
        t0 = i * bar; r, k = prog[i % 4]; ch = voice(chord_notes(r, k), 50, 69)
        lvl = 0 if i < 4 else 1 if i < 12 else 2 if i < 20 else 3 if i < 28 else 4
        M.add(pad(ch, bar, att=1.4, rel=1.8, cutoff=2200 if lvl < 3 else 3200, voices=4, det=0.005), t0, rev=0.7, gain=1.5)
        M.add(bass(r - 12, bar * 0.95, 'saw', 1.2, 400), t0, gain=0.6)
        ost = voice(chord_notes(r, k), 62, 81); pat = [ost[0], ost[-1], ost[1], ost[-1]] if len(ost) > 2 else ost * 2
        if lvl >= 1 and lvl < 4:
            for j in range(8): M.add(piano(pat[j % 4] + (12 if lvl >= 2 else 0), b * 0.5, 0.7), t0 + j * b / 2, pan=0.2, rev=0.45, gain=0.9)
        if lvl >= 2 and lvl < 4:
            for tb in ((0, 2) if lvl == 2 else (0, 1.5, 2, 3, 3.5)): M.add(tom(38, 1.4), t0 + tb * b, gain=0.8, rev=0.35)
        if lvl == 3:
            M.add(supersaw([n + 12 for n in ch], bar * 0.95, cutoff=2600, voices=5, det=0.006, att=0.35, rel=0.6), t0, gain=0.8, rev=0.55)  # Bläser-artig
            for sb in (1, 3): M.add(snare(), t0 + sb * b, gain=0.4, rev=0.6)
        if i in (11, 19, 27): M.add(swell(bar), t0, gain=0.9, rev=0.3)
        if i in (12, 20, 28): M.add(crash(4), t0, gain=0.8)
        if lvl == 4: M.add(piano(pat[0], bar * 0.9, 0.6), t0, rev=0.6)
    return M.render(decay=3.2, rev_lp=5500, drive=1.15), 'Episch'


TRACKS = {'lofi': lofi, 'sunset': sunset, 'summer': summer, 'offroad': offroad, 'electro': electro, 'epic': epic}

if __name__ == '__main__':
    names = list(TRACKS) if sys.argv[1] == 'all' else sys.argv[1:]
    for nm in names:
        x, title = TRACKS[nm]()
        x = x / max(1e-9, np.abs(x).max()) * 0.9
        # Stille am Ende abschneiden (Hallreserve), dann Lautheit angleichen und weich ausblenden
        e = np.abs(x).max(0); last = np.nonzero(e > 0.002)[0][-1]; x = x[:, :last + SR // 2]
        wavfile.write(f'/home/claude/music/{nm}.wav', SR, (x.T * 32767).astype(np.int16))
        dur = x.shape[1] / SR
        subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', f'/home/claude/music/{nm}.wav', '-af', f'loudnorm=I=-16:TP=-1.5:LRA=11,afade=t=in:d=0.4,afade=t=out:st={dur - 3:.2f}:d=3', '-ar', '44100', '-c:a', 'libmp3lame', '-b:a', '160k', f'/home/claude/music/{nm}.mp3'], check=True)
        print(nm, title, round(dur, 1), 's')
