"""Combine the dry Sound takes with the game's modeled surfaces.

Material offsets refer to the mono workprints in materials/. Mixing is offline
so extra layers don't require another decoder, source or network request.
"""
from functools import lru_cache
from pathlib import Path
import wave
import numpy as np
from foley import SR, TAU, add_at, envelope, rms, times, texture, sweep


@lru_cache(None)
def source(name):
    with wave.open(str(Path(__file__).parent / 'materials' / (name + '.wav'))) as w:
        assert (w.getframerate(), w.getnchannels(), w.getsampwidth()) == (SR, 1, 2)
        return np.frombuffer(w.readframes(w.getnframes()), '<i2').astype(float) / 32768


def unit(x):
    return x / max(1e-10, rms(x))


def color(x, lo, hi):
    # Preserve the dry attacks while recessing metallic glare. Circular
    # filtering keeps a loop periodic on both sides of the edit.
    f = np.fft.rfftfreq(len(x), 1 / SR)
    w = (1 - 1 / (1 + (f / lo)**4)) / np.sqrt(1 + (f / hi)**8)
    w *= 1 - .31 * np.exp(-.5 * ((f - 3310) / 870)**2)
    return np.fft.irfft(np.fft.rfft(x) * w, len(x))


def piece(name, start, n, rate):
    x = source(name)
    return np.interp(start * SR + np.arange(n) * rate, np.arange(len(x)), x, right=0)


def loop(name, start, seconds, n, lo, hi, limit=3.8):
    # The first crossfade joins the outgoing tail to the incoming head at
    # constant power. The end then flows into its real next sample at zero.
    seam = min(round(.42 * SR), n // 6)
    x = piece(name, start, n + seam, seconds * SR / (n + seam))
    t = np.linspace(0, np.pi / 2, seam)
    x[:seam] = x[:seam] * np.sin(t) + x[n:] * np.cos(t)
    y = unit(color(x[:n], lo, hi))
    if name == 'snow':
        block = SR // 20
        windows = y.reshape(-1, block)
        envelope = np.sqrt(np.mean(windows**2, axis=1))
        gain = np.clip((envelope + .02)**-.59, .24, 1.8)
        y *= np.interp(np.arange(n), (np.arange(len(gain))+.5)*block, gain, period=n)
    return unit(np.tanh(y / limit))


def cut(name, onset, dur, rate=1, lo=110, hi=5350):
    n = round(SR * dur)
    x = piece(name, onset, n, rate)
    m = min(round(.019 * SR), n // 4)
    x[:15] *= np.linspace(0, 1, 15)
    x[-m:] *= np.linspace(1, 0, m)
    x = unit(color(x, lo, hi))
    # Control the crest factor of the click so the body can come forward.
    x = np.tanh(x / 4.1)
    x[:15] *= np.linspace(0, 1, 15)
    x[-m:] *= np.linspace(1, 0, m)
    return unit(x)


def blend(x, y, wet):
    return unit(x) * (1 - wet) + y * wet


def bed(key, x):
    # Each motor and its material have different periods in play. Vary
    # which part of the source carries the weight of each tool.
    cuts = {
        'rig-drive': ('track', 1.78, 6.87, 105, 3950, .68),
        'rig-hum': ('drive', 3.63, 3.44, 63, 348, .37),
        'drill-wheel': ('drive', 3.07, 5.39, 85, 2050, .71),
        'drill-drum': ('drive', .32, 5.50, 57, 960, .78),
        'track-snow': ('snow', .43, 8.37, 150, 3480, .70),
        'track-gravel': ('grit', 1.94, 5.12, 192, 3780, .68),
        'water-sluice': ('water', 1.73, 8.75, 126, 5860, .82),
        'water-pour': ('water', .27, 5.66, 210, 4890, .78),
        'water-siphon': ('water', 2.2, 3.72, 112, 1970, .6),
        'snow-flow': ('snow', .35, 8.47, 215, 2350, .56),
        'sluice-grit': ('grit', 2.98, 5.73, 213, 4500, .68),
        'fuel-fill': ('water', 1.57, 3.0, 120, 920, .41),
        'air-hose': ('turbo', 5.2, 2.62, 250, 2600, .49),
        'jetpack-loop': ('turbo', 5.44, 2.35, 106, 1420, .58),
        'amb-surface-day': ('valley', .4, 14.95, 147, 3890, .6),
        'amb-surface-night': ('valley', .6, 11.71, 128, 1630, .44),
        'amb-banya': ('water', .28, 9.5, 197, 960, .29),
        'amb-shallow': ('cavern', .5, 13.25, 136, 2480, .56),
        'amb-mid': ('cavern', .64, 11.85, 88, 1690, .69),
        'amb-deep': ('cavern', .39, 9.54, 74, 1110, .52),
        'amb-station': ('drive', 3.01, 6.78, 67, 477, .42),
        'amb-storm': ('valley', .41, 14.5, 170, 3400, .31),
        'amb-moon': ('turbo', 5.73, 2.09, 60, 590, .18),
        'amb-magma': ('blast', .6, 1.57, 45, 290, .23)
    }
    if key not in cuts:
        return x
    name, pos, dur, low, high, wet = cuts[key]
    # Unrelated drive periods allow much longer nonrepeating combinations.
    if key in ('rig-drive', 'drill-wheel', 'drill-drum', 'track-snow', 'snow-flow'):
        # Retain the original periodic synthesis at its intended pitch.
        x = np.tile(x, 2)
    y = loop(name, pos, dur, len(x), low, high, 2.45 if name == 'snow' else 3.7)
    out = blend(x, y, wet)
    if key == 'jetpack-loop':
        # Keep the real turbine texture, but take out its throttle swell.
        # The control stick is the only source of throttle in the game.
        r = round(.065 * SR)
        u = np.pad(out**2, r, mode='wrap')
        energy = np.cumsum(u)
        out /= np.sqrt((energy[2*r:] - energy[:-2*r]) / (2*r) + .0001)
    return out


def friction(key, x):
    recipes = {
        'dirt': ('grit', 3.16, 4.07, 118, 2690, .77),
        'stone': ('grit', 3.19, 4.9, 314, 4120, .71),
        'ice': ('snow', .55, 8.36, 416, 4600, .66),
        'crystal': ('track', .22, 5.1, 640, 4960, .33),
        'metal': ('track', 3.85, 4.52, 294, 3380, .66),
        'obsidian': ('grit', 6.4, 3.08, 117, 2870, .68)}
    material = key.removeprefix('drill-grind-')
    name, pos, dur, low, high, wet = recipes[material]
    y = loop(name, pos, dur, len(x), low, high, 2.94)
    if material == 'crystal':
        y += .75 * loop('grit', 3.3, 5.84, len(x), 700, 4400)
    if material == 'dirt':
        y += .46 * loop('snow', .49, 8.42, len(x), 175, 1650, 2.3)
    return blend(x, unit(y), wet)


# Contact markers at the leading edge, in seconds. Use a few milliseconds
# of the actual pickup rather than cutting at the loudest sample.
SNAP = (.403, 3.507, 6.650, 9.351)
ROOT = (.670, 3.660, 7.159)
CATCH = (.159, 2.161, 3.979, 5.842, 7.945)
COIN = (3.046, 3.875, 4.686, 5.554, 7.131)
SLAP = (.751, 1.779, 3.316, 5.485, 6.767, 8.154)


def impact(key, x, variant, rng):
    i = variant - 1
    layer = np.zeros_like(x)
    wet = .58
    if key.startswith('drill-break-'):
        mat = key.removeprefix('drill-break-')
        if mat == 'dirt':
            add_at(layer, cut('earth', ROOT[i], .229, .83, 120, 3190), 0)
            add_at(layer, cut('grit', rng.uniform(2.6, 8.4), .19, .85, 200, 2550) * .42, .052)
            wet = .69
        else:
            rate = {'ice':1.32, 'stone':.78, 'obsidian':.61, 'crystal':1.10, 'metal':.91}[mat]
            add_at(layer, cut('fracture', SNAP[i], .27, rate, 134, 5830), 0)
            if mat in ('metal','crystal','ice'):
                add_at(layer, cut('brass', COIN[4-i], .19, rate * .95) * .51, .024)
                wet = .44
    elif key in ('rock-chip','debris','auger-wood','bomb-bank','bomb-knock'):
        if key in ('auger-wood','bomb-bank'):
            add_at(layer, cut('earth', ROOT[i], .20, .72 if key == 'bomb-bank' else 1.08), 0)
        elif key == 'bomb-knock':
            add_at(layer, cut('latch', CATCH[i], .16, .56, 150, 1980), 0)
        else:
            add_at(layer, cut('fracture', SNAP[i] + (.065 if key == 'debris' else 0), .139,
                              1.37 if key == 'rock-chip' else .87), 0)
    elif key in ('bomb-small','bomb-large','rig-rupture','missile-hit','thunder'):
        large = key == 'bomb-large'
        add_at(layer, cut('blast', .288, min(1.62,len(x)/SR), (.91 if large else 1.24) + i*.047, 41, 5000), 0)
        if large:
            # A bundle tears in two stages. The lower second arrival leaves
            # the dry crack of a single stick easy to recognize.
            add_at(layer, cut('blast', .286, 1.84, .72 + i*.051, 33, 821) * .67, .101 + i*.028)
        if key != 'thunder':
            add_at(layer, cut('fracture', SNAP[i], .45, .68, 167, 4700) * .48, .011)
            add_at(layer, cut('grit', 1.8 + i, .55, .53, 162, 3390) * .14, .122)
        wet = .32 if key == 'thunder' else .55 if large else .41
    elif key.startswith('land-') or key in ('hull-hit', 'drill-bounce', 'drill-spinup', 'bomb-throw'):
        add_at(layer, cut('latch', CATCH[i], .206, rng.uniform(.46,.67), 120, 2580), .006)
        if key.startswith('land-') or key == 'hull-hit':
            add_at(layer, cut('track', 2.1 + .44*i, .18, .53, 80, 1850) * .81, .024)
        wet = .29 if key.startswith('land-') else .49
    elif key.startswith('jello-') or key.startswith('liquid-'):
        if key.startswith('liquid-'):
            add_at(layer, cut('water', 1.02 + i, .55, 1.17 if key == 'liquid-exit' else .85) *
                   np.exp(-times(.55)*5), 0)
            add_at(layer, cut('gel', SLAP[i+1], .21, 1.04) * .32, 0)
        else:
            dry = key == 'jello-slap'
            add_at(layer, cut('gel', SLAP[i] if dry else SLAP[(i+1)%6], .31,
                              rng.uniform(.73, .95) if dry else rng.uniform(.63,.80), 137, 4170), 0)
        wet = .72
    elif key in ('water-fill','hearth-bellows','hearth-flint','hearth-rake','hearth-coal','metal-latch',
                 'sluice-pan','sluice-hinge','sluice-pour'):
        if key == 'water-fill':
            add_at(layer, cut('water', 3.4 + i,.43,.76) * np.sin(np.pi * times(.43)/.43), .03)
        elif key in ('hearth-rake','hearth-bellows','sluice-hinge'):
            name = 'snow' if key == 'hearth-bellows' else 'track'
            add_at(layer, cut(name, 1.07+i*.2, .36, .73, 116, 3010), .018)
        elif key == 'hearth-coal':
            add_at(layer, cut('fracture', SNAP[i], .21, .64, 193, 3400), 0)
        elif key == 'sluice-pan':
            add_at(layer, cut('brass', COIN[i], .16, 1.15), .002)
        else:
            add_at(layer, cut('latch', CATCH[i], .197, 1.17 if key == 'hearth-flint' else .8), .001)
        wet = .42
    elif key in ('alert-hull', 'danger-sting'):
        add_at(layer, cut('drive', 2.277, .39, .65, 110, 2040) * np.sin(np.pi * times(.39) / .39), .025)
        add_at(layer, cut('latch', CATCH[2], .27, .61, 90, 3100), .001)
        wet = .34
    elif key in ('ui-click','ui-open','ui-confirm','cargo-full','sell-tick','sell-total',
                 'ore-pickup','ring-collect','discovery','depth-record'):
        if key in ('sell-tick','sell-total','ore-pickup','ring-collect','discovery','depth-record'):
            add_at(layer, cut('brass', COIN[i], .179, .78 if key == 'ore-pickup' else 1.03), 0)
            if key == 'sell-total':
                for j in range(4):
                    add_at(layer, cut('brass', COIN[j+1], .23, .8 + j * .08) * .84**j, .046+j*.039)
                add_at(layer, cut('latch', CATCH[3], .27, .66) * .74, .129)
            if key in ('discovery','depth-record'):
                add_at(layer, cut('cavern', 2.68, 1.2, 1.6, 170, 2440) *
                       np.sin(np.pi*times(1.2)/1.2) * .65, .013)
                wet = .24
            else:
                wet = .49 if key == 'ore-pickup' else .63
        else:
            dur = .084 if key == 'ui-click' else .188
            add_at(layer, cut('latch', CATCH[i], dur, .83, 197, 4200), 0)
            wet = .39 if key == 'ui-open' else .63
    else:
        return x
    return blend(x, unit(layer), wet)


def accent(key, rng, variant):
    i = variant - 1
    if key == 'amb-snow':
        t = times(16)
        wind = loop('valley', .18, 13.9, len(t), 125, 1880)
        gust = 1 + .35 * np.tanh(texture(16, rng, .2, 1.3))
        flurry = texture(16, rng, 310, 1770) + .25 * texture(16, rng, 800, 5100)
        return (wind * .72 + texture(16, rng, 68, 281) * .61 + flurry * .21) * gust, -36
    if key == 'choir-return':
        # Soft struck radii of a stone vault, with a whisper of the air
        # behind the rock. The direction and delay come from the void.
        t = times(1.36)
        x = texture(1.36, rng, 95, 742) * envelope(t, .114, .004) * .61
        for hz, gain, tau in [(181,.74,.252),(289,.45,.22),(482,.27,.14),(686,.12,.19)]:
            phase = TAU * hz * (1 + i*.048) * t
            x += np.sin(phase) * envelope(t, tau, .008) * gain
        x += cut('cavern', 2+i*1.7, 1.36, 1.1) * envelope(t,.31,.043) * .58
        return x, -29
    if key == 'watch-coil':
        t = times(.35)
        x = sweep(t, 251, 134, .045) * .56
        for off in (0, .032 + i*.009, .081):
            z = times(.11)
            crack = texture(.11, rng, 770, 4390) * envelope(z,.013,.00045)
            add_at(x, crack * np.sign(np.cos(TAU * 115 * z)), off)
        return x, -29
    if key == 'watch-bite':
        x = np.zeros_like(times(.29))
        for j, off in enumerate([0, .078 + i*.021]):
            add_at(x, cut('latch', CATCH[i+j], .09, .87 + j*.38, 540, 4830), off)
            add_at(x, cut('grit', 1.32+i*.53, .084, 1.1, 210, 2400) * .42, off)
        return x, -30
    raise ValueError(key)


def detail(key, x, db, rng, variant):
    if key.startswith('drill-grind-'):
        return friction(key, x), db - 1.5
    if key.startswith(('drill-break-', 'land-')) or len(x) < SR * 4:
        x = impact(key, x, variant, rng)
    else:
        x = bed(key, x)
    return x, db + {'rig-drive':-1.5, 'drill-wheel':-1, 'drill-drum':-1.5,
                     'discovery':-2, 'ore-pickup':-1, 'ui-click':-2, 'rock-chip':-2, 'bomb-small':-1}.get(key, 0)
