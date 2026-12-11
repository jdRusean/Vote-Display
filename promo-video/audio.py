"""Synthesizes the music bed and sound effects, places the voiceover, and writes build/mix.wav.

Everything is generated here from oscillators and noise; no samples or outside audio are used.
Timing comes from timeline.json so sounds land on the same moments as the picture.
"""
import json
import os

import numpy as np
from scipy.io import wavfile
from scipy.signal import butter, fftconvolve, sosfilt, sosfiltfilt

ROOT = os.path.dirname(os.path.abspath(__file__))
BUILD = os.path.join(ROOT, 'build')
TL = json.load(open(os.path.join(ROOT, 'timeline.json'), encoding='utf-8'))
SR = 48000
DUR = TL['duration']
N = int(SR * DUR)
rng = np.random.default_rng(11)


def tvec(sec):
    return np.arange(int(sec * SR)) / SR


def place(buf, sig, at, gain=1.0, pan=0.0):
    """Mix a mono or stereo signal into a stereo buffer at time `at` with constant-power pan."""
    i = int(at * SR)
    if i >= len(buf):
        return
    if sig.ndim == 1:
        left, right = np.cos((pan + 1) * np.pi / 4), np.sin((pan + 1) * np.pi / 4)
        sig = np.stack([sig * left, sig * right], axis=1) * np.sqrt(2)
    n = min(len(sig), len(buf) - i)
    buf[i:i + n] += sig[:n] * gain


def lp(x, hz, order=2):
    return sosfilt(butter(order, hz, 'low', fs=SR, output='sos'), x, axis=0)


def hp(x, hz, order=2):
    return sosfilt(butter(order, hz, 'high', fs=SR, output='sos'), x, axis=0)


def bp(x, lo, hi, order=2):
    return sosfilt(butter(order, [lo, hi], 'band', fs=SR, output='sos'), x, axis=0)


def note(name):
    names = {'C': 0, 'C#': 1, 'D': 2, 'D#': 3, 'E': 4, 'F': 5, 'F#': 6, 'G': 7, 'G#': 8, 'A': 9, 'A#': 10, 'B': 11}
    pitch, octave = name[:-1], int(name[-1])
    return 440.0 * 2 ** ((names[pitch] + 12 * (octave + 1) - 69) / 12)


def env_ar(n, attack, release):
    a = max(1, int(attack * SR))
    e = np.ones(n)
    e[:a] = np.linspace(0, 1, a)
    r = min(n, max(1, int(release * SR)))
    e[-r:] *= np.linspace(1, 0, r)
    return e


def reverb_ir(seconds=2.4, damp=3.2):
    t = tvec(seconds)
    ir = rng.standard_normal((len(t), 2)) * np.exp(-damp * t)[:, None]
    ir = lp(ir, 5200)
    ir[:int(.012 * SR)] *= np.linspace(0, 1, int(.012 * SR))[:, None]
    return ir / np.sqrt(np.sum(ir ** 2))


IR = reverb_ir()


def reverb(x, wet=.3):
    out = np.zeros_like(x)
    for ch in range(2):
        out[:, ch] = fftconvolve(x[:, ch], IR[:, ch])[:len(x)]
    return x * (1 - wet) + out * wet * 2.2


# ---------------------------------------------------------------- music
BPM = 96
BEAT = 60 / BPM
BAR = BEAT * 4  # 2.5 s
CHORDS = {
    'Fmaj9': ['F2', 'A3', 'C4', 'E4', 'G4'], 'Cadd9': ['C2', 'G3', 'C4', 'D4', 'E4'],
    'Am7': ['A1', 'A3', 'C4', 'E4', 'G4'], 'Fmaj7': ['F1', 'A3', 'C4', 'E4', 'F4'],
    'C': ['C2', 'G3', 'C4', 'E4', 'G4'], 'G': ['G1', 'G3', 'B3', 'D4', 'G4'], 'Csus': ['C2', 'G3', 'C4', 'F4', 'G4'],
}
PROG = ['Fmaj9', 'Cadd9'] + ['Am7', 'Fmaj7', 'C', 'G'] * 3 + ['Am7', 'Fmaj7', 'G', 'Fmaj7', 'C', 'C']
assert len(PROG) * BAR >= DUR


def section_level(t):
    """Overall build: gentle intro, growing showcase, fuller gameplay, quiet resolve."""
    pts = [(0, .55), (5, .6), (10, .66), (20, .74), (27.5, .8), (32.5, .95), (42.5, .95), (43.5, .72), (48.5, .6)]
    xs, ys = zip(*pts)
    return np.interp(t, xs, ys)


def pad():
    out = np.zeros((N, 2))
    for b, chord in enumerate(PROG):
        start = b * BAR
        length = BAR + 1.2
        t = tvec(length)
        cutoff = np.interp(start, [0, 10, 32, 42, 48], [900, 1200, 2200, 2400, 1400])
        voice = np.zeros((len(t), 2))
        for name in CHORDS[chord][1:]:
            f = note(name)
            for det, side in ((-.11, 0), (.0, None), (.12, 1)):
                ph = rng.uniform(0, 1)
                saw = 2 * ((f * (1 + det / 100) * t + ph) % 1) - 1
                if side is None:
                    voice += saw[:, None] * .5
                else:
                    voice[:, side] += saw * .8
        voice = lp(voice, cutoff, 2)
        e = env_ar(len(t), .9, 1.6)
        place(out, voice * e[:, None] * .045, start)
    return out


def bell(f, dur=2.2, bright=1.0):
    t = tvec(dur)
    s = (np.sin(2 * np.pi * f * t) * np.exp(-t * 2.2)
         + .5 * bright * np.sin(2 * np.pi * f * 2.756 * t) * np.exp(-t * 5)
         + .25 * bright * np.sin(2 * np.pi * f * 5.404 * t) * np.exp(-t * 9))
    s[:int(.004 * SR)] *= np.linspace(0, 1, int(.004 * SR))
    return s


def pluck(f, dur=.9):
    t = tvec(dur)
    s = (np.sin(2 * np.pi * f * t) + .35 * np.sin(2 * np.pi * 2 * f * t) * np.exp(-t * 8)
         + .2 * (2 * ((f * t) % 1) - 1) * np.exp(-t * 14))
    s *= np.exp(-t * 5.5)
    s[:int(.003 * SR)] *= np.linspace(0, 1, int(.003 * SR))
    return lp(s, 4200)


def arps():
    out = np.zeros((N, 2))
    pattern = [0, 1, 2, 3, 2, 1, 3, 2]
    for b, chord in enumerate(PROG):
        start = b * BAR
        if start < 5 or start >= 42.5:
            continue
        tones = [note(n) * 2 for n in CHORDS[chord][1:5]]
        for i in range(8):
            at = start + i * BEAT / 2
            if at < 5.5:
                continue
            f = tones[pattern[i] % len(tones)]
            g = np.interp(at, [5.5, 12, 20, 32.5, 42, 42.5], [.05, .07, .085, .11, .1, .0])
            place(out, pluck(f), at, g, pan=.35 if i % 2 else -.35)
    # ping-pong echo, dotted eighth
    d = int(BEAT * .75 * SR)
    echo = np.zeros_like(out)
    echo[d:, 0] = out[:-d, 1] * .35
    echo[d:, 1] = out[:-d, 0] * .35
    echo[2 * d:] += out[:-2 * d] * .12
    return out + lp(echo, 3000)


def bass():
    out = np.zeros((N, 2))
    for b, chord in enumerate(PROG):
        start = b * BAR
        if start < 12.5 or start >= 42.5:
            continue
        f = note(CHORDS[chord][0]) * (2 if note(CHORDS[chord][0]) < 50 else 1)
        for q in range(4):
            at = start + q * BEAT
            t = tvec(BEAT * .98)
            s = np.sin(2 * np.pi * f * t) + .18 * np.sin(2 * np.pi * 2 * f * t)
            e = (1 - np.exp(-t * 60)) * np.exp(-t * 1.6)
            g = np.interp(at, [12.5, 20, 32.5, 42.5], [.06, .09, .13, .13])
            place(out, s * e, at, g)
    return out


def kick():
    t = tvec(.45)
    f = 45 + 85 * np.exp(-t * 28)
    return np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-t * 9)


def snare():
    t = tvec(.35)
    s = bp(rng.standard_normal(len(t)), 1200, 6000) * np.exp(-t * 16) * .7 + np.sin(2 * np.pi * 190 * t) * np.exp(-t * 25) * .4
    return s


def hat():
    t = tvec(.09)
    return hp(rng.standard_normal(len(t)), 7000) * np.exp(-t * 55)


def drums():
    out = np.zeros((N, 2))
    k, sn, h = kick(), snare(), hat()
    b = 12.5
    while b < 42.5 - 1e-6:
        beat_in_bar = round((b % BAR) / BEAT)
        if b < 20:
            if beat_in_bar in (0, 2):
                place(out, k, b, .15)
        else:
            place(out, k, b, .2 if b >= 32.5 else .16)
            if b >= 27.5 and beat_in_bar in (1, 3):
                place(out, sn, b, .065 if b < 32.5 else .085, pan=.1)
        b += BEAT
    s = 15.0
    while s < 42.5 - 1e-6:
        sixteenth = round((s - 15.0) / (BEAT / 4))
        accent = .5 if sixteenth % 2 else 1.0
        g = np.interp(s, [15, 25, 32.5, 42.5], [.011, .018, .028, .03]) * accent
        place(out, h, s, g, pan=.4 if sixteenth % 2 else -.2)
        s += BEAT / 4
    return out


def riser(at, length, gain):
    t = tvec(length)
    x = rng.standard_normal(len(t))
    out = np.zeros(len(t))
    blocks = 40
    for i in range(blocks):
        a, b2 = i * len(t) // blocks, (i + 1) * len(t) // blocks
        center = 400 + 4200 * (i / blocks) ** 2
        out[a:b2] = bp(x, center * .7, min(center * 1.4, 20000))[a:b2]
    return out * (t / length) ** 2


def outro_bells():
    out = np.zeros((N, 2))
    seq = [(43.3, 'C5'), (43.65, 'E5'), (44.0, 'G5'), (44.35, 'C6'), (45.7, 'E6'), (45.7, 'G5'), (45.7, 'C5')]
    for at, n in seq:
        place(out, bell(note(n), 3.2, .7), at, .06, pan=rng.uniform(-.4, .4))
    return out


def music():
    m = pad() + arps() + bass() + drums() + outro_bells()
    place(m, riser(30.9, 1.6, 1), 30.9, .05)
    place(m, riser(39.4, 1.1, 1), 39.4, .03)
    m = reverb(m, .28)
    level = section_level(np.arange(N) / SR)
    return m * level[:, None] * 1.03


# ---------------------------------------------------------------- sound effects
def click():
    t = tvec(.06)
    s = hp(rng.standard_normal(len(t)), 2500) * np.exp(-t * 180) * .6 + np.sin(2 * np.pi * 2300 * t) * np.exp(-t * 120) * .5
    return s


def pop():
    t = tvec(.16)
    f = 520 + 520 * (1 - np.exp(-t * 30))
    return np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-t * 28) * (1 - np.exp(-t * 900))


def whoosh(strength):
    length = .95
    t = tvec(length)
    x = rng.standard_normal(len(t))
    blocks = 48
    y = np.zeros(len(t))
    for i in range(blocks):
        a, b2 = i * len(t) // blocks, (i + 1) * len(t) // blocks
        k = i / blocks
        center = 350 + 2200 * np.sin(np.pi * k) ** 1.5
        y[a:b2] = bp(x, center * .6, center * 1.6)[a:b2]
    e = np.sin(np.pi * np.clip(t / length, 0, 1)) ** 2
    pan = np.linspace(-.6, .6, len(t))
    stereo = np.stack([y * e * np.cos((pan + 1) * np.pi / 4), y * e * np.sin((pan + 1) * np.pi / 4)], axis=1) * np.sqrt(2)
    return stereo * strength


def tick(seed):
    r = np.random.default_rng(seed)
    t = tvec(.08)
    f = 1900 + r.uniform(-200, 400)
    return np.sin(2 * np.pi * f * t) * np.exp(-t * 60)


def chime():
    out = np.zeros((int(2.6 * SR), 2))
    for i, n in enumerate(['G5', 'C6', 'E6', 'G6']):
        place(out, bell(note(n), 2.2, 1.0), i * .065, .55, pan=-.3 + i * .2)
    t = tvec(.5)
    whomp = np.sin(2 * np.pi * (110 + 60 * np.exp(-t * 10)) * t) * np.exp(-t * 7)
    place(out, whomp, 0, .5)
    return out


def sparkle(seed, count=7, spread=.5):
    r = np.random.default_rng(seed)
    out = np.zeros((int((spread + 1.2) * SR), 2))
    for i in range(count):
        f = note('C7') * 2 ** (r.integers(0, 12) / 12)
        place(out, bell(f, 1.0, .4), r.uniform(0, spread), .14, pan=r.uniform(-.8, .8))
    return out


def shimmer(at, length):
    """Soft glassy tone that follows the intro linework being drawn."""
    t = tvec(length)
    f = 1046.5 * (1 + .5 * (t / length))
    s = np.sin(2 * np.pi * np.cumsum(f) / SR) * (.6 + .4 * np.sin(2 * np.pi * 7 * t)) * np.sin(np.pi * t / length) ** 2
    return s


def paste_snd():
    t = tvec(.18)
    return bp(rng.standard_normal(len(t)), 1500, 7000) * np.exp(-t * 40) * .5 + np.sin(2 * np.pi * 1400 * t) * np.exp(-t * 70) * .4


def success():
    out = np.zeros((int(1.8 * SR), 2))
    place(out, bell(note('E6'), 1.6, .5), 0, .5, pan=-.15)
    place(out, bell(note('B6'), 1.6, .5), .09, .45, pan=.15)
    return out


def sfx():
    out = np.zeros((N, 2))
    place(out, paste_snd(), TL['paste'], .1)
    place(out, success(), TL['connected'], .14)
    a, b2 = TL['rowScan']
    for i in range(5):
        place(out, tick(100 + i), a + (b2 - a) * i / 4 * .95, .025, pan=-.2 + i * .1)
    for s0 in TL['scrolls']:
        place(out, whoosh(.35), s0, .14)
    for c in TL['clicks']:
        place(out, click(), c, .16)
    for p in TL['pops']:
        place(out, pop(), p, .14)
    for at, strength in TL['whooshes']:
        place(out, whoosh(strength), at - .15, .2)
    for i, (te, _who) in enumerate(TL['votes']):
        place(out, tick(i), te, .03, pan=.45)
    place(out, shimmer(.4, 1.6), .4, .035, pan=-.2)
    place(out, shimmer(.7, 1.4) * .8, .7, .03, pan=.25)
    lc = TL['leaderChange']
    place(out, chime(), lc, .15, pan=.2)
    land_intro, land_game, land_outro = TL['crownLand']
    place(out, sparkle(3, 5, .35), land_intro - .05, .22)
    place(out, bell(note('C6'), 2.0, .6), land_intro, .1)
    place(out, sparkle(4, 6, .4), land_game, .16, pan=.3)
    place(out, sparkle(5, 9, .6), land_outro - .05, .26)
    return reverb(out, .22)


# ---------------------------------------------------------------- voiceover + ducking
def voiceover():
    out = np.zeros((N, 2))
    for item in TL['vo']:
        rate, data = wavfile.read(os.path.join(BUILD, 'vo', item['file']))
        assert rate == SR, rate
        x = data.astype(np.float64)
        if x.ndim > 1:
            x = x.mean(axis=1)
        x /= 32768.0 if data.dtype == np.int16 else 1.0
        x = hp(x, 90)
        x = x / (np.max(np.abs(x)) + 1e-9) * .7
        place(out, x, item['t'], 1.0)
    return out


def duck_curve(vo):
    level = np.abs(vo).mean(axis=1)
    win = int(.06 * SR)
    level = np.convolve(level, np.ones(win) / win, mode='same')
    active = (level > .01).astype(float)
    # attack ~80 ms, release ~450 ms
    out = np.zeros_like(active)
    a, r = np.exp(-1 / (.08 * SR)), np.exp(-1 / (.45 * SR))
    g = 0.0
    for i, v in enumerate(active):
        coef = a if v > g else r
        g = coef * g + (1 - coef) * v
        out[i] = g
    return out  # 0 = no speech, 1 = speaking


def main():
    os.makedirs(BUILD, exist_ok=True)
    vo = voiceover()
    m = music()
    talk = duck_curve(vo)[:, None]
    low = lp(m, 250)
    high = m - low
    high = high - .4 * bp(high, 1800, 4500)  # leave room for the voice's presence range
    m = low * (1 - .35 * talk) + high * (1 - .62 * talk)  # ~-4 dB lows, ~-8.5 dB mids/highs under speech
    fx = sfx()
    mix = m + fx + vo * 1.0
    t = np.arange(N) / SR
    mix *= np.clip((t - 0) / .3, 0, 1)[:, None]
    mix *= np.clip((DUR - t) / 1.2, 0, 1)[:, None]
    peak = np.max(np.abs(mix))
    mix = mix / peak * .89
    wavfile.write(os.path.join(BUILD, 'mix.wav'), SR, mix.astype(np.float32))
    for name, sig in (('music.wav', m), ('sfx.wav', fx), ('vo.wav', vo)):
        wavfile.write(os.path.join(BUILD, name), SR, (sig / peak * .89).astype(np.float32))
    print('peak before normalize', round(float(peak), 3))


if __name__ == '__main__':
    main()
