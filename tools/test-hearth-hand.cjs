// Exercise the actual 120 Hz bed, placement geometry and spark contacts.
const fs = require('node:fs'), vm = require('node:vm'), assert = require('node:assert/strict');
const source = fs.readFileSync('tools/test-bathhouse.cjs', 'utf8');
const fixture = Function('require', source.slice(0, source.indexOf('function loadBoiler(s)')) + '\nreturn fixture;')(require);

function setup() {
  const {s} = fixture();
  vm.runInContext(fs.readFileSync('js/sluice/078-hearth-casing.js', 'utf8'), s);
  s.bathMode = true;
  s.bathCamPin();
  const {box} = s.hearthRoomLayout();
  const bed = s.hearthBeds.boiler;
  const tick = frames => { for (let i = 0; i < frames; i++) s.hearthRoomTick(1 / 60); };
  return {s, box, bed, tick};
}

for (const wait of [0, 24, 72]) {
  const {s, bed, tick} = setup();
  s.forgeGive('coal', 3);
  s.forgeGive('flint', 1);
  let impacts = 0;
  s.sfxPlay = (key, opts) => { if (key === 'debris' && bed.impact > 0.28) impacts++; };
  for (let n = 0; n < 3; n++) assert(s.hearthQuickFuel());
  assert.equal(s.forgeCount('coal'), 0);
  assert(!s.hearthQuickFuel());
  assert.equal(bed.chunks.length, 3);
  assert(bed.chunks.every(b => s.hearthChamberBodyContains(b, 0.5) && b.vy > 0));
  tick(wait);
  assert(s.hearthQuickStrike());
  assert(s.hearthHand.sparks.length > 0);
  assert(bed.chunks.every(b => !b.lit), 'the button itself cannot ignite fuel');
  tick(64);
  assert(bed.chunks.some(b => b.lit), 'physical contact lights the pile');
  assert(impacts > 0 && impacts < 6, 'the grate impact sounds once per distinct collision');
  assert.equal(s.forgeCount('flint'), 1);
  console.log('PASS coal, impact and real spark ignition after ' + wait + ' frames');
}
{
  const {s, bed} = setup();
  assert(!s.hearthQuickStrike());
  s.forgeGive('amber', 1);
  s.hearthHand.material = 'amber';
  s.gamePaused = true;
  assert(!s.hearthQuickFuel());
  assert.equal(s.forgeCount('amber'), 1);
  s.gamePaused = false;
  assert(s.hearthQuickFuel());
  assert.equal(bed.chunks[0].material, 'amber');
  assert(!s.hearthQuickStrike(), 'missing flint');
  assert.equal(s.hearthHand.sparks.length, 0);
  console.log('PASS selected material, pause, missing fuel and missing flint');
}
{
  const {s, bed, box} = setup();
  s.hearthHand.mode = 'fuel';
  s.forgeGive('coal', 2);
  const p = { x:box.x + box.w / 2, y:box.y + box.h - 1 };
  const ghost = s.hearthHandPoint(p, true);
  assert(s.hearthPlacementValid(ghost), 'tuck touch preview inside the grate');
  assert(s.hearthPlaceSelected(p, true, {vx:300, vy:-240}));
  const b = bed.chunks[0];
  assert.equal(b.x, ghost.x);
  assert.equal(b.y, ghost.y);
  assert(b.vx > 0 && b.vy < 0 && b.spin > 0);
  assert(!s.hearthPlaceSelected({x:0, y:0}, true));
  assert.equal(s.forgeCount('coal'), 1);
  console.log('PASS forgiving edge, exact preview, momentum and cancel');
}
