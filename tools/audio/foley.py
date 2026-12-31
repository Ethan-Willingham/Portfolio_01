"""Shared mono synthesis and mixing primitives for Sluice."""
import numpy as np

SR = 24000
TAU = 2 * np.pi


def times(dur):
    return np.arange(round(dur * SR)) / SR


def rms(x):
    return float(np.sqrt(np.mean(x * x)))


def texture(dur, rng, low=70, high=2200, slope=.35):
    """Circular filtered noise: no filter startup and no loop-edge discontinuity."""
    n = round(dur * SR)
    f = np.fft.rfftfreq(n, 1 / SR)
    color = (1 + (f / high) ** 6) ** -.5
    color *= 1 - (1 + (f / max(1, low)) ** 4) ** -1
    color *= np.maximum(f, 30) ** -slope
    z = np.fft.rfft(rng.normal(size=n)) * color
    z[0] = 0
    x = np.fft.irfft(z, n)
    return x / max(1e-9, rms(x))


def envelope(t, decay=.1, attack=.002):
    return (1 - np.exp(-t / attack)) * np.exp(-t / decay)


def modes(t, hz, ratios, decay, rng):
    x = np.zeros(len(t))
    for i, ratio in enumerate(ratios):
        freq = hz * ratio * rng.uniform(.98, 1.02)
        x += np.sin(TAU * freq * t) * envelope(t, decay / (1 + i * .5)) / (1 + i)
    return x


def sweep(t, start, end, decay, attack=.003):
    k = max(.008, decay * .45)
    phase = end * t + (start - end) * k * (1 - np.exp(-t / k))
    return np.sin(TAU * phase) * envelope(t, decay, attack)


def add_at(x, y, seconds):
    i = round(seconds * SR)
    n = min(len(y), len(x) - i)
    if n > 0:
        x[i:i+n] += y[:n]


def burst(rng, dur, high=1700, decay=.12, low=80):
    t = times(dur)
    return texture(dur, rng, low, high) * envelope(t, decay)
