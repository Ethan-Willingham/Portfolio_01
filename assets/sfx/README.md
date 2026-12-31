# Sluice sound bank

Bank 4 has 214 original procedural sounds across 112 keys. The complete
inventory, durations and rendered levels are in bank.json. All audio is
generated from seeded noise, impulses and resonators without external samples.
The score in assets/music is separate and its recordings are unchanged.

## Rebuild

Run these commands from the repository root with Python, NumPy and macOS afconvert.

```sh
python3 tools/audio/build-sfx.py --preview /tmp/sluice-sfx-preview.wav
python3 tools/audio/build-sfx.py --keys jello-wobble jello-churn jello-slap
```

The generator reads pool sizes, formats and loop flags from js/audio.js.
Each key and variant has its own stable seed. The dry audition skips runtime
filters, gain and positioning. Bump SFX_BANK_VERSION and the inventory version
when changing samples. Bump GAME_VERSION and run ./build-sluice.sh to deploy.

* foley.py provides the shared 24 kHz mono synthesis helpers.
* cutter.py renders the drive, two cutting heads, six materials and ground contact.
* actions.py handles explosives, gel, water impacts, the workshop, alerts and finds.
* places.py supplies eleven room and landscape beds plus sparse positional details.
* waterwork.py covers the scoop, sluice, bathhouse and boiler.

Loops use PCM WAV for sample-exact wrapping. The bath bell is also PCM.
Other one-shots are 64 kbps AAC. Phones fetch active rooms and machinery on
demand and acquire more takes when a sound is used.

## Playback

Master, Music, Sound effects and Ambience are saved under Pause > Options.
An existing effects setting supplies the initial ambience level. Weather and
room tone follow Ambience. Physical activity, the interface and warnings
follow Sound effects. All cues share the master ceiling. Pause fades the
environment and actions, lowers a playing song and holds new songs.

The wheel or drum keeps turning between bites while the contact layer eases
off. Moisture, progress and the current material shape the cutting texture.
Track load, the fraction of sand and speed shape road noise. A stationary rig
settles to a low idle. Only powered jets play exhaust. Free fall stays quiet.
Charge groups share one burning fuse. The first detonation time sets its rate.
The sluice uses measured flow and sediment. The boiler follows fire output.

## Verification

```sh
node tools/audio/test-music.cjs
node tools/audio/test-music-cache.cjs
PLAYWRIGHT_MODULE=/absolute/path/to/playwright/index.mjs node tools/audio/test-sfx.mjs
```

The browser harness checks the manifest against decoded files, attacks and
seams, then exercises playback, mutes, settings, pause, mining, landings,
slime contacts and recovery. Its game-state bridge runs only on its test server.
