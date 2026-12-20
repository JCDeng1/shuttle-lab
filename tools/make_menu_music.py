"""Original menu loop for SHUTTLE LAB: arena drums + bass + stabs, 128 BPM, 16 bars, seamless loop."""
import numpy as np, subprocess
SR = 44100; BPM = 128.0; BEAT = 60.0 / BPM; BAR = 4 * BEAT; NBARS = 16
N = int(round(NBARS * BAR * SR))
L = np.zeros(N); R = np.zeros(N)
rng = np.random.default_rng(7)

def add(sig, t, pan=0.0, gain=1.0):
    i = int(round(t * SR)); n = len(sig)
    gl = gain * np.sqrt(0.5 * (1 - pan)); gr = gain * np.sqrt(0.5 * (1 + pan))
    idx = (np.arange(n) + i) % N            # wrap tails to the start -> seamless loop
    np.add.at(L, idx, sig * gl); np.add.at(R, idx, sig * gr)

def env(n, a, d):
    t = np.arange(n) / SR
    return np.minimum(1, t / max(a, 1e-4)) * np.exp(-t / d)

def kick():
    n = int(0.45 * SR); t = np.arange(n) / SR
    f = 48 + 110 * np.exp(-t * 28)
    ph = 2 * np.pi * np.cumsum(f) / SR
    s = np.sin(ph) * np.exp(-t * 7.5)
    click = rng.standard_normal(n) * np.exp(-t * 300) * 0.25
    return np.tanh(1.6 * (s + click))

def clap():
    n = int(0.35 * SR); t = np.arange(n) / SR
    noise = rng.standard_normal(n)
    # band-ish: differentiate twice for brightness
    b = np.diff(noise, prepend=0); b = b / np.max(np.abs(b))
    e = np.zeros(n)
    for k, o in enumerate([0, 0.011, 0.022]):
        i = int(o * SR); e[i:] += np.exp(-(t[: n - i]) * (95 if k < 2 else 16))
    return b * e * 0.55

def snare():
    n = int(0.3 * SR); t = np.arange(n) / SR
    tone = np.sin(2 * np.pi * 190 * t) * np.exp(-t * 30)
    nz = np.diff(rng.standard_normal(n), prepend=0) * np.exp(-t * 22)
    return 0.5 * tone + 0.35 * nz / 2

def hat(open_=False):
    n = int((0.22 if open_ else 0.06) * SR); t = np.arange(n) / SR
    nz = rng.standard_normal(n)
    hp = nz - np.convolve(nz, np.ones(6) / 6, mode='same')
    return hp * np.exp(-t * (14 if open_ else 70)) * 0.22

def tom(f0):
    n = int(0.6 * SR); t = np.arange(n) / SR
    f = f0 * (1 + 0.5 * np.exp(-t * 18))
    s = np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-t * 5.5)
    s += rng.standard_normal(n) * np.exp(-t * 60) * 0.15
    return np.tanh(1.4 * s) * 0.8

def bass(freq, dur):
    n = int(dur * SR); t = np.arange(n) / SR
    saw = 2 * ((t * freq) % 1) - 1
    sub = np.sin(2 * np.pi * freq * t)
    # crude low-pass via moving average
    k = 18; lp = np.convolve(saw, np.ones(k) / k, mode='same')
    s = 0.55 * lp + 0.7 * sub
    a = np.minimum(1, t / 0.005) * np.minimum(1, (dur - t) / 0.02)
    return np.tanh(1.3 * s) * a * 0.55

def stab(freqs, dur, bright=1.0):
    n = int(dur * SR); t = np.arange(n) / SR
    s = np.zeros(n)
    for f in freqs:
        for det in (-0.12, 0.0, 0.12):
            ff = f * 2 ** (det / 12)
            s += 2 * ((t * ff + rng.random()) % 1) - 1
    k = int(10 / bright) + 2
    s = np.convolve(s, np.ones(k) / k, mode='same')
    return s / len(freqs) / 3 * env(n, 0.004, 0.16) * 0.55

def riser(dur):
    n = int(dur * SR); t = np.arange(n) / SR
    nz = rng.standard_normal(n)
    hp = nz - np.convolve(nz, np.ones(4) / 4, mode='same')
    return hp * (t / dur) ** 2 * 0.35

A1 = 55.0
def note(semi): return A1 * 2 ** (semi / 12)
# progression (one chord per bar, 4-bar cycle): Am  F  C  G  -> i VI III VII in A minor
prog = [(0, [12, 15, 19]), (-4, [8, 12, 15]), (3, [10, 15, 19]), (-2, [10, 14, 17])]
prog = [(r, [n_ + 12 for n_ in ch]) for r, ch in prog]

K, C, S = kick(), clap(), snare()
for bar in range(NBARS):
    t0 = bar * BAR
    root, chord = prog[bar % 4]
    breakdown = bar in (12, 13)
    build = bar in (14, 15)
    taiko = 8 <= bar < 12
    # kick: four on the floor (breakdown: none; build: half-time then 8ths)
    if not breakdown:
        steps = range(0, 16, 4) if bar != 15 else range(0, 16, 2)
        for st in steps:
            add(K, t0 + st * BEAT / 4, 0, 0.95)
    # claps on 2 and 4
    if not breakdown:
        for st in (4, 12):
            add(C, t0 + st * BEAT / 4, 0.05, 0.8)
    # hats: 16ths with open hat on the off-beat
    if not breakdown:
        for st in range(16):
            o = st % 4 == 2
            add(hat(o), t0 + st * BEAT / 4, 0.35 if st % 2 else -0.25, 0.9 if o else (0.55 + 0.25 * (st % 2)))
    # bass ostinato: driving 8ths, octave jump on the "a"
    if not breakdown:
        for st in range(0, 16, 2):
            semi = root + (12 if st % 8 == 6 else 0)
            add(bass(note(semi), BEAT / 2 * 0.9), t0 + st * BEAT / 4, 0, 0.9)
    else:
        add(bass(note(root), BAR * 0.95), t0, 0, 0.6)
    # stabs: syncopated chord hits
    stab_steps = (0, 3, 6, 10, 12) if not breakdown else (0, 8)
    for st in stab_steps:
        add(stab([note(n_) for n_ in chord], 0.22, 0.6 if breakdown else 1.0), t0 + st * BEAT / 4, -0.2 if st % 2 else 0.2, 0.75)
    # taiko toms section
    if taiko:
        for st, f in ((0, 82), (3, 82), (6, 98), (8, 82), (10, 110), (11, 98), (14, 73)):
            add(tom(f), t0 + st * BEAT / 4, (-0.4 if f < 90 else 0.4), 0.8)
    # build: snare roll accelerating + riser
    if build:
        div = 4 if bar == 14 else 8
        for st in range(0, 16 * div // 4):
            g = 0.25 + 0.6 * (st / (16 * div / 4))
            add(S, t0 + st * BEAT / div, 0, g)
        if bar == 14:
            add(riser(2 * BAR), t0, 0, 0.8)
    # end-of-phrase tom fill into bars 4, 8
    if bar in (3, 7):
        for k, f in enumerate((130, 110, 98, 82)):
            add(tom(f), t0 + (12 + k) * BEAT / 4, 0.3 - 0.2 * k, 0.7)

mix = np.stack([L, R], 1)
# glue: gentle bus compression via tanh + normalise to -1 dBFS
mix = np.tanh(mix * 1.1)
mix /= np.max(np.abs(mix)) / 0.89
pcm = (mix * 32767).astype(np.int16)
import wave
with wave.open('/home/claude/music/menu_music.wav', 'wb') as w:
    w.setnchannels(2); w.setsampwidth(2); w.setframerate(SR); w.writeframes(pcm.tobytes())
print('seconds', N / SR)
