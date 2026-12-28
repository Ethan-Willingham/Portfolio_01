# Water reflections

Water reflections are on by default under Pause → Options → Graphics. The switch persists in `sluice.opt.reflections`. The CPU renderer keeps its existing water shading.

## Rendering

The main draw pass captures the scenery and lit rig before labels and the HUD. In the bathhouse the source is the painted room. The lighter reflection there keeps the treatment color visible.

`116-water-reflections.js` reads immersion, speed, position and the active scene clock. A rig entry can generate two overlapping optical waves. The effect never writes to the particle buffers, player state, terrain or saves.

In `js/liquid-wgpu.js`, fit the surface to supported bulk water in the red channel of the live field. The thin spray silhouette in alpha must stay out of both the surface estimate and the reflected lighting. Fresh water and brine receive reflections. Preserve the existing opacity of every material.

The previous surface is reprojected with the camera and damped in time. History smooths the reflected image only. A dry patch must lose its reflection on the current frame, even during a splash. A scene change or long frame gap starts a fresh history.

## Checks

Run `node tools/sluice-water-contour-smoke.cjs` with WebGPU available. Set `CHROME` to the Chrome for Testing executable and `PLAYWRIGHT_MODULE` to the local Playwright module. The test checks unchanged opacity, dry pockets, spray, other liquids, horizontal banding, light under the rig and settling at 30, 60 and 120 Hz.

For a visual check, drive left from the mill, fly out of the creek and watch the trees settle. Compare the bridge pond, the Glass Cathedral and a filled bath with the Graphics switch on and off.
