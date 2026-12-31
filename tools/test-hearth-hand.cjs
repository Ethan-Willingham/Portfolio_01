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
  s.sfxPlay = (key, opts) => { if (key === 'hearth-coal' && bed.impact > 0.28) impacts++; };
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
{
  const {s, bed, box} = setup();
  s.hearthHand.rack = true;
  s.hearthHand.mode = 'hand';
  assert.equal(s.hearthSelectMaterial('methaneice'), false);
  assert(s.hearthHand.rack, 'empty bins leave the rack open');
  assert.equal(s.hearthHand.material, 'coal');
  assert.equal(s.hearthHand.mode, 'hand');
  assert.match(s.bathNotice, /Out of methane ice/);
  const p = {x:box.x + box.w / 2, y:box.y + box.h / 2};
  for (const id of s.HEARTH_MATERIAL_ORDER) {
    s.forgeGive(id, 1); s.hearthHand.rack = true;
    const illustration = s.hearthRackIcon(id);
    assert(s.hearthSelectMaterial(id));
    assert(!s.hearthHand.rack);
    assert(s.hearthPlaceSelected(p, true));
    assert.equal(s.hearthHand.mode, 'hand', 'last piece releases input');
    assert.equal(s.hearthRackIcon(id), illustration);
    assert.equal(bed.chunks.at(-1).material, id);
    assert.equal(s.hearthMaterialCount(id), 0);
    assert(!s.hearthQuickFuel());
  }
  assert.equal(bed.chunks.length, s.HEARTH_MATERIAL_ORDER.length);
  console.log('PASS empty bins, all six materials, stable illustrations and last-piece release');
}
{
  const {s, bed, box} = setup();
  s.forgeGive('coal', 2);
  s.hearthHand.mode = 'hand';
  const coal = s.hearthAddChunk('boiler', 428, 100);
  const e = {pointerId:9, button:0, pointerType:'touch',
    clientX:box.x + coal.x*box.w/s.HEARTH_WIDTH,
    clientY:box.y + (coal.y-s.HEARTH_TOP)*box.h/s.HEARTH_HEIGHT + 20};
  const before = [coal.x,coal.y];
  assert(s.hearthPointerDown(e) && s.hearthDrag.b === coal);
  assert(s.hearthPointerUp(e));
  assert.deepEqual([coal.x,coal.y], before, 'a tap near the coal cannot move it');
  assert(s.hearthLightChunk(bed,coal));
  assert(s.hearthPointerDown(e));
  assert(s.hearthPointerUp({...e, clientX:0, clientY:0}));
  assert.equal(s.hearthMaterialCount('coal'), 2);
  assert.equal(bed.chunks[0], coal);
  assert.match(s.bathNotice,/cold, unused/);
  console.log('PASS finger-sized coal target, steady tap and hot return refusal');
}
{
  const {s, bed} = setup();
  s.forgeGive('coal', 1);
  const button = { action:'drop', x:20, y:200, w:140, h:50 };
  s.hearthButtons=[button];
  const down = {pointerId:6, button:0, pointerType:'touch', clientX:42, clientY:221};
  const up = {...down, clientX:59, clientY:228};
  assert(s.hearthPointerDown(down));
  assert(s.hearthPointerMove(up));
  assert(!s.hearthPress.dragging);
  assert(s.hearthPointerUp(up));
  assert.equal(bed.chunks.length, 1);
  console.log('PASS finger drift inside Add coal still delivers one drop');
}
{
  const {s, box} = setup();
  s.forgeGive('coal', 3);
  s.hearthSelectMaterial('coal');
  let ghosts = 0;
  s.BLD = {cream:'#fff'};
  s.hearthDrawFuelGhost = () => ghosts++;
  const canvas = new Proxy({}, {get:()=>()=>{}});
  const e = {pointerId:7, button:0, pointerType:'touch',
    clientX:box.x + box.w/2, clientY:box.y + box.h/2};
  s.hearthPointerDown(e);
  s.hearthDrawHand(canvas, {box});
  assert.equal(ghosts, 1);
  s.hearthPointerUp(e);
  s.hearthDrawHand(canvas, {box});
  assert.equal(ghosts, 1, 'lifting a finger leaves only the physical coal');
  s.hearthPointerMove({...e, pointerType:'mouse'});
  s.hearthDrawHand(canvas, {box});
  assert.equal(ghosts, 2, 'mouse hover still previews the next piece');
  console.log('PASS no lingering placement ghost after a touch');
}
