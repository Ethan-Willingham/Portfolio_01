// A first bath-born resident must use the same launch speed as later guests.
// Run: node tools/test-bath-resident-launch.cjs
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

function fixture() {
  const s = {
    window: { location: { search: '' } }, performance: { now: () => 1000 },
    TILE: 32, GRAVITY: 600, COLS: 320, TOTAL_ROWS: 500, SKY_ROWS: 16,
    PLAYER_W: 22, PLAYER_H: 26, ENABLE_JELLO: true, ENABLE_BATH: true,
    player: { x: 5200, y: 486, vx: 0, vy: 0 },
    tileAt: () => null, bathPickSite: () => true,
    banyaDoorX0: 4700, banyaDoorX1: 4732,
  };
  // This fixture exercises service after the lodge opens.
  s.bathsOpenForTrade = () => s.ENABLE_BATH;
  vm.createContext(s);
  for (const file of ['340-jello', '347-slime-locomotion', '347-surface-slimes',
    '348-sky-slimes', '074-bath-motion', '074-bath-service']) {
    vm.runInContext(fs.readFileSync(path.join(__dirname, '../js/sluice', file + '.js'), 'utf8'), s,
      { filename: file });
  }
  return s;
}

// Door, windows and side exits in order. Block the centre tile of selected
// routes so the real shape and terrain checks still determine clearance.
const exits = [[0, 0], [0, 77], [62, 77], [-62, 77], [0, 145], [122, 35], [-122, 35]];
function exitPoint(s, [dx, rise]) {
  return [(s.banyaDoorX0 + s.banyaDoorX1) / 2 + dx, s.SKY_ROWS * s.TILE - 38 - rise];
}
function blockExits(s, routes) {
  const blocked = routes.map(route => exitPoint(s, route).map(v => Math.floor(v / s.TILE)));
  s.tileAt = (row, col) => blocked.some(([x, y]) => x === col && y === row) ? { type: 'stone' } : null;
}
function checkExit(body, s, route) {
  const [x, y] = exitPoint(s, route);
  assert.ok(Math.hypot(body.cx - x, body.cy - y) < 1, `expected release near (${x}, ${y})`);
}

let cases = 0;
for (const solver of ['pbd', 'xpbd', 'fem']) for (const substeps of [1, 3, 5]) {
  for (const existing of [false, true]) for (const slot of [0, 1]) for (const [index, route] of exits.entries()) {
    const s = fixture();
    s.JELLO_SOLVER = solver; s.JELLO_XPBD_SUBSTEPS = substeps;
    const h = s.JELLO_H * s.jelloImpulseScale();
    if (existing) {
      s.surfaceSlimeBuild(4450, 474, { id: 1, seed: 0.2 });
      // The preceding resident has advanced the effective solver timestep.
      s.jelloStepH = h;
    }
    const guest = { id: 10, seed: 0.5, r: 25, bathed: true };
    blockExits(s, exits.slice(0, index));
    const expectedVX = (slot ? -1 : 1) * (index ? 118 : 80);
    assert.equal(s.bathReleaseGuest({ s: guest, slot }), true);
    const b = s.jelloBodies.find(body => body.surfaceSlime.id === guest.id);
    assert.ok(b, 'the actual bath release creates the guest identity');
    assert.equal(b.surfaceSlime.radius, guest.r, 'release retains guest size');
    checkExit(b, s, route);
    for (let p = 0; p < b.n; p++) {
      const vx = (b.px[p] - b.ox[p]) * s.JELLO_TIMESCALE / h;
      const vy = (b.py[p] - b.oy[p]) * s.JELLO_TIMESCALE / h;
      assert.ok(Math.abs(vx - expectedVX) < 1e-7, `${solver}/${substeps}/${existing}: horizontal launch ${vx}`);
      assert.ok(Math.abs(vy + 110) < 1e-7, `${solver}/${substeps}/${existing}: vertical launch ${vy}`);
    }
    // Consume that history with the actual integrator, isolated in free space
    // from gravity and damping so it measures the launch itself.
    s.JELLO_GRAVITY = 0; s.JELLO_DAMPING = 1;
    const x = Array.from(b.px), y = Array.from(b.py);
    s.jelloIntegrate(b, h);
    for (let p = 0; p < b.n; p++) {
      assert.ok(Math.abs(b.px[p] - x[p] - expectedVX * h / s.JELLO_TIMESCALE) < 1e-7);
      assert.ok(Math.abs(b.py[p] - y[p] + 110 * h / s.JELLO_TIMESCALE) < 1e-7);
    }
    cases++;
  }
}
console.log(`PASS: ${cases} first/later bath launches match both slots across all seven exits and solver substeps.`);

for (const kind of ['resident', 'rock', 'rig', 'terrain']) {
  const s = fixture(), x = (s.banyaDoorX0 + s.banyaDoorX1) / 2, y = s.SKY_ROWS * s.TILE - 38;
  Object.assign(s, { gameOver: false, gameWon: false, gamePaused: false, bathMode: false,
    bathOperationsTick() {}, bathToolTick() {}, bathSkinFlakeTick() {}, bathToolCollider() {},
    BATH_FLOORS: [{ c0: 10, fr: 610, tubs: [[24, 49]] }],
    bathSplashWater() {}, saveNow() {}, money: 0, shells: 0,
    p3GrantShell(n) { s.shells += n; } });
  const guest = { s: s.skySlimeFresh(1100, 19600), slot: 0, paid: false, served: true, st: 'soak', t: 0 };
  guest.s.id = 10; guest.s.r = 25;
  s.bathGuests.push(guest);
  s.bathFinishGuest(guest);
  assert.equal(guest.paid, true);
  blockExits(s, exits.slice(1));
  let clear;
  if (kind === 'resident') {
    const b = s.surfaceSlimeBuild(x, y, { id: 1, seed: 0.2 });
    b.sleeping = b.frozen = true;
    clear = () => {
      for (let p = 0; p < b.n; p++) { b.px[p] += 200; b.ox[p] += 200; }
      b.cx += 200; b.bboxL += 200; b.bboxR += 200;
    };
  } else if (kind === 'rock') {
    s.skySlimes.push({ x, y, r: 25 }); clear = () => { s.skySlimes[0].x += 200; };
  } else if (kind === 'rig') {
    s.player.x = x - 11; s.player.y = y + 12; clear = () => { s.player.x += 200; };
  } else {
    blockExits(s, exits);
    clear = () => blockExits(s, exits.slice(1));
  }
  const before = s.jelloBodies.length;
  for (let n = 0; n < 150; n++) s.bathGuestTick(1 / 60);
  assert.equal(guest.st, 'exit', 'the paid guest finished walking to the exit');
  const waiting = [guest.s.x, guest.s.y];
  for (let n = 0; n < 4; n++) s.bathGuestTick(1 / 60);
  assert.equal(s.bathGuests[0], guest, kind + ' keeps the same paid guest indoors');
  assert.equal(s.jelloBodies.length, before, kind + ' creates no overlapping body');
  assert.deepEqual([guest.s.x, guest.s.y], waiting);
  assert.equal(s.money, s.BATH_VISIT.pay); assert.equal(s.bathServed, 1); assert.equal(s.shells, 1);
  clear(); s.bathGuestTick(1 / 60);
  assert.equal(s.bathGuests.length, 0, kind + ' releases immediately when clear');
  assert.equal(s.jelloBodies.length, before + 1);
  checkExit(s.jelloBodies[before], s, exits[0]);
  assert.equal(s.jelloBodies.filter(b => b.surfaceSlime.id === guest.s.id).length, 1);
  for (let n = 0; n < 4; n++) s.bathGuestTick(1 / 60);
  assert.equal(s.jelloBodies.length, before + 1, kind + ' never duplicates the release');
  assert.equal(s.money, s.BATH_VISIT.pay); assert.equal(s.bathServed, 1); assert.equal(s.shells, 1);
}
{
  const s = fixture(), x = (s.banyaDoorX0 + s.banyaDoorX1) / 2, y = s.SKY_ROWS * s.TILE - 38;
  s.surfaceSlimeBuild(x + 42, y + 42, { id: 1, seed: 0.2, r: 25 });
  assert.equal(s.bathReleaseGuest({ s: { id: 10, seed: 0.5, r: 25, bathed: true } }), true,
    'a nearby diagonal resident with clear skin does not block the door');
  checkExit(s.jelloBodies[1], s, exits[0]);
}
console.log('PASS: occupied resident/rock/rig/terrain exits preserve the paid guest and release it once after clearance.');
for (const windowsBlocked of [false, true]) {
  const s = fixture();
  if (windowsBlocked) blockExits(s, exits.slice(1));
  Object.assign(s, { gameOver: false, gameWon: false, gamePaused: false, bathMode: true,
    bathOperationsTick() {}, bathToolTick() {}, bathSkinFlakeTick() {}, bathToolCollider() {},
    bathGuestContour: () => null, money: 150 });
  s.bathServed = 2;
  for (const id of [20, 21]) s.bathGuests.push({
    s: { id, seed: 0.5, r: 25, bathed: true, x: 650, y: 19500, age: 0 },
    paid: true, served: true, st: 'exit', slot: id - 20, t: 0,
  });
  s.bathGuestTick(1 / 60);
  checkExit(s.jelloBodies[0], s, exits[0]);
  if (!windowsBlocked) {
    assert.equal(s.jelloBodies.length, 2, 'the second guest takes the next available exit');
    checkExit(s.jelloBodies[1], s, exits[1]);
  } else {
    assert.equal(s.jelloBodies.length, 1, 'one open launch point permits one resident');
    assert.equal(s.bathGuests.length, 1);
    const first = s.jelloBodies[0]; first.frozen = true;
    for (let n = 0; n < 60; n++) s.bathGuestTick(1 / 60);
    assert.equal(s.jelloBodies.length, 1, 'offscreen frozen resident blocks the sole open exit');
    for (let p = 0; p < first.n; p++) { first.px[p] += 200; first.ox[p] += 200; }
    first.cx += 200; first.bboxL += 200; first.bboxR += 200;
    s.bathGuestTick(1 / 60);
    checkExit(s.jelloBodies[1], s, exits[0]);
  }
  assert.equal(s.bathGuests.length, 0); assert.equal(s.jelloBodies.length, 2);
  assert.equal(s.money, 150); assert.equal(s.bathServed, 2);
  assert.equal(new Set(s.jelloBodies.map(b => b.surfaceSlime.id)).size, 2);
}
console.log('PASS: simultaneous indoor departures cannot stack frozen residents at the exterior door.');
