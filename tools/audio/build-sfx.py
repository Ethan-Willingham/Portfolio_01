#!/usr/bin/env python3
"""Bake Sluice's layered sound bank. Requires Python + NumPy and
macOS afconvert (AAC one-shots). Loops stay PCM to preserve sample-exact seams.
Run from any directory: python3 tools/audio/build-sfx.py
The prepared Sound layers live in tools/audio/materials. Rebuilds are offline.
"""
import argparse
import hashlib
import json
from pathlib import Path
import re
import subprocess
import tempfile
import wave
import numpy as np

from foley import SR, rms
from mix import accent, detail

ROOT = Path(__file__).resolve().parents[2]


def sound(key, rng, variant):
    # Use the same seeds for individual rebakes and full exports.
    if key in ('watch-bite', 'watch-coil', 'choir-return', 'amb-snow'):
        return accent(key, rng, variant)
    if key.startswith(('drill-', 'track-', 'land-', 'footstep-')) or key in ('rig-hum', 'rig-drive', 'debris'):
        from cutter import render
    elif key.startswith('amb-') or key == 'thunder':
        from places import render
    elif key.startswith(('water-', 'hearth-', 'sluice-', 'snow-flow')) or key in ('metal-latch', 'bath-bell'):
        from waterwork import render
    else:
        from actions import render
    body, db = render(key, rng, variant)
    return detail(key, body, db, rng, variant)


def finish(x, level, loop):
    x = np.asarray(x, dtype=np.float64)
    if x.ndim != 1 or not np.isfinite(x).all() or np.std(x) < 1e-8:
        raise ValueError('Invalid mono sample')
    x -= np.mean(x)
    x *= 10 ** (level / 20) / max(1e-9, rms(x))
    # Peak headroom, not hard clipping. Preserve attacks on sparse material hits.
    peak = float(np.max(np.abs(x)))
    if peak > .56:
        x *= .56 / peak
    if not loop:
        n = min(round(.00065 * SR), len(x) // 4)
        x[:n] *= np.linspace(0, 1, n)
        n = min(round(.025 * SR), len(x) // 4)
        x[-n:] *= np.linspace(1, 0, n)
    return x


def write_wav(path, x):
    with wave.open(str(path), 'wb') as w:
        w.setparams((1, 2, SR, len(x), 'NONE', 'not compressed'))
        w.writeframes(np.round(x * 32767).astype('<i2').tobytes())


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--preview', type=Path, help='also write a short dry audition WAV outside the repo')
    parser.add_argument('--keys', nargs='+', help='rebake only these keys, preserving other encoded assets')
    args = parser.parse_args()
    code = (ROOT / 'js/audio.js').read_text()
    block = code.split('var SFX_MANIFEST = {', 1)[1].split('\n  };', 1)[0]
    rows = re.findall(r"'([^']+)'\s*:\s*\{([^}]+)\}", block)
    out = ROOT / 'assets/sfx'
    out.mkdir(parents=True, exist_ok=True)
    report = []
    demo = []
    picks = ['rig-drive', 'track-snow', 'drill-wheel', 'drill-grind-stone', 'drill-drum', 'drill-break-dirt', 'drill-break-stone',
             'drill-break-ice', 'drill-break-crystal', 'drill-break-metal', 'drill-break-obsidian',
             'ore-pickup', 'liquid-enter', 'jello-wobble', 'bomb-small', 'bomb-large',
             'water-sluice', 'hearth-flint', 'bath-bell', 'ui-open', 'ui-confirm', 'sell-total', 'discovery']
    samples = {}
    previous = {s['file']: s for s in json.loads((out / 'bank.json').read_text())['sounds']} if args.keys else {}
    if args.keys and set(args.keys) - {key for key, spec in rows}:
        parser.error('Unknown sound key')
    with tempfile.TemporaryDirectory(prefix='sluice-sfx-') as scratch:
        for key, spec in rows:
            count = int(re.search(r'n:\s*(\d+)', spec)[1])
            loop = 'loop: true' in spec
            for variant in range(1, count + 1):
                stem = key + (f'_{variant}' if count > 1 else '')
                suffix = re.search(r"ext:\s*'([a-z0-9]+)'", spec)
                ext = '.' + suffix[1] if suffix else '.m4a'
                target = out / (stem + ext)
                bake = not args.keys or key in args.keys or target.name not in previous or not target.exists()
                audition = args.preview and variant == 1 and key in picks
                if bake or audition:
                    seed = int.from_bytes(hashlib.sha256(f'sluice-sfx-v4:{key}:{variant}'.encode()).digest()[:8], 'little')
                    x, level = sound(key, np.random.default_rng(seed), variant)
                    x = finish(x, level, loop)
                    if audition:
                        samples[key] = x[:SR*2] if loop else x
                if not bake:
                    report.append(previous[target.name])
                    continue
                wav = target if ext == '.wav' else Path(scratch) / (stem + '.wav')
                write_wav(wav, x)
                if ext != '.wav':
                    subprocess.run(['afconvert', '-f', 'm4af', '-d', 'aac', '-b', '64000', str(wav), str(target)], check=True)
                report.append({'key': key, 'file': target.name, 'loop': loop, 'seconds': round(len(x)/SR, 3),
                               'peakDb': round(20*np.log10(max(abs(x))), 2), 'rmsDb': round(20*np.log10(rms(x)), 2),
                               'seamDelta': round(float(abs(x[-1] - x[0])), 6) if loop else None,
                               'bytes': target.stat().st_size})
    if args.preview:
        for key in picks:
            demo.extend([samples[key], np.zeros(round(SR * .22))])
        write_wav(args.preview, np.concatenate(demo))
    (out / 'bank.json').write_text(json.dumps({'version': 5, 'sampleRate': SR, 'source': 'Original synthesis + original Sound foley, tools/audio/build-sfx.py', 'sounds': report}, indent=2) + '\n')
    print(f'Built {len(report)} sounds / {len(rows)} keys / {sum(r["bytes"] for r in report)/1e6:.2f} MB')


if __name__ == '__main__':
    main()
