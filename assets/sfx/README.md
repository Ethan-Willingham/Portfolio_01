# Sluice sound bank

Bank 5 has 222 sound files across 116 keys. The inventory, durations and
rendered levels are in bank.json. The score in assets/music is unchanged.

## Source and process

The procedural layers use seeded noise, resonant modes and impulses. Fourteen
original effects takes generated with OpenAI Sound supply the physical details.
The prepared 24 kHz mono takes in tools/audio/materials are the offline sources.
No remote services run during a build or a play session.

| Workprints | Material heard in the game |
| --- | --- |
| drive, track, turbo | Reduction gears, metal track links and fan pressure |
| earth, fracture, grit, snow | Torn roots, shale cracks, loose stone and compressed snow |
| brass, latch | Coins, catches, switches and parts under load |
| water, gel | Water flowing over stones and elastic slime contacts |
| blast | Quarry pressure front and its decaying reflections |
| valley, cavern | Open winter air and underground room tone |

mix.py selects close attacks and tails, reshapes their spectra, varies the
speed and layers them with synthesized bodies. Loops crossfade at constant
power, using independent periods for the cutter and the material. Only the
finished bank loads in the game.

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
* places.py supplies room and landscape beds plus sparse positional details.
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
Releasing a level slider auditions a short sample at the selected level.
Closing Options, changing a level or leaving the tab cancels that preview.

The wheel or drum keeps turning between bites while the contact layer eases
off. Moisture, progress and the current material shape the cutting texture.
Track load, the fraction of sand and speed shape road noise. The metal links,
snow and gravel share a trim of 3 dB between songs and 8 dB under music.
It follows each song's fade and returns to 3 dB when Music is muted.
A stationary rig settles to a low idle. Only powered jets play exhaust.
Free fall stays quiet.
Charge groups share one fuse. The most audible charge sets its position,
rate and level. A delayed thunder roll follows a primary lightning strike.
Measured precipitation controls the rain layer independently of wind.

A short stereo response follows the space around the cab. The Choir upgrade
returns a delayed signal from the nearest unlit opening after a landing.
A descending drill seating itself makes no extra landing noise.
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
