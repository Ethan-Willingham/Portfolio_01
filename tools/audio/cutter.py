"""Rig and ground contact foley. The cutting head and its load mix independently."""
import numpy as np
from foley import SR, TAU, times, rms, texture, envelope, modes, add_at

LOOP = 4

# Friction band, contact resonance and its decay, partials, ringing fraction,
# and grain density. Pliable material splits into many little pieces. Glass
# and ore transmit a few distinct cracks much farther through the tool.
MATERIALS = {
    'dirt':     (110,  780, 245, .010, [1, 1.41, 2.15],       .09, 175),
    'stone':    (210, 1650, 493, .019, [1, 1.37, 2.33, 3.18], .32,  78),
    'ice':      (480, 1770, 946, .033, [1, 1.72, 2.79, 4.06], .43,  58),
    'crystal':  (355, 1370, 734, .068, [1, 1.50, 2.51, 3.77], .60,  36),
    'metal':    (200, 1190, 347, .045, [1, 2.68, 4.19, 6.24], .57,  62),
    'obsidian': (120,  580, 207, .022, [1, 1.82, 3.11, 5.27], .32,  41),
}


def mix_wrapped(x, grain, offset):
    """Lay a short contact across either side of a loop boundary."""
    n = min(len(grain), len(x) - offset)
    x[offset:offset+n] += grain[:n]
    x[:len(grain)-n] += grain[n:]


def pressure(rng, hz, depth):
    # Circular band-limited pressure, for irregular bite and release.
    return 1 + depth * np.tanh(texture(LOOP, rng, .6, hz, 0))


def scatter(rng, count, hz, decay, dur=LOOP):
    """A bed of little impacts with different sizes, damping and spacing."""
    # A displaced grain drags a trail of finer dust before it rolls free.
    x = np.zeros(round(dur * SR))
    t = times(min(.11, 6 * decay))
    for _ in range(count):
        size = rng.uniform(.69, 1.24)
        g = envelope(t, decay * size, .00038) * rng.uniform(.35, 1)
        mix_wrapped(x, g, rng.integers(len(x)))
    x *= texture(dur, rng, hz * .64, hz * 1.85, .10)
    return x / max(rms(x), 1e-9)


def friction(mat, rng):
    lo, hi, hz, decay, partials, ring, count = MATERIALS[mat]
    load = pressure(rng, 3.5, .25)
    grain = scatter(rng, LOOP * count, min(1180, hz * 1.72), .0033)
    # A dull bed of displaced earth behind the teeth. Each scrape brings
    # back higher frequencies only as the next patch of material catches.
    x = texture(LOOP, rng, lo, hi, .12) * pressure(rng, 21, .36)
    x += .48 * texture(LOOP, rng, 90, 355) + .39 * grain
    if mat == 'dirt':
        x += .35 * texture(LOOP, rng, 800, 1870, 0) * pressure(rng, 12, .8)
    elif mat == 'obsidian':
        x += .36 * scatter(rng, 142, 1630, .0024)
    else:
        # The face of a vein vibrates briefly between individual chips.
        x += ring * scatter(rng, 110, hz, .5 * decay)
        # Match the resonances heard when the same seam lets go.
        t = times(.19)
        for off in rng.uniform(0, LOOP, 91):
            y = modes(t, hz * rng.uniform(.965, 1.035), partials, .57 * decay, rng)
            mix_wrapped(x, y * ring * rng.uniform(1.35, 3.22), round(off * SR))
    return x * load, -27 if mat == 'ice' else -26


def fracture(mat, rng):
    lo, hi, hz, decay, partials, ring, count = MATERIALS[mat]
    dur = .42 if mat in ('crystal', 'metal') else .30
    t = times(dur)
    f = hz * rng.uniform(.91, 1.08)
    # Close fracture, then individual smaller chips ringing free. The
    # bearing takes the load off in place, with no downward bass sweep.
    x = .61 * texture(dur, rng, 105, hi) * envelope(t, .034, .0011)
    x += .38 * texture(dur, rng, 720, hi * 2, 0) * envelope(t, .006, .00045)
    x += 1.45 * ring * modes(t, f, partials, decay, rng)
    x += .36 * scatter(rng, count // 2, hz * 1.84, .003, dur) * envelope(t, .061)
    if mat == 'dirt':
        x += .51 * texture(dur, rng, lo, 650) * envelope(t, .051, .009)
    elif mat == 'obsidian':
        x += .65 * texture(dur, rng, 1400, 3360, 0) * envelope(t, .012)
    elif mat in ('ice', 'crystal', 'metal'):
        if mat == 'metal':
            x += .49 * modes(t, f * 2.67, [1, 1.61, 2.25], .035, rng)
        for i in range(3):
            y = modes(t, f * rng.uniform(1.58, 2.12), partials[:3], decay * .62, rng)
            add_at(x, .22 * y / (1 + i), rng.uniform(.012, .042) + i * .029)
    # Teeth meet uneven resistance as chips fall clear.
    for off in rng.uniform(.009, .11, 5):
        bite = texture(dur, rng, 330, 1.8*hi, 0) * envelope(t, .010, .0006)
        add_at(x, bite * rng.uniform(.22, .43) * np.exp(-off*8), off)
    return x, -28 if mat == 'dirt' else -26


def shaft(rng, hz):
    """Low shaft rotation with slow, seamless flutter under uneven load."""
    t = times(LOOP)
    phase = TAU * hz * t + .30 * texture(LOOP, rng, .42, 2, 0)
    return sum(w * np.sin(h * phase + rng.uniform(0, TAU))
               for h, w in enumerate([.68, .85, .34, .25, .09], 1))


def cutter(key, rng):
    # Narrow wheel with a slightly loose bearing, or the broad sound of
    # two staggered rows of cutting teeth crossing the face of a drum.
    wheel = key == 'drill-wheel'
    hz = 92 if wheel else 61
    t = times(LOOP)
    drive = 1.20 * shaft(rng, hz) + texture(LOOP, rng, 80, 355)
    phase = TAU * (27 if wheel else 38) * t + .38 * texture(LOOP, rng, 1, 6, 0)
    teeth = (.5 + .5 * np.cos(phase)) ** (4 if wheel else 2)
    if not wheel:
        teeth += .54 * (.5 + .5 * np.cos(phase + 2.65)) ** 2
    chatter = texture(LOOP, rng, 380 if wheel else 200, 1180 if wheel else 740)
    drive += chatter * (.15 + 1.06 * teeth) * pressure(rng, 7, .35)
    return drive * pressure(rng, 3, .13), -25


def running_gear(key, rng):
    # Link pins strike in pairs. Each shoe seats on the guide and its mate
    # catches the sprocket slightly later. The engine is shared with idle.
    idle = key == 'rig-hum'
    x = .91 * shaft(rng, 48 if idle else 67) + texture(LOOP, rng, 54, 195)
    x += .38 * texture(LOOP, rng, 170, 610) * pressure(rng, 8, .4)
    if idle:
        return x * pressure(rng, 2, .17), -32
    x += .41 * scatter(rng, 776, 729, .004)
    t = times(.13)
    for i in range(LOOP * 12):
        offset = (i + rng.uniform(.02, .18)) / 12
        y = 1.68 * texture(.13, rng, 415, 1650) * envelope(t, .010, .0007)
        y += 1.49 * modes(t, rng.uniform(316, 349), [1, 2.71, 4.82], .024, rng)
        y *= rng.uniform(.54, 1.13)
        add_at(y, .64 * y.copy(), rng.uniform(.017, .033))
        mix_wrapped(x, y, round(offset * SR))
    return x * pressure(rng, 4, .16), -25


def track(key, rng):
    # Compress snow into swishes and tiny crunches. Gravel rolls in larger
    # lumps and leaves harder, rounded clicks behind the treads.
    if key == 'track-snow':
        x = texture(LOOP, rng, 180, 740) + .40 * texture(LOOP, rng, 910, 2130)
        x += .35 * scatter(rng, 990, 1130, .002) * pressure(rng, 9, .71)
        return x * pressure(rng, 5, .58), -26
    x = texture(LOOP, rng, 210, 1010) + .84 * scatter(rng, 295, 572, .004)
    x += .36 * scatter(rng, 540, 1280, .0025)
    return x * pressure(rng, 8, .46), -26


def landing(key, rng):
    # One compression per contact. The suspension loads first, with less
    # give and more of the metal frame audible on a damaging impact.
    f, decay, steel, level = {'land-soft': (145, .027, .07, -31),
                              'land-hard': (112, .040, .25, -28),
                              'land-damage': (85, .061, .56, -25)}[key]
    dur = round(6 * decay + .07, 3)
    t = times(dur)
    x = .78 * texture(dur, rng, 65, 402) * envelope(t, decay, .002)
    x += .54 * modes(t, f, [1, 1.56, 2.22], decay * .88, rng)
    x += .40 * texture(dur, rng, 365, 1350) * envelope(t, .018, .0009)
    x += steel * (modes(t, 281, [1, 2.74, 4.42], .028, rng)
                  + texture(dur, rng, 720, 2490, 0) * envelope(t, .011))
    grit = scatter(rng, 99, 772, .0021, dur)
    x += (.29 + .25 * steel) * grit * envelope(t, .037, .007)
    return x, level


def render(key, rng, variant):
    if key.startswith('drill-grind-'):
        return friction(key.removeprefix('drill-grind-'), rng)
    if key.startswith('drill-break-'):
        return fracture(key.removeprefix('drill-break-'), rng)
    if key in ('drill-wheel', 'drill-drum'):
        return cutter(key, rng)
    if key in ('rig-hum', 'rig-drive'):
        return running_gear(key, rng)
    if key.startswith('land-'):
        return landing(key, rng)
    if key in ('track-snow', 'track-gravel'):
        return track(key, rng)
    if key == 'debris':
        t = times(.27)
        x = .29 * texture(.27, rng, 590, 1630) * envelope(t, .023)
        for off in (0, *rng.uniform(.015, .185, 7)):
            f = rng.uniform(543, 960)
            chip = texture(.27, rng, f, 2.96*f, 0) * envelope(t, .006, .0005)
            chip += .4 * modes(t, f, [1, 1.82, 2.65], .009, rng)
            add_at(x, chip * np.exp(-8*off), off)
        return x, -36
    if key == 'drill-spinup':
        t = times(.23)
        x = .63 * texture(.23, rng, 245, 1020) * envelope(t, .042)
        x += .34 * modes(t, 339, [1, 2.52, 4.17], .018, rng)
        x += .32 * np.sin(TAU * (104*t + 252*t*t)) * envelope(t, .063, .017)
        return x, -31
    if key == 'drill-bounce':
        t = times(.30)
        x = .74 * texture(.30, rng, 115, 1460) * envelope(t, .022, .001)
        x += .73 * modes(t, 238, [1, 2.35, 4.33, 6.17], .045, rng)
        add_at(x, .34 * modes(t, 412, [1, 2.71], .022, rng), .042)
        return x, -26
    if key.startswith('footstep-'):
        mat = key.removeprefix('footstep-')
        t = times(.29)
        x = texture(.29, rng, 94, 520) * envelope(t, .036)
        if mat == 'metal':
            x += .61 * modes(t, 353, [1, 1.74, 3.83], .047, rng)
        else:
            x += .53 * scatter(rng, 62, 940 if mat == 'grass' else 472, .003, .29) * envelope(t, .066)
        return x, -30
    raise ValueError(key)
