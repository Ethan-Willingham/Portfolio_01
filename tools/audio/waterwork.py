"""Copperwork, running water and fuel. Generated offline at bank sample rate."""
import numpy as np
from foley import SR, TAU, add_at, burst, envelope, modes, sweep, texture, times


def sprinkle(x, y, start):
    """Scatter a short event into a seamless bed, carrying its tail over the seam."""
    a = int(start * SR) % len(x)
    n = min(len(x) - a, len(y))
    x[a:a+n] += y[:n]
    x[:len(y)-n] += y[n:]


def drift(rng, dur, hz):
    return np.tanh(texture(dur, rng, .35, hz, 0))


def water(key, rng):
    pipe = key == 'water-siphon'
    steps = key == 'water-sluice'
    dur = 6 if steps else 4
    # Pressure surges in a closed hose, continuous spill over riffles,
    # and the looser aerated plume of a free pour have different rhythms.
    surge = drift(rng, dur, 5 if pipe else 2)
    spray = drift(rng, dur, 24)
    x = texture(dur, rng, 78, 345, .12) * (.42 + .105 * surge)
    x += texture(dur, rng, 275, 1040, .12) * (.28 + .09 * spray)
    x += texture(dur, rng, 1150, 4900, .1) * (.07 if pipe else .19 if steps else .13) * (1 + .24 * spray)
    if pipe:
        # The air column at the intake resonates as slugs pass the neck.
        t = times(dur)
        x += .21 * np.sin(TAU * 107 * t + .83 * surge) * (1 + .26 * spray)
        x += .22 * texture(dur, rng, 335, 380, 0) * (1 + .74 * surge)
    # A cone of small collapsing bubbles over irregular, deeper gulps.
    # Size controls resonance, peak and lifetime together.
    t = times(.075)
    for i in range(dur * (100 if pipe else 310 if steps else 195)):
        at = rng.uniform(0, dur)
        hz = rng.uniform(290, 1400) * (.76 if pipe else 1.3 if steps else 1)
        k = min(1.75, 760 / hz)
        pulse = sweep(t, hz, hz * rng.uniform(1.12, 1.59), .005 * k, .00055)
        sprinkle(x, pulse * rng.uniform(.22, .94) * k, at)
    for i in range(dur * (9 if pipe else 18)):
        at = rng.uniform(0, dur)
        size = rng.uniform(.65, 1.4)
        hiss = burst(rng, .14, 1650 * size, .022, 290) * .39
        tone = sweep(times(.14), 260 * size, 390 * size, .018, .0025) * .68
        sprinkle(x, (hiss + tone) * (.58 if steps else 1), at)
    return x, -27 if steps else -25


def powder(rng):
    # Soft clumps tumble down the chute with a little crystalline fizz.
    dur = 4
    clump = drift(rng, dur, 13)
    x = texture(dur, rng, 110, 690, .14) * (.28 + .1 * clump)
    x += texture(dur, rng, 860, 4900, .14) * (.14 + .065 * drift(rng, dur, 27))
    for i in range(220):
        at = rng.uniform(0, dur)
        crack = burst(rng, .09, rng.uniform(1700, 5900), .006, 1190)
        crack += .44 * burst(rng, .09, 840, .016, 230)
        sprinkle(x, crack * rng.uniform(.1, .76), at)
    return x, -25


def grit(rng):
    # Loose coarse sand skating on a steel plate, with a second, less
    # frequent population of small hard inclusions rolling down the lip.
    dur = 4
    x = texture(dur, rng, 230, 1160, .12) * .23
    x += texture(dur, rng, 1000, 4200, .12) * (.19 + .075 * drift(rng, dur, 13))
    t = times(.062)
    for i in range(730):
        at = rng.uniform(0, dur)
        hz = rng.uniform(460, 2200)
        grain = burst(rng, .062, 2300, .004, 700)
        grain += .92 * np.sin(TAU * hz * t) * envelope(t, .008, .0005)
        weight = rng.uniform(.12, 1.14)
        sprinkle(x, grain * weight, at)
        if weight > .93:
            sprinkle(x, grain * .39, at + rng.uniform(.011, .031))
    return x, -26


def fire(rng):
    dur = 7
    # Irregular draught rumble under short groups of coal snaps. Distant
    # crackle is part of the live fire, so an empty grate is quiet.
    x = texture(dur, rng, 50, 280, .19) * (.44 + .12 * drift(rng, dur, 2))
    x += texture(dur, rng, 260, 1320) * (.17 + .045 * drift(rng, dur, 12))
    x += texture(dur, rng, 1500, 4100) * .05
    for i in range(79):
        at = rng.uniform(0, dur)
        strength = rng.uniform(.14, 1.45)
        for j in range(rng.integers(1, 5)):
            pop = burst(rng, .067, rng.uniform(1350, 5100), rng.uniform(.002, .009), 420)
            pop += .6 * burst(rng, .067, 680, .012, 150)
            sprinkle(x, pop * strength, at)
            strength *= .63
            at += rng.uniform(.005, .091)
    return x, -26


def bell(rng):
    # Slightly split pairs of modes produce the slow beating of a cast
    # brass shell. The wood clapper and return strike stay quite close.
    t = times(2.16)
    x = .37 * burst(rng, 2.16, 1660, .017, 170)
    for hz, gain, decay in ((293, .36, .39), (584, .44, .54), (702, .16, .23),
                            (877, .19, .34), (1197, .18, .19), (1843, .065, .10),
                            (2982, .041, .055)):
        a = np.sin(TAU * hz * t) + .45 * np.sin(TAU * (hz + .003 * hz) * t)
        x += gain * a * envelope(t, decay, .0018)
    add_at(x, x[:int(SR * .55)].copy() * .10 * np.exp(-times(.55) * 9), .072)
    return x, -27


def latch(rng):
    x = .50 * burst(rng, .30, 1560, .018, 160)
    x += .29 * modes(times(.30), 415, [1, 2.37, 3.63], .038, rng)
    catch = .58 * burst(rng, .21, 2500, .010, 490)
    catch += .55 * modes(times(.21), 785, [1, 1.66, 2.71], .035, rng)
    add_at(x, catch, rng.uniform(.03, .053))
    return x


def hinge(rng):
    # Rack teeth advance quickly in the middle of the hinge sweep.
    t = times(.88)
    x = .15 * texture(.88, rng, 130, 1050) * np.sin(np.pi * t / .88)**2
    add_at(x, latch(rng) * .85, 0)
    for at in (.12, .20, .26, .31, .36, .41, .48, .57, .69):
        tooth = .38 * modes(times(.15), 199, [1, 1.68, 2.71, 4.25], .033, rng)
        tooth += .39 * burst(rng, .15, 1780, .016, 420)
        add_at(x, tooth * rng.uniform(.72, 1.14), at + rng.uniform(-.006, .006))
    return x, -26


def pan(rng):
    # A variable grain and a fixed pan. Shorter gaps and less energy
    # on each subsequent bounce, all inside a single pooled voice.
    x = np.zeros(round(SR * .36))
    hz = rng.uniform(1040, 1640)
    delta = rng.uniform(.036, .073)
    for at, gain in ((0, 1), (delta, .46), (1.61 * delta, .17)):
        t = times(.23)
        chip = .30 * burst(rng, .23, 3850, .005, 1100)
        chip += .28 * modes(t, hz, [1, 1.7], .018, rng)
        chip += .48 * modes(t, 546, [1, 1.46, 2.81, 5.05], .059, rng)
        add_at(x, chip * gain, at)
    return x, -31


def render(key, rng, variant):
    if key in ('water-pour', 'water-siphon', 'water-sluice'):
        return water(key, rng)
    if key == 'snow-flow':
        return powder(rng)
    if key == 'sluice-grit':
        return grit(rng)
    if key == 'hearth-fire':
        return fire(rng)
    if key == 'bath-bell':
        return bell(rng)
    if key == 'metal-latch':
        return latch(rng), -27
    if key == 'sluice-hinge':
        return hinge(rng)
    if key == 'sluice-pan':
        return pan(rng)
    if key == 'water-fill':
        # Tank coupler opening, a gulp and pressure equalizing.
        x = np.zeros(round(.66 * SR))
        add_at(x, latch(rng) * .58, 0)
        x += .29 * burst(rng, .66, 1140, .16, 120)
        for i in range(40):
            at = rng.uniform(.026, .52)
            hz = (1 + .97 * at) * rng.uniform(230, 730)
            p = sweep(times(.12), hz, hz * rng.uniform(1.3, 1.8), .015, .0012)
            add_at(x, p * (.45 - .72 * at), at)
        return x, -25
    if key == 'hearth-coal':
        t = times(.34)
        x = .58 * burst(rng, .34, 1260, .027, 113)
        x += .31 * modes(t, 224, [1, 1.44, 2.13, 4.68], .056, rng)
        for i in range(7):
            at = rng.uniform(.011, .154)
            chip = .3 * burst(rng, .12, 2540, .011, 480)
            chip += .34 * modes(times(.12), rng.uniform(490, 810), [1, 2.51], .014, rng)
            add_at(x, chip * np.exp(-16 * at), at)
        return x, -26
    if key == 'hearth-flint':
        t = times(.26)
        x = .68 * burst(rng, .26, 3900, .013, 990)
        x += .44 * modes(t, 1105, [1, 1.67, 2.72], .036, rng)
        # The tail is the shower of sparks, not another metal impact.
        for i in range(23):
            at = rng.uniform(.011, .16)
            add_at(x, .44 * np.exp(-17 * at) * burst(rng, .06, 5480, .005, 1300), at)
        return x, -29
    if key == 'hearth-rake':
        t = times(1.35)
        x = .18 * texture(1.35, rng, 220, 1940) * np.sin(np.pi * t / 1.35)
        add_at(x, latch(rng) * .53, 0)
        # Follow the easing of the on-screen ash rake past the grate bars.
        for at in np.arccos(1 - np.linspace(.02, 1.96, 24)) * 1.35 / np.pi:
            chip = .5 * modes(times(.13), 296, [1, 1.73, 3.22], .022, rng)
            chip += .63 * burst(rng, .13, 1780, .013, 610)
            add_at(x, chip * rng.uniform(.36, 1), at + rng.uniform(-.012, .012))
        return x, -27
    if key == 'hearth-bellows':
        t = times(.51)
        x = .34 * burst(rng, .51, 970, .02, 130)
        # Leather creak and throat of the check valve, then expelled air.
        x += .13 * sweep(t, 274, 175, .10, .015)
        x += .47 * texture(.51, rng, 125, 710) * envelope(t, .13, .045)
        x += .29 * texture(.51, rng, 830, 2800) * envelope(t, .081, .032)
        add_at(x, .12 * burst(rng, .15, 1220, .021), rng.uniform(.27, .34))
        return x, -25
    raise ValueError(key)
