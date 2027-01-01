# Loading and progress

The loading screen shows the engine task, one plain-language explanation
and a percentage for the whole load. For example, “Shader warm-up” pairs
with “Drawing blasts offscreen cuts stutter.” Use short lines that stay
legible on a phone. The animation and captions never extend a load.

The small count belongs to the active task. Show files that ran, compiled
fire programs, attempted test draws, ready terrain chunks, cloud images
or complete frames. The composite scene counter stays in the report.
Draw batches update the count as they finish, even between progress ticks.
The brief ready state shows actual elapsed time.
The full report stays under Details and Pause > Loading report.

World generation and save restoration show the grid size, calculated from
columns times rows. Once the operation finishes, keep that size below the
caption through reveal. The fluid solver shows the shared particle limit
as a maximum. When scene preparation fills the nearby water, show the
current water count beside the map size. Count type zero in the occupied
particle slots. Snow, oil, minerals and offloaded particles do not count.
Neither value advances the progress bar. Reset both values on a new load.

Fast script loads share “JavaScript” for the first half second. The first
of two preparation frames reads the save so the second can show either
“Save restoration” or “World generation” before the synchronous work.
Technical names and explanations live together in the page controller.
Keep the underlying task identifiers and counters independent of the copy.

On a saved run, decode the grid once and pass it to initialization. Reset the
rig and transient state, then restore the saved lakes, weather and lighting.
Generate a mine only for a new run or after a failed restore. Single-town maps
still contain every bedrock row. Cave smoothing stops at the solid boundary.

Queue the first set of cloud images on the existing weather worker before
reading the save. This lets it work during map setup. Each job gets its own
timeout once it reaches the front of the queue. Live clouds still request
one update at a time. If the worker fails, the renderer finishes the images.

Open the audio device while the worker builds clouds so the first playable
frame can reuse it. Only a real gesture unlocks the sound effects. The
offline build places images before the scripts and audio after them. If
a tap requests sound during parsing, the reader waits for the document
to finish loading before it looks up the audio file.

The U in SLUICE holds a little water and gold. Tap above the letters to
drop a nugget, inside the U to stir the gravel, or along the creek to make
a ripple. The letters themselves serve as the collision map. Two rows of
coupled springs carry the waves. Everything in this scene runs locally in a
288 by 128 pixel canvas, independent of the mine, inventory and save.

`js/sluice-arrival.js` runs asynchronously on the hosted page. The offline
packer includes it before the media blocks. The heading, progress and recovery
controls work even if the animation never arrives. A dedicated worker paints
the water on an OffscreenCanvas during synchronous mine setup. The first
canvas keeps drawing until the worker produces a frame, including on browsers
that block workers. The original letter shapes stay under the worker canvas
so a delayed frame cannot hide the wordmark. DemoActivity suspends the
simulation offscreen. It stops
on reveal or failure and starts fresh on the next load. Reduced motion keeps
one still frame, with no tap effects, progress transition or fade.

Desktop and landscape phones share the composition. The version sits at
bottom left. Details is a 44px native control at bottom right. Its report
scrolls independently. Escape closes it and returns focus to Details.

The percentage measures preparation completed, not download bytes or remaining
time. No timer advances it. A task settles when it completes, selects a working
fallback or reuses existing work. Failed tasks do not count as complete.

Five stages have fixed preparation shares: game files 25, mine setup 10,
fonts/physics 15, scene/effects 45, and graphics completion 5. Tasks within a stage
share its allocation equally. Rebuilds normalize over their relevant stages.
These shares give counted scene preparation space on the bar; they are not
predicted durations or measured bandwidth.

Startup tracks seven deferred scripts; mine generation/save restoration; both
HUD font weights; the optional moon texture; water and fire backends; destination
caches; representative drawing passes; and graphics queue completion. These are
16 gates. Scene rebuilds keep only their relevant gates, with world preparation
included for a new mine.

Running gates with actual counters advance their share fractionally: completed
draws, ready terrain/cloud caches plus complete frames, and graphics queues plus
two presentation opportunities. An invalidated cache can reset its counter; the
bar retains already observed work but reserves task completion for the real
readiness result. The displayed percentage stays below 100 until every gate has
settled and the scene is ready to reveal. Every new loading run starts fresh.

Require six consecutive complete frames before checking the graphics queues.
If a cache goes cold, restart the count. A complete frame counts at any
frame rate, including on devices that take more than 8 ms to draw the scene.

The moon image never blocks scene preparation. If it is still unavailable when
other assets settle, its procedural fallback counts as ready, and a late texture
can replace it. A required desktop WebGPU startup timeout keeps the recovery
screen visible. The smoke test shortens the deadline in its own test response.
Phones and tablets share a six-second GPU startup budget across water and
fire. Unavailable solvers switch to CPU automatically. Both paths are recorded
in the report. The portrait prompt shows progress and offers the same reload
action if a required file fails. Ordinary
boots skip the dormant GPU-jello diagnostic; developer boots and
`?jellogpucheck=1` still run it. Live CPU slime physics is unchanged.

## Keeping startup quick

The main script keeps the game version in its URL. The builder gives the
other game scripts and styles content-based versions. A release that changes
only the mine can reuse the physics code and menu styles from a previous
visit. Keep preloads and script tags in sync. The builder stamps both.

Edit the numbered fragments. The builder leaves empty lines for standalone
line comments where safe, keeping line numbers, code and function names
for the cloud worker. Fragments that could contain multiline strings pass
through intact. Keep string literals within one fragment.

While the device prepares physics, waiting frames can build tree art, the
soil lookup, planet geometry and cave wall patterns. The first draw still
builds any missing entries. Ore art uses the same coordinates for each
variant and draws each one into its own canvas when first needed.

The loader draws the destination once before the offscreen effects. It
can then run up to eight test draws per frame within an eight millisecond
budget. It keeps the destination in place between batches and rebuilds on
a size change. The six complete frames and queue checks follow the final
readback.

## Reading a report

Open Details during startup, or Pause > Loading report afterward. Copy
report uses the clipboard when available; the text is selectable if the browser
denies clipboard access. Reports remain only in memory and include no save data.

For a slow first visit, compare the time from opening the page to the loading
screen with the total time through the fade (`readyMs`). Both use the page
navigation clock. The preparation timer covers just the loading tasks.
Water physics shows the time for the whole group of GPU programs and how
long the final program spent as the only one still pending.

The report records build, selected graphics preset, viewport/canvas dimensions,
water backend, cloud worker fallback, task status and duration, actual pass timings,
resource names, and caught errors. Task times include waiting and overlap when
work runs concurrently. Completed Resource Timing entries separately record
request durations and encoded sizes; zero-size entries are reported as unavailable,
not guessed to be cache hits. File tasks finish after script execution, not merely
when a request finishes downloading. Dormant GPU modules downloading does not mean
their solver is active. Audio code is a gate; music and sound downloads are not.

No-progress notices use time since the last changed task result or counter. They
can only update while the browser's main thread can run; a single synchronous
world-generation or drawing operation can still delay the display. Shader warm-up
yields between passes so most of that work remains observable.

Console access:

```js
SluiceLoading.report()  // detached snapshot of the current or last loading run
SluiceLoading.reports() // bounded history, preserving the initial startup
```

Late optional completions do not rewrite a recorded fallback or timeout. The water timeout
also disposes late-created GPU resources. Fatal startup errors retain the cover,
record the actual error, and offer a reload without clearing saved progress.

## Adding startup work

The early controller and critical styles live in `grand-motherload.html`, before
deferred scripts, so a failed game bundle cannot remove diagnostics. Add script
tasks to its definitions and `data-loading-task` attributes together. Core scene
instrumentation lives in `045-loading.js`; save restoration reports in
`380-gm-presets-boot.js`. Keep task completion next to the actual readiness check.
Do not drive counters with elapsed time or mark an unobserved task complete.

Drawing effects belong in `046-shader-warm.js`. Its job list supplies the real
denominator. Each pass must restore all borrowed game state before yielding, and
the main canvas context must be restored in `finally`. Cached warm-up is reported
as reuse. The final readback still flushes the hidden canvas before release.

Run `node --check js/sluice.js` and `node tools/sluice-loading-smoke.mjs` after the
normal version bump and build. The smoke harness owns Chrome for Testing and
checks delayed/failed scripts, water motion and taps, font failures, GPU timeouts, worker
fallback, save restore, New Game, graphics changes, input lock, native report
controls, truthful percentages, phone and landscape layouts, reduced motion,
explicit GPU-jello diagnostics, and the art bench initialization contract.
