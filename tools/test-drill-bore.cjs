// Run with node tools/test-drill-bore.cjs. Use the actual save encoder,
// cutting stroke, material probes and random-access collision geometry.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const read = name => fs.readFileSync(path.join(__dirname, '../js/sluice', name + '.js'), 'utf8');
function functions(name, ...names) {
  const src = read(name);
  return names.map(id => {
    const i = src.indexOf('  function ' + id + '(');
    assert.ok(i >= 0, id);
    return src.slice(i, src.indexOf('\n  }', i) + 4);
  }).join('\n');
}
const side = 32, worldSize = 8;
const game = vm.createContext({
  TILE:side, WORLD_COLS:worldSize, COLS:worldSize, TOTAL_ROWS:worldSize, DECK_ROW:1,
  SKY_ROWS:1, softProjectEnabled:true, jelloBodies:[], terrainClearedKinds:{}, btoa, atob,
  world:Array.from({length:worldSize}, () => Array(worldSize).fill(null)),
  surfaceBasinAtPoint:() => null, surfaceBasinByCol:[], surfaceBasinByColVer:0, surfacePondBasins:[],
  DRILL_MODELS:[null,{radius:11.6}], ORES:{stone:{hp:2}, dirt:{hp:1}, gold:{hp:4}},
  drillBoresDirty:false, worldSnowEnabled:true, sluiceShaftCol:() => 0,
  liquidDrillBoreChanged:() => wakes[0]++, smokeDrillBoreChanged:() => wakes[1]++,
  snowDrillBoreChanged:() => wakes[2]++
});
const wakes = [0,0,0];
vm.runInContext([
  functions('100-render-terrain','tileHash01'), functions('160-render-mountains','mtnEase'),
  functions('030-worldgen','liquidWorldSolidAt','liquidTerrainTileSolid','liquidWorldSolidGrid'),
  functions('070-collision-liquids','tileAt','solidAt','liquidLineClear'),
  functions('047-save','saveClearedRowFlags','saveSerializeWorld','saveDecodeWorld'),
  functions('157-particle-rain','rainDropsFall'),
  functions('158-rain-lakes','rainLakeDepth','rainLakeLined'),
  functions('340-jello','jelloWorldSolidAt'), functions('159-snow-physics','snowFlakeBlocked'),
  ...['127-drill-soil','128-drill-geometry','128-drill-imprints','128-drill-contact','344-soft-terrain'].map(read)
].join('\n'), game);
const r = 3, c = 5, left = c * side, top = r * side;
function cut(dir, progress, radius) {
  const tile = game.world[r][c];
  game.recordDrillBore({drill:{r,c,dirVec:dir}, axis:.2, soil:tile.type === 'dirt',
    model:{wheel:radius<=7.4}, grain:new Array(17).fill(.35),
    progress, radius, bite:1, feed:4 + 25 * progress - radius}, tile, progress);
  return game.drillBoreRows(r,c);
}
function verify(rows) {
  const rects = game.drillBoreSolidRects(r,c);
  const grid = new Uint8Array(side * side);
  game.liquidWorldSolidGrid(grid, left + .5, top + .5, 1, side, side);
  for (let y = 0; y < side; y++) for (let x = 0; x < side; x++) {
    const px = left + x + .5, py = top + y + .5, open = !!(rows[y] & (1 << x));
    assert.equal(game.drillBoreOpenAt(r,c,px,py), open);
    assert.equal(game.liquidWorldSolidAt(px,py), !open);
    assert.equal(grid[y * side + x], +!open);
    assert.equal(game.jelloWorldSolidAt(px,py), !open);
    assert.equal(game.snowFlakeBlocked(px,py,0,true), !open);
    assert.equal(rects.some(b => px >= b.l && px < b.r && py >= b.t && py < b.b), !open);
  }
  assert.equal(game.solidAt(left+16,top+16,1,1),true,'rig still needs the final hit');
}
for (const radius of [6.2,10.4,11.6]) for (const type of ['stone','dirt','gold']) {
  const original = Object.freeze({type,hp:game.ORES[type].hp});
  game.world[r][c+1] = original;
  for (const dirs of ['l','r','u','d','du','lr','dr','uld']) {
    game.world[r][c] = original;
    let rows = new Uint32Array(side);
    for (const direction of dirs) {
      for (const depth of [.09,.32,.52,.75,.92]) {
        const next = cut(direction,depth,radius);
        assert.ok(rows.every((bits,i) => (bits & ~next[i]) === 0),'carved pixels cannot grow back');
        rows = next;
      }
    }
    assert.equal(game.world[r][c+1].bore,undefined,'copy on write');
    assert.equal(cut(dirs.at(-1),.92,radius),rows,'release or recoil preserves the cached mask');
    verify(rows);
    const save = JSON.parse(JSON.stringify(game.saveSerializeWorld()));
    game.world = game.saveDecodeWorld(save).grid;
    assert.deepEqual([...game.drillBoreRows(r,c)], [...rows], 'saved contours reproduce exactly');
    if (dirs === 'd' || dirs === 'du') {
      const wall = game.softTerrainSweep(left+16,top-4,left+16,top+34,r-1,c,r+1,c);
      if (dirs === 'du') assert.equal(wall,null,'through passage');
      else assert.ok(wall && wall.lo > .66 && wall.lo < .98,'back of the cut supports gel');
      assert.ok(game.softTerrainSweep(left+3,top-4,left+3,top+34,r-1,c,r+1,c),'retained ledge');
    }
    game.world[r][c] = null;
    assert.equal(game.drillBoreRows(r,c),null);
    assert.equal(game.liquidWorldSolidAt(left+3,top+1),false,'break clears the last ledge');
  }
}
// Probe the last pixel of rock between two cuts at 645 pixels/sec.
// The old three-pixel weather stride could jump over it entirely.
const droplet = () => ({x:left+16.5,y:top-2,vx:0,vy:645,size:.5,age:0});
const landed = [];
Object.assign(game, {
  rain:{drops:[], cells:{}}, rainContactBounds:{}, snow:{bed:new Map()},
  windX:[0], windY:[0], p4Fan:{power:0}, p4AirAll:() => {},
  rainCell:() => 0, rainContactCount:() => 0, snowContactRadius:() => .7,
  snowBedContact:() => false, cam:{x:0,y:0}, screenW:256, screenH:256,
  rainLand:(p,x,y) => {landed.push(y-top);return true;}
});
game.world[r][c] = {type:'stone',hp:2};
cut('u',.43,6.2);
for (let depth = .4; depth <= .8; depth += .01) {
  const rows = cut('d',depth,6.2);
  if (rows.filter(bits => !(bits & (1 << 16))).length !== 1) continue;
  assert.ok(!game.liquidLineClear(left+16.5,top+12,left+16.5,top+22),'suction stops at a thin rib');
  game.rain.drops = [droplet()];
  game.rainDropsFall(.05,null,side);
  assert.equal(landed.length,1);
  assert.ok(landed[0] > 5 && landed[0] < 20,'drop landed at the divider');
  break;
}
assert.equal(landed.length,1,'exercised a single-pixel divider');
cut('d',.95,6.2);
assert.ok(game.liquidLineClear(left+16.5,top+12,left+16.5,top+22),'suction through a connected cut');
game.rain.drops = [droplet()];
game.rainDropsFall(.05,null,side);
assert.ok(game.rain.drops.length === 1 && game.rain.drops[0].y > top+28,'open channel passes rain');
const pond = {cL:c, cR:c, d:2};
for (const j of [r-2,r-1,r]) for (const i of [c-1,c,c+1]) game.world[j][i] = {type:'stone',hp:2};
assert.ok(game.rainLakeLined(pond));
cut('u',.5,6.2);
assert.ok(game.rainLakeLined(pond),'closed underside stays sealed');
cut('d',.72,6.2);
assert.ok(!game.rainLakeLined(pond),'a cut touching the lake keeps real water positions');
assert.ok(wakes[0] && wakes.every(n => n === wakes[0]));
console.log('PASS all directions, crossed cuts, grain and liquid contacts, slime sweeps, saves and final release');
