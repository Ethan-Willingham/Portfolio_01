// Compare production rig contacts with the original six-pass sweep.
// BENCH=1 node tools/perf/slime-rig-contact-equivalence.mjs adds isolated timings.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';

const root = fileURLToPath(new URL('../..', import.meta.url));
const read = file => readFileSync(root + '/js/sluice/' + file, 'utf8');
const ref = process.env.BASE_REF || 'dc164ba89ea764e6c1d7b75ccc745f960ee90988';
const before = execFileSync('git', ['show', ref + ':js/sluice/342-soft-contact.js'], {cwd: root, encoding: 'utf8'});
const after = read('342-soft-contact.js');
const player = read('210-player.js');
function declaration(name) {
  const start = player.indexOf('  function ' + name + '(');
  const end = player.indexOf('\n  }', start);
  assert(start >= 0 && end > start, name);
  return player.slice(start, end + 4);
}
const shared = ['069-rig-hull.js', '209-landing-feedback.js', '340-jello.js',
  '344-soft-handling.js', '344-soft-material.js', '344-soft-terrain.js',
  '346-soft-intent.js', '346-soft-presentation.js', '346-slime-audio.js'].map(read).join('\n');

function engine(contact, observe = true) {
  return new Function('window', 'TILE', 'GRAVITY', 'performance', 'observe', `
    'use strict';
    const location = window.location, softProjectEnabled = true, SOFT_PRESENTATION = true;
    const PLAYER_W = 22, PLAYER_H = 26, bathMode = false, gameOver = false, gameWon = false;
    const playerBodyScaleValue = {}, drilling = false, _pfxLandAge = 1, _pfxLandDip = 0;
    const cam = {x: 0, y: 0}, screenW = 640, screenH = 360, ENABLE_JELLO = true;
    const shopState = 'closed', shopOpen = false, gamePaused = false, ledgerOpen = false, cargoManifestOpen = false;
    const audio = [];
    function sfxPlay(name, options) { audio.push({name, options}); }
    function sfxPanAt(x) { return x / screenW; }
    let player, floor, surfaceSlimeGrip, SOFT_INTENT, resets;
    function tileAt(r, c) { return r * TILE >= floor ? 'stone' : null; }
    function solidAt(x, y, w, h) { return y + h > floor; }
    function skySlimeClamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }
    function resetFlightBank() { resets++; }
    ${declaration('playerBodyScale')}
    ${declaration('playerFxLandOffset')}
    ${shared}
    ${contact}
    const h = JELLO_H / JELLO_XPBD_SUBSTEPS;
    let orientationFixes = 0;
    if (observe) {
      const limit = jelloLimitOrientation;
      jelloLimitOrientation = function(b) {
        const fixes = limit(b);
        orientationFixes += fixes;
        return fixes;
      };
    }
    return {
      init(intent, ground) {
        jelloBodies.length = jelloCount = resets = slimeAudioGap = 0;
        softContactClear();
        SOFT_INTENT = intent; floor = ground; surfaceSlimeGrip = null;
        player = {x: 100, y: 102, vx: 0, vy: 0, dir: 1, airTime: 1, coyoteT: 0, fx: {landN: 0}};
      },
      add(x, y, radius) {
        const b = jelloBuildDisc(x, y, radius, 'slime');
        b.surfaceSlime = {};
        softContactSnapshot(b);
        b._guardPX = b.px.slice(); b._guardPY = b.py.slice();
        return b;
      },
      grab(b) {
        b._grabbed = true;
        const weights = new Float64Array(b.n); weights[b.ring[0]] = 1;
        surfaceSlimeGrip = {x: b.cx, y: b.cy, dx: 0, dy: 0, weights};
        softHandlingStart(surfaceSlimeGrip);
        surfaceSlimeGrip.x -= 14; surfaceSlimeGrip.y += 8;
      },
      move(vx, vy, steps, tilt = 0) {
        jelloFrameNo++;
        softContactCapture();
        player.vx = vx; player.vy = vy; player.dir = vx < 0 ? -1 : 1;
        player.bodyTiltRender = tilt;
        player.x += vx / 120; player.y = Math.min(floor - PLAYER_H, player.y + vy / 120);
        softContactPrepare(1 / 120);
        softHandlingPrepare(steps, h);
      },
      step(steps) {
        if (surfaceSlimeGrip) softHandlingStep(jelloBodies[0], h);
        softContactStep(jelloBodies, jelloBodies.length, h, steps);
      },
      finish() {
        softContactFinish();
        if (observe) slimeAudioUpdate(1 / 120);
      },
      state() { return { player, resets, grip: surfaceSlimeGrip, bodies: jelloBodies,
        audio, slimeAudioGap, orientationFixes, near: _jNear, scale: playerBodyScaleValue,
        frame: softContactFrame, contact: softContactReport, terrain: softTerrainReport,
        draw: softContactDraw, support: softContactSupport, hull: rigHullCache, query: rigHullResult }; }
    };
  `)({location: {search: ''}}, 32, 600, {now: () => 250}, observe);
}

const old = engine(before), fresh = engine(after);
let comparisons = 0, rig = 0, self = 0, landings = 0;
function compare() {
  const a = old.state(), b = fresh.state();
  for (let i = 0; i < a.bodies.length; i++) {
    for (const key of ['px', 'py', 'ox', 'oy']) {
      assert.deepEqual(Buffer.from(a.bodies[i][key].buffer), Buffer.from(b.bodies[i][key].buffer),
        'resident ' + i + ' ' + key + ' at step ' + comparisons);
    }
  }
  // Also compare contact and audio counters, support, handling, landing,
  // skin and orientation caches, and the last translated rig hull.
  assert.deepEqual(a, b);
  comparisons++;
}
for (let trial = 0; trial < 64; trial++) {
  const steps = 1 + trial % 5, dir = trial % 2 ? 1 : -1, mode = (trial >> 1) % 8;
  for (const e of [old, fresh]) {
    e.init(trial < 32, trial % 4 < 2 ? 128 : Infinity);
    const x = 111 + dir * [80, 31, 25, 12, 0, 0, 33, 29][mode];
    const b = e.add(x, mode === 4 ? 148 : 104, 22 + trial % 6);
    if (mode === 2) e.grab(b);
    if (mode === 6 || mode === 0) {
      // Folded skin must keep iterating even when the rig never gets close.
      const i = b.ring[0], j = b.ring[3];
      [b.px[i], b.px[j]] = [b.px[j], b.px[i]];
      [b.py[i], b.py[j]] = [b.py[j], b.py[i]];
    }
    if (mode === 7) b.px[0] += 16; // inverted internal triangles
    e.add(111 - dir * 34, 101, 24).sleeping = true;
    e.add(460, 95, 25).frozen = true;
  }
  for (let frame = 0; frame < 4; frame++) {
    for (const e of [old, fresh]) e.move(dir * (frame === 3 ? -185 : 245),
      mode === 4 ? 440 : 0, steps, Math.sin(frame + trial) * 0.17);
    for (let step = 0; step < steps; step++) {
      old.step(steps); fresh.step(steps); compare();
    }
    old.finish(); fresh.finish(); compare();
    const s = fresh.state();
    rig += s.contact.contacts; self += s.contact.selfContacts;
  }
  landings += fresh.state().player.fx.landN;
}
const {orientationFixes, audio, terrain: {points}} = fresh.state();
assert(rig && self && points && orientationFixes && audio.length && landings, 'exercise all contact paths');
console.log('PASS', {comparisons, rig, self, points, orientationFixes, sounds: audio.length, landings});

if (process.env.BENCH === '1') {
  for (const gap of [80, 34, 28]) {
    const engines = [engine(before, false), engine(after, false)];
    for (const e of engines) {
      e.init(true, 128);
      for (let i = 0; i < 5; i++) e.add(111 + gap + 65 * i, 103, 24);
    }
    function time(e) {
      const start = performance.now();
      for (let i = 0; i < 240; i++) {
        e.move(i % 2 ? -120 : 120, 0, 3);
        for (let k = 0; k < 3; k++) e.step(3);
        e.finish();
      }
      return (performance.now() - start) / 240;
    }
    const times = [[], []];
    for (let run = 0; run < 11; run++) for (const i of run % 2 ? [1, 0] : [0, 1]) {
      const ms = time(engines[i]);
      if (run >= 4) times[i].push(ms);
    }
    const [a, b] = times.map(row => row.sort((x, y) => x - y)[3]);
    console.log('Five residents, horizontal offset', gap, 'px, isolated ms per three rig steps',
      a.toFixed(4), '->', b.toFixed(4), ((1 - b / a) * 100).toFixed(1) + '% less');
  }
}
