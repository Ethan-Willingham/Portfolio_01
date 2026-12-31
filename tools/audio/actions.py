"""Small resonant props, soft bodies and pyrotechnics for Sluice.

All impulses and resonators are generated here. The short, dry mechanical
catch is common to the cab controls, the scales, and the shop till.
"""
import numpy as np
from foley import SR, TAU, times, texture, envelope, sweep, add_at, burst


def strike(rng, hz, decay, material='brass'):
    # Frequency ratio, relative level, ring time for the radiating modes.
    # Damped modes of a hollow wood box, cast brass, and enamelled steel.
    parts = {
        'box': [(1, .83, 1), (1.48, .53, .66), (2.54, .41, .79), (3.77, .3, .45), (6.6, .16, .22)],
        'brass': [(1, 1, .92), (1.007, .33, 1), (2.61, .32, .41), (4.03, .15, .25), (5.53, .09, .13)],
        'plate': [(1, .78, .63), (1.72, .5, 1), (2.78, .4, .48), (4.37, .33, .59), (6.02, .19, .38), (8.48, .09, .25)],
    }
    t = times(max(.08, decay * 6))
    x = np.zeros_like(t)
    for f, amp, tau in parts[material]:
        if f * hz < 8500:
            phase = TAU * hz * f * rng.uniform(.999, 1.001) * t + rng.uniform(0, TAU)
            x += np.sin(phase) * amp * envelope(t, decay * tau, .00055)
    add_at(x, burst(rng, .04, 3650, .004, 650) * (.26 if material == 'brass' else .47), 0)
    return x


def catch(rng, hz=290, length=.026):
    x = strike(rng, hz, length, 'box')
    add_at(x, strike(rng, hz * 2.61, .012, 'plate') * .32, rng.uniform(.008, .014))
    return x


def desk(key, rng):
    # Distinguish events by material, rhythm and scale even on small speakers.
    if key == 'ui-click':
        return catch(rng, rng.uniform(481, 538), .012), -34
    if key == 'ui-open':
        x = np.zeros_like(times(.28))
        add_at(x, catch(rng, 365, .018), 0)
        add_at(x, burst(rng, .11, 1060, .041, 240) * .31, .013)
        add_at(x, strike(rng, 162, .037, 'box') * 1.37, .053)
        return x, -28
    if key in ('ui-denied', 'cargo-full'):
        # A lever reaches its stop. A blocked cargo gate is shorter and quieter.
        cargo = key == 'cargo-full'
        x = np.zeros_like(times(.16 if cargo else .28))
        add_at(x, catch(rng, 382 if cargo else 242, .018), 0)
        add_at(x, strike(rng, 207 if cargo else 154, .029, 'box') * .83, .029 if cargo else .096)
        if not cargo:
            add_at(x, burst(rng, .18, 660, .044, 220) * .57, .046)
        return x, -31 if cargo else -30
    if key == 'ui-confirm':
        x = np.zeros_like(times(.39))
        add_at(x, catch(rng, 336, .021), 0)
        add_at(x, strike(rng, 734, .068) * .52, .035)
        return x, -31
    if key == 'sell-total':
        # The latch drops, a handful of change hits the tray, the till rings.
        x = np.zeros_like(times(.79))
        add_at(x, catch(rng, 153, .041) * 1.4, 0)
        for i, off in enumerate((.023, .05, .058, .096, .144, .191, .216)):
            add_at(x, strike(rng, rng.uniform(860, 1640), rng.uniform(.012, .039)) * (.48 - .045 * i), off)
        add_at(x, strike(rng, 880, .147) * .64, .102)
        add_at(x, catch(rng, 228, .023) * .39, .163)
        return x, -27.5
    if key in ('ore-pickup', 'sell-tick', 'ring-collect'):
        # Nugget in a lined pan, a scale detent, a round glass bead.
        hz, decay, level = {'ore-pickup': (882, .083, -30), 'sell-tick': (633, .029, -33),
                            'ring-collect': (1096, .11, -31)}[key]
        x = np.zeros_like(times(decay * 5 + .05))
        add_at(x, catch(rng, rng.uniform(231, 328), .016) * .67, 0)
        add_at(x, strike(rng, hz * rng.uniform(.987, 1.013), decay) * .68, .009)
        if key != 'sell-tick':
            add_at(x, strike(rng, hz * 1.503, decay * .53) * .28, rng.uniform(.039, .061))
        return x, level
    if key in ('discovery', 'depth-record'):
        # A struck crystal opens into a fine, drifting cloud of overtones.
        find = key == 'discovery'
        x = np.zeros_like(times(1.62 if find else 1.33))
        hz = 545 if find else 220
        add_at(x, strike(rng, hz * .5, .092, 'plate') * .6, 0)
        add_at(x, strike(rng, hz, .30) * .65, .019)
        for i, ratio in enumerate((1.5, 2.004, 3.01, 4.015) if find else (2.01, 2.99)):
            off = .057 + i * .061 + rng.uniform(-.012, .012)
            add_at(x, strike(rng, hz * ratio, .28 / (1 + i * .34)) * .35 / (1 + .58 * i), off)
        return x, -31 if find else -32
    if key == 'alert-fuel':
        # Two short puffs through a spring valve. The reed loses pressure
        # as each closes. Keep the upper band audible on a phone.
        x = np.zeros_like(times(.77))
        t = times(.32)
        for i, off in enumerate((0, .226)):
            air = texture(.32, rng, 410, 2450, .08)
            reed = sweep(t, 735 - 75*i, 442 - 45*i, .065, .014)
            add_at(x, catch(rng, 411, .01) * .54, off)
            add_at(x, air * envelope(t, .056, .008) * .72 + reed * .39, off + .006)
        return x, -28
    if key == 'alert-hull':
        # A pressure plate flexes, then hits the rivets in the frame.
        x = np.zeros_like(times(.94))
        for i, off in enumerate((0, .108, .32)):
            add_at(x, strike(rng, 201 - 9*i, .117, 'plate'), off)
            add_at(x, burst(rng, .18, 1680, .023, 180) * .44, off + .002)
        t = times(.62)
        bend = sweep(t, 310, 175, .18, .04) * (.67 + .33 * np.sin(TAU * 21 * t))
        add_at(x, bend * .56, .15)
        return x, -26
    if key == 'danger-sting':
        # A single throaty ratchet wind-up. No shop bell or reward cadence.
        t = times(.86)
        x = texture(.86, rng, 74, 440) * envelope(t,.21,.058) * .39
        for i, off in enumerate((0,.042,.078,.109,.136,.16,.181,.20)):
            add_at(x, catch(rng, 237 + 18*i, .015) * (.41 + .06*i), off)
        add_at(x, strike(rng, 129, .164, 'plate'), .249)
        return x, -28
    raise ValueError(key)


def wrapped(x, grain, rng):
    i = rng.integers(len(x))
    n = min(len(grain), len(x) - i)
    x[i:i+n] += grain[:n]
    x[:len(grain)-n] += grain[n:]


def bubble(rng, hz, viscous):
    # A shrinking pocket rises in pitch immediately before the seal breaks.
    tau = rng.uniform(.007, .014) if viscous else rng.uniform(.003, .009)
    t = times(.095)
    x = sweep(t, hz, hz * rng.uniform(1.17, 1.55), tau, .00065)
    x += .19 * texture(.095, rng, hz / 2, hz * 2) * envelope(t, tau, .001)
    return x


def fluid(key, rng):
    gel = key.startswith('jello-')
    # Size and spacing follow the event: small heavy air pockets collapsing
    # in gel, many very short ones in a sheet of spray, a few falling drops.
    dur, count, span, low, high, level = {
        'jello-slap': (.36, 9, .116, 180, 510, -27),
        'jello-wobble': (.42, 7, .21, 144, 343, -29),
        'jello-churn': (.40, 26, .268, 215, 720, -30),
        'liquid-enter': (.74, 97, .39, 244, 2010, -25),
        'liquid-exit': (.73, 42, .53, 530, 1840, -28)
    }[key]
    t = times(dur)
    x = texture(dur, rng, 85, 405 if gel else 940) * envelope(t, .041 if gel else .098) * .65
    x += texture(dur, rng, 520, 2450 if gel else 4520, 0) * envelope(t, .016 if gel else .073, .001) * .37
    if key == 'jello-slap':
        add_at(x, strike(rng, 133, .019, 'box') * .74, 0)
    if not gel:
        x += .19 * texture(dur, rng, 980, 4900) * envelope(t, .12, .051)
    for off in np.sort(rng.random(count)**1.26 * span):
        hz = rng.uniform(low, high) * (.67 + off / span * .7)
        amp = rng.uniform(.23, .75) * (1 - .77 * off / span)
        add_at(x, bubble(rng, hz, gel) * amp, off)
    if gel:
        add_at(x, bubble(rng, rng.uniform(245, 440), True) * .54, span * 1.07)
    return x, level


def stream(key, rng):
    t = times(4)
    flow = 1 + .19 * np.tanh(texture(4, rng, .4, 7))
    if key == 'bomb-fuse':
        x = texture(4, rng, 810, 3650, 0) * .105 * flow
        for _ in range(139):
            wrapped(x, burst(rng, .06, rng.uniform(2700, 6500), rng.uniform(.002, .008), 870)
                    * rng.uniform(.24, 1.13), rng)
        return x, -31
    if key in ('lava-sizzle', 'fuel-fill'):
        hot = key == 'lava-sizzle'
        x = texture(4, rng, 300 if hot else 113, 3040 if hot else 630) * .29 * flow
        for _ in range(88 if hot else 64):
            grain = bubble(rng, rng.uniform(92, 440), True)
            wrapped(x, grain * rng.uniform(.33, 1.5), rng)
        if hot:
            for _ in range(113):
                wrapped(x, burst(rng, .072, 4500, .012, 960) * .62, rng)
        else:
            x += .25 * np.sin(TAU * 102 * t) * (1 + .34 * np.sin(TAU * 5 * t))
        return x, -31 if hot else -29
    # The surface breeze, air nozzle, and stored flight assets each use
    # two pressure bands and independent changes in turbulence.
    lo, mid, hi, hi_mix = {'fall-wind': (63, 333, 1500, .21), 'air-hose': (144, 643, 3100, .61),
                           'jet-spin': (90, 490, 1650, .33), 'jetpack-loop': (86, 374, 1020, .46)}[key]
    x = texture(4, rng, lo, mid) * flow
    x += hi_mix * texture(4, rng, mid, hi, .1) * (1 + .083 * texture(4, rng, .8, 17))
    return x, -27


def fracture(key, rng):
    if key in ('auger-wood', 'rock-chip', 'bomb-bank', 'bomb-knock'):
        hz, tau, mat, level = {
            'auger-wood': (289, .029, 'box', -30), 'rock-chip': (580, .012, 'plate', -34),
            'bomb-bank': (148, .029, 'box', -27), 'bomb-knock': (212, .036, 'plate', -27)
        }[key]
        x = np.zeros_like(times(.26))
        add_at(x, strike(rng, hz * rng.uniform(.85, 1.16), tau, mat), 0)
        if key == 'auger-wood':
            for off in sorted(rng.uniform(.007, .11, 14)):
                add_at(x, catch(rng, rng.uniform(283, 1050), .007) * (.89 - off*6), off)
        elif key == 'bomb-bank':
            add_at(x, burst(rng, .18, 820, .039, 170) * .83, .012)
        else:
            add_at(x, burst(rng, .12, 2260, .016, 490) * .37, .004)
        return x, level
    if key in ('bomb-throw', 'rover-deploy', 'missile-launch', 'jetpack-ignite', 'jetpack-cutoff', 'air-pulse'):
        dur = {'bomb-throw': .34, 'rover-deploy': .87, 'missile-launch': .76,
               'jetpack-ignite': .42, 'jetpack-cutoff': .24, 'air-pulse': .24}[key]
        t = times(dur)
        x = texture(dur, rng, 146, 980, .1) * np.sin(np.pi * (t / dur)**.65)**3 * .55
        x += texture(dur, rng, 645, 2650) * envelope(t, .088) * .19
        if key in ('bomb-throw', 'rover-deploy', 'missile-launch'):
            add_at(x, catch(rng, 370 if key == 'bomb-throw' else 209), 0)
            add_at(x, burst(rng, .19, 3050, .021, 770) * .42, .033)
        if key == 'rover-deploy':
            add_at(x, strike(rng, 214, .071, 'plate'), .51)
        return x, -29 if dur < .5 else -26
    if key == 'teleport':
        t = times(1.03)
        x = .27 * texture(1.03, rng, 133, 1700) * np.sin(np.pi * t**.67 / 1.03)**3
        add_at(x, catch(rng, 364), 0)
        for i, hz in enumerate((217, 437, 653, 867)):
            add_at(x, strike(rng, hz, .13) * .29, .21 + i * .042)
        return x, -28
    if key in ('hull-hit', 'obstacle-hit', 'enemy-hit', 'stinger-hit', 'drone-down', 'rig-rupture'):
        hz, dur, level = {'hull-hit': (157, .44, -25), 'enemy-hit': (354, .26, -28),
                          'stinger-hit': (533, .19, -32), 'obstacle-hit': (191, .48, -27),
                          'drone-down': (218, .69, -27), 'rig-rupture': (109, 1.29, -24)}[key]
        x = burst(rng, dur, 1230, .084, 90) * .41
        add_at(x, strike(rng, hz, .079, 'plate'), 0)
        add_at(x, catch(rng, hz * 1.5), .032)
        if key == 'rig-rupture':
            x += burst(rng, dur, 453, .27, 68) * .64
            for i, off in enumerate((.069, .133, .149, .29, .39, .62)):
                add_at(x, strike(rng, rng.uniform(124, 614), .101, 'plate') * .81**i, off)
        return x, level
    raise ValueError(key)


def blast(key, rng):
    # Fast tearing front, several merging pressure arrivals and a rock
    # reflection cloud. Keep the charge's weight clear of the fuse's band.
    size, level = {'bomb-large': (1.0, -21), 'bomb-small': (.57, -23),
                   'flak-burst': (.34, -27), 'missile-hit': (.68, -23),
                   'turret-fire': (.15, -31), 'rover-pop': (.18, -28)}[key]
    dur = 2.35 * size
    t = times(dur)
    x = texture(dur, rng, 360, 4850, .1) * envelope(t, .014 * size, .00038) * .46
    x += texture(dur, rng, 120, 1250) * envelope(t, .103 * size, .0016) * .88
    x += texture(dur, rng, 36 / size**.52, 150 / size**.52) * envelope(t, .27 * size, .011) * 1.09
    x += sweep(t, 99 / size**.55, 47 / size**.48, .115 * size) * .97
    for off in np.sort(rng.uniform(.037, .84, int(size * 51))) * size:
        dist = off / size
        grain = burst(rng, .53, 960 - dist * 571, rng.uniform(.05, .18) * size, 57)
        add_at(x, grain * rng.uniform(.2, .54) * np.exp(-dist * 2.3), off)
    for off in rng.uniform(.13, min(dur - .05, 1.29), round(18 * size)):
        add_at(x, catch(rng, rng.uniform(270, 981), .014) * .13 * (1 - off / dur), off)
    return np.tanh(x * .93), level


def render(key, rng, variant):
    if key.startswith(('ui-', 'alert-', 'sell-')) or key in (
            'ore-pickup', 'ring-collect', 'cargo-full', 'danger-sting', 'depth-record', 'discovery'):
        return desk(key, rng)
    if key.startswith(('jello-', 'liquid-')):
        return fluid(key, rng)
    if key in ('fall-wind', 'air-hose', 'jet-spin', 'jetpack-loop', 'lava-sizzle', 'bomb-fuse', 'fuel-fill'):
        return stream(key, rng)
    if key in ('bomb-large', 'bomb-small', 'flak-burst', 'missile-hit', 'turret-fire', 'rover-pop'):
        return blast(key, rng)
    return fracture(key, rng)
