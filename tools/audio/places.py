"""Sluice environments. The loop carries motion at a distance. Nearby events
are separate, so a bird, timber creak or water drop never gives away the seam.
"""
import numpy as np
from foley import TAU, SR, times, texture, envelope, modes, sweep, add_at, burst, rms

BED_SECONDS = 16


def hollow(rng, dur, hz, width):
    """Noise exciting a hollow part of a wall, flue or casing."""
    n = round(SR * dur)
    offset = (np.fft.rfftfreq(n, 1 / SR) - hz) / width
    spectrum = (rng.normal(size=len(offset)) + 1j * rng.normal(size=len(offset))) / (1 + offset**2)
    spectrum[0] = 0
    x = np.fft.irfft(spectrum, n)
    return x / rms(x)


def wind(rng, rate):
    # Smooth and bounded. Endpoints and slopes agree across the seam.
    n = max(3, round(BED_SECONDS * rate))
    knots = rng.uniform(.08, 1, n)
    phase = np.arange(SR * BED_SECONDS) * n / (SR * BED_SECONDS)
    k = phase.astype(int)
    amount = .5 - .5 * np.cos(np.pi * (phase - k))
    return knots[k] * (1 - amount) + knots[(k + 1) % n] * amount


def scatter(x, grain, at):
    """Wrap the tail of a grain through the beginning of a loop."""
    start = round(SR * at) % len(x)
    count = min(len(x) - start, len(grain))
    x[start:start + count] += grain[:count]
    x[:len(grain) - count] += grain[count:]


def spray(rng, density, low, high, decay):
    """Small cavities closing in the wake of drops. Pitch follows bubble size."""
    dur = decay * 8
    t = times(dur)
    x = np.zeros(SR * BED_SECONDS)
    for at in rng.uniform(0, BED_SECONDS, int(density * BED_SECONDS)):
        hz = np.exp(rng.uniform(np.log(low), np.log(high)))
        life = decay * (low / hz) ** .4
        bubble = sweep(t, hz, hz * rng.uniform(1.05, 1.32), life, life * .15)
        tap = rng.normal(size=len(t)) * envelope(t, life * .52, life * .08)
        tap = np.convolve(tap, [.11, .33, .5, .33, .11], mode='same')
        scatter(x, (.79 * bubble + .56 * tap) * rng.uniform(.18, 1), at)
    return x / rms(x)


def insects(rng):
    # Stridulation in short, uneven runs. Different carriers for each insect.
    x = np.zeros(SR * BED_SECONDS)
    for hz, gain in ((2690, 1), (3140, .52), (3760, .34)):
        for at in rng.uniform(0, BED_SECONDS, 8):
            for i in range(rng.integers(2, 7)):
                t = times(.12)
                pulses = np.maximum(0, np.sin(TAU * rng.uniform(37, 50) * t)) ** 2
                chirr = np.sin(TAU * (hz * t - 390 * t**2) + .15 * np.sin(TAU * 94 * t))
                scatter(x, gain * chirr * pulses * np.sin(np.pi * t / .12) ** 2, at + .145 * i)
    return x / rms(x)


def bed(name, rng):
    dur = BED_SECONDS
    t = times(dur)
    gust = wind(rng, .55)
    drift = wind(rng, 1.4)

    def air(low, high):
        return texture(dur, rng, low, high, .24)

    def cavity(hz, width):
        return hollow(rng, dur, hz, width)

    if name == 'surface-day':
        # Big air across the valley, finer movement through the tree canopy.
        x = .58 * air(85, 370) * (.45 + gust)
        x += .39 * air(370, 1670) * (.32 + .53 * drift * gust)
        x += .12 * air(1450, 4850) * (.37 + .57 * wind(rng, 3)) * (.42 + gust)
        x += .056 * spray(rng, 117, 540, 1450, .006) * drift
        return x, -34
    if name == 'surface-night':
        x = .58 * air(64, 220) * (.38 + gust)
        x += .27 * cavity(425, 64) * drift + .1 * air(740, 2050)
        x += .014 * insects(rng)
        return x, -36
    if name == 'rain':
        x = .58 * air(180, 1510) + .47 * air(1050, 6300)
        x += .12 * spray(rng, 172, 650, 3250, .004)
        # Wide, irregular taps on timber and soil, distinct from water in pipes.
        taps = np.zeros_like(x)
        for at in rng.uniform(0, dur, 1500):
            width = rng.uniform(690, 3300)
            click = burst(rng, .06, width, rng.uniform(.002, .009), width * .49)
            scatter(taps, click * rng.uniform(.17, 1), at)
        x += .41 * taps / rms(taps)
        return x * (.64 + .31 * drift + .27 * gust), -34
    if name == 'storm':
        # This also accompanies blizzards. Use wind shear rather than raindrops.
        x = air(44, 300) * (.55 + gust)
        x += cavity(240, 20) * .33 * gust + cavity(395, 19) * .25 * drift * gust
        x += (.43 * air(350, 1240) + .2 * air(1200, 4300)) * (.11 + gust + .34 * drift)
        return x, -31
    if name == 'shallow':
        x = .67 * air(97, 590) + .49 * cavity(287, 32) * gust
        x += .053 * spray(rng, 229, 770, 1820, .011) * (.17 + drift)
        x += .18 * air(320, 1260) * drift
        return x, -35
    if name == 'mid':
        x = .69 * air(63, 290) * (.49 + gust)
        x += .42 * cavity(145, 5) * drift + .26 * cavity(330, 11) * (1 - gust)
        x += .12 * air(550, 1680) * wind(rng, 2.3)
        return x, -34
    if name == 'deep':
        x = .77 * air(42, 185) * (.33 + gust)
        x += .51 * cavity(73, 3) * drift + .29 * cavity(110, 4)
        x += .32 * cavity(221, 7) * (1 - gust) + .15 * air(310, 800) * drift
        return x, -33
    if name == 'magma':
        x = .87 * air(39, 170) * (.43 + gust) + .53 * cavity(99, 18) * drift
        x += .19 * spray(rng, 8, 84, 220, .016)
        x += .23 * air(500, 1920) * (.4 + wind(rng, 3)) + .072 * spray(rng, 42, 550, 1750, .003)
        return x, -32
    if name == 'station':
        # A slow double-acting pump and a faint sympathetic panel rattle.
        rotor = TAU * t * 2.125 + gust * .5
        x = .71 * air(64, 380) + .32 * cavity(110, 4)
        x += .36 * cavity(216, 12) * (1 + .28 * np.sin(2 * rotor))
        x += .24 * air(370, 1200) * (.72 + .28 * np.sin(rotor)) * (.58 + .4 * drift)
        return x, -35
    if name == 'banya':
        # Water inside copper pipes. No baked-in fire when the boiler is cold.
        x = .59 * air(150, 690) + .46 * cavity(184, 11) * (.25 + gust)
        x += .21 * cavity(415, 27) * drift + .17 * air(700, 1850) * gust
        x += .117 * spray(rng, 181, 380, 1510, .014) * (.33 + .62 * drift)
        return x, -34
    if name == 'moon':
        # No outside sound. A pressure regulator breathing through the cab duct.
        x = .68 * cavity(121, 5) + .28 * cavity(246, 5) * (.35 + drift)
        x += .5 * air(165, 880) + .37 * air(520, 1350) * wind(rng, .3)
        return x, -37
    raise ValueError(name)


def space(x, rng, size, wet):
    """Short early reflections followed by diffuse, darker energy. One-shots only."""
    count = round(SR * size)
    ir = texture(size, rng, 70, 1950) * envelope(times(size), size / 5, size * .04)
    ir /= np.linalg.norm(ir)
    for delay, gain in ((.08, .36), (.17, -.26), (.29, .17)):
        ir[round(count * delay)] += gain
    n = 1 << (len(x) + count - 1).bit_length()
    reflections = np.fft.irfft(np.fft.rfft(x, n) * np.fft.rfft(ir, n), n)[:len(x)]
    return x + reflections * wet * rms(x) / max(1e-8, rms(reflections))


def bird(rng, variant):
    # (pause before syllable, length, start, bend, end) in seconds and Hz.
    calls = [
        [(0, .12, 1800, 2760, 2340), (.05, .2, 2800, 2080, 1550)],
        [(0, .24, 1190, 1560, 1390), (.19, .16, 1380, 1680, 1230)],
        [(0, .09, 1930, 2810, 2650), (.045, .075, 1670, 2440, 2530), (.07, .14, 2200, 2560, 1680)],
        [(0, .19, 1480, 2330, 2100), (.13, .06, 2240, 2100, 1720), (.05, .06, 2100, 1940, 1620)],
        [(0, .16, 2390, 1970, 2880), (.17, .19, 2200, 1800, 2710)]
    ]
    x = np.zeros(SR)
    at = 0
    for pause, length, start, turn, end in calls[(variant - 1) % len(calls)]:
        t = times(length)
        u = t / length
        hz = (1 - u)**2 * start + 2 * u * (1 - u) * (2 * turn - (start + end) / 2) + u**2 * end
        hz += 47 * np.sin(TAU * rng.uniform(19, 32) * t) + rng.normal(0, 18, len(t))
        phase = TAU * np.cumsum(hz) / SR
        voice = np.sin(phase) + .12 * np.sin(2 * phase) + .045 * texture(length, rng, 1200, 3700)
        voice *= np.sin(np.pi * u)**.8 * (1 + .22 * np.sin(TAU * t * rng.uniform(24, 35)))
        at += pause
        add_at(x, voice * rng.uniform(.6, 1), at)
        at += length
    return space(x, rng, .47, .37), -32


def thunder(rng, variant):
    # Separate pressure fronts from different segments of the lightning channel.
    distance = (variant - 1) % 3
    dur = 3.8
    x = burst(rng, dur, 900 - 320 * distance, .069, 67) * .53
    for off in [0, *sorted(rng.uniform(.07, 1.96, 18))]:
        life = rng.uniform(.16, .36)
        roll = texture(1.8, rng, 39, rng.uniform(87, 219))
        roll *= envelope(times(1.8), life, .011 + off * .045)
        add_at(x, roll * np.exp(-off * 1.12), off)
    return space(x, rng, 1.18, .57), -21 - distance


def event(name, rng):
    if name == 'drip':
        t = times(1)
        hz = rng.uniform(640, 970)
        x = .23 * burst(rng, 1, 2900, .016, 510)
        add_at(x, sweep(t, hz, hz * 1.77, .014, .002), .003)
        for _ in range(6):
            f = rng.uniform(1120, 2420)
            add_at(x, .16 * sweep(t, f, f * 1.23, .007), rng.uniform(.013, .087))
        return space(x, rng, .88, 1.12), -30
    if name == 'metal-tick':
        t = times(.75)
        x = .78 * modes(t, rng.uniform(930, 1280), [1, 1.76, 2.9], .042, rng)
        x += .39 * burst(rng, .75, 3500, .008, 900)
        add_at(x, .32 * burst(rng, .43, 1560, .012, 430), rng.uniform(.025, .065))
        return space(x, rng, .48, .59), -31
    if name == 'pebble':
        x = np.zeros(SR)
        for i, off in enumerate([0, .165, .251, .294]):
            click = modes(times(.17), rng.uniform(399, 745), [1, 1.4, 2.9], .018, rng)
            click += burst(rng, .17, 2100, .014, 380)
            add_at(x, click * .65**i, off)
        return space(x, rng, .68, .68), -29
    if name in ('settle', 'rockfall'):
        heavy = name == 'rockfall'
        dur = 2.65 if heavy else 1.1
        x = burst(rng, dur, 342 if heavy else 1310, dur * .17)
        for off in [0, *sorted(rng.uniform(.01, dur * .58, 57 if heavy else 26))]:
            hz = rng.uniform(67, 212) if heavy else rng.uniform(218, 907)
            stone = burst(rng, .48, 2.6 * hz, rng.uniform(.013, .065), hz * .5)
            stone += .41 * modes(times(.48), hz, [1, 1.31, 2.16], .054, rng)
            add_at(x, stone * rng.uniform(.44, 1.8) * np.exp(-off * 2 / dur), off)
        return space(x, rng, dur * .62, .76), -22 if heavy else -25
    if name == 'creak':
        # One timber under pressure. A slow pitch bend, with fibres slipping
        # at a few uneven points in the strain rather than a repeated knock.
        t = times(1.5)
        stress = envelope(t, .22, .087) * (.52 + .48 * np.cos(TAU * 1.74 * t)**2)
        hz = rng.uniform(131, 183) * (1 + .32 * np.sin(t * 5.4) - .19 * t)
        phase = TAU * np.cumsum(hz + texture(1.5, rng, 2, 83, 0) * 17) / SR
        x = (.42 * np.sin(phase) + .52 * np.sin(phase * 1.82) + .22 * np.sin(phase * 3.18))
        x = stress * (x + .48 * texture(1.5, rng, 270, 1190))
        for off in rng.uniform(.07, .56, 13):
            add_at(x, burst(rng, .15, 1940, .007, 303) * rng.uniform(.09, .47), off)
        return space(x, rng, .76, .65), -26
    if name == 'groan':
        t = times(2.8)
        x = hollow(rng, 2.8, 108, 7) + .32 * hollow(rng, 2.8, 215, 12)
        x += .68 * sweep(t, 137, 79, 1.45, .28)
        return space(x * envelope(t, .57, .14), rng, 1.31, .84), -22
    if name == 'air-hiss':
        t = times(1.8)
        x = texture(1.8, rng, 387, 1940) + .53 * hollow(rng, 1.8, 610, 34)
        return space(x * envelope(t, .29, .17), rng, .65, .43), -29
    raise ValueError(name)


def render(key, rng, variant):
    if key == 'amb-bird':
        return bird(rng, variant)
    if key == 'thunder':
        return thunder(rng, variant)
    if key.startswith('amb-oneshot-'):
        return event(key.removeprefix('amb-oneshot-'), rng)
    return bed(key.removeprefix('amb-'), rng)
