// Run with Node, playwright-core and an isolated Chrome for Testing binary.
// Old and new games share one disposable origin. No installed profile is read.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {execFileSync} = require('node:child_process');
const {chromium} = require('playwright-core');

const root = path.resolve(__dirname, '..');
const origin = 'http://127.0.0.1:29373';
const executablePath = path.join(require('node:os').homedir(), '.local/bin/agent-chrome-for-testing');
const legacyFile = (rev, name) => execFileSync('git', ['show', rev + ':' + name], {
  cwd: root, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024
});
const fragments = path.join(root, 'js/sluice');
const current = fs.readdirSync(fragments).filter(n => /^\d{3}-.*\.js$/.test(n))
  .sort().map(n => fs.readFileSync(path.join(fragments, n), 'utf8')).join('');

// The following two functions run inside the game only in the intercepted responses.
function seedLegacy() {
  money = 179;
  if (!saveNow('manual')) throw Error('failed to create first v4 slot');
  money = 48291;
  upgrades.fuelLevel = 3;
  upgrades.drillLevel = worldRainEnabled ? 3 : 4;
  // Separate reverse jets were sold in the last public build.
  if ('diveLevel' in upgrades) upgrades.diveLevel = 1;
  depthRecord = 244;
  teleporters = 2;
  reserveFuel = 1;
  p3.shells = 31;
  p3.earned = 82;
  p3.signal = 1;
  cargo = [{type:'gold', shiny:true}];
  paydirt.held.topsoil = 7;
  paydirt.stored.topsoil = 12;
  const c = 153;
  for (let r = SKY_ROWS; r < 62; r++) {
    world[r][c] = null;
    terrainClearedKinds[r + ':' + c] = 'dirt';
  }
  world[62][c] = {type:'gold', hp:1, shiny:true,
    bore:{progress:0.5, faces:{d:{v:0, feed:1, bite:0.5, progress:0.5}}}};
  player.x = (c + 0.5)*TILE - PLAYER_W/2;
  player.y = 62*TILE - PLAYER_H;
  player.fuel = 41;
  player.hull = 65;
  // Even inside the later Glass Cathedral expansion, a partial bore
  // belongs to the save. Place one in the old basin floor.
  const glass = hollowsSites[3];
  world[glass.base+1][glass.c] = {type:'stone',hp:ORES.stone.hp,
    bore:{progress:0.125,faces:{d:{v:0,feed:2,radius:6.55,bite:1,progress:0.125}}}};
  hollowsSites[0].found = true;
  bathCarveRoom();
  bathGuestAccept(skySlimeFresh(4200, 68));
  bathServed = 9;
  bathHouse.gear.bucket.x = 1191;
  mineralLiquidPark(0, 1104, 612*TILE);
  mineralLiquidPark(2, 4904, 60*TILE);
  skySlimes.length = 0;
  skySlimes.push(skySlimeFresh(5095, 42));
  siphon.passenger = skySlimeRecord(skySlimeFresh(5401, 23));
  siphon.tank[0] = 732;
  lunar = lunarMake();
  lunar.trips = 2;
  lunarRemove(lunar,LUNAR_PODS[0].r*LUNAR_COLS+LUNAR_PODS[0].c);
  if (!worldRainEnabled) lunarBegin([LUNAR_PAD*TILE,100,-1]);
  if (worldRainEnabled) {
    for (let i = 0; i < 40; i++) {
      rain.parked.push(4905.25, 1920 + i/4);
      snow.parked.push(4912.5, 1900 + i/4, 1, 0);
    }
    snow.grains.push({x:4032, y:42, vx:3, vy:1, physical:true, size:0.75, phase:0.5});

    const s = watershedPockets[0];
    s.open = true;
    s.head = 885;
    s.nozzle = s.seal[0];
  }
  bathPickSite();
  bathSilosExteriorRect();
  if (!saveNow('manual')) throw Error('failed to create second v4 slot');
  const before = inspectMine(saveLoadEnvelope());
  SAVE_DISABLED = true;
  return before;
}

function inspectMine(env) {
  const start = (WORLD_COLS - 320)/2;
  const {grid, clearedKinds} = saveDecodeWorld(env.world);
  const rows = (from, end, left, width) => grid.slice(from,end).map(row =>
    row.slice(left,left+width).map(tile => tile ? tile.type : '').join(','));
  const fluid = Object.values(env.mineralLiquids.parked).flat();
  const parcels = [];
  for (let i = 0; i < fluid.length; i+=3) {
    if ([612*TILE,60*TILE].includes(fluid[i+2])) parcels.push(fluid.slice(i,i+3));
  }
  const p = env.profile, b = env.bathhouse, s = env.rain.snow;
  return {
    width:WORLD_COLS, game:GAME_VERSION, wrecks:env.wrecks,
    player:env.player, pad:pumpPadRect().x, door:banyaDoorX0,
    keep:[p.money, p.depthRecord, {diveLevel:0, scoopLevel:0, ...p.upgrades}, p.teleporters, p.reserveFuel, env.creek.shells,
      env.creek.earned, env.creek.signal, env.cargo, env.paydirt.held.topsoil, env.paydirt.stored.topsoil, env.siphon.tank],
    mine:rows(0,404,start,320),
    damage:grid[62][start+153], dug:clearedKinds['61:'+(start+153)],
    silo:b.silos.siteX, moon:env.moon,
    inside:b.guests.map(g => [g.s.id,g.s.x,g.s.y]),
    bath:[b.ready,b.served,b.silos.tanks,b.lodge.gear.bucket.x,rows(BATH_TOP_ROW,BATH_BOT_ROW+2,8,48)],
    guest:env.skySlimes.slimes[0].x, passenger:env.siphon.passenger.x,
    residents:env.surfaceSlimes.residents.map(r => [r.id,r.home,r.x,r.y]),
    glassCut:grid[hollowsSites[3].base+1][hollowsSites[3].c],
    hollow:hollowsSites.map(h => [h.c,h.crown,h.found]),
    ponds:env.ponds.map(l => [l.cL,l.cR,l.d]),
    pockets:env.watershed.pockets, deposits:env.mineralLiquids.deposits, parcels,
    wet:env.rain.enabled,
    rain:s && env.rain.water.filter((v,i,a) => i%2===0 && a[i+1]===1920),
    snow:s && s.particles.filter((v,i,a) => i%4===0 && a[i+1]===1900),
    grain:s && s.grains.find(a => a[1]===42 && a[2]===3), wind:s && s.field.wind,
    newAreas:[[150,20],[150,620],[464,320]].map(([r,c]) =>
      grid[r].slice(c-10,c+10).some(t => t && ORES[t.type] && t.type!=='bedrock'))
  };
}

function check(before, after) {
  const dc = 160, dx = dc*32;
  assert.equal(after.width, 640);
  assert.deepEqual(after.wrecks, [], 'Old mines start with no wrecks');
  assert.deepEqual(after.player, {...before.player, x:before.player.x + dx});
  assert.deepEqual(after.keep, before.keep);
  assert.equal(before.keep[0],48291,'newest legacy slot');
  assert.equal(after.pad, before.pad + dx);
  assert.ok(before.silo > 0);
  assert.equal(after.silo,before.silo + dx);
  assert.equal(after.door, before.door + dx);
  // The Glass Cathedral bed grew in v32.1.23. Only unworked dirt
  // and stone inside its new basin may have been removed on import.
  assert.equal(before.glassCut.bore.faces.d.radius,6.55);
  assert.deepEqual(after.glassCut,before.glassCut,'keep the interrupted bore on the old floor');
  const [glassCol,glassCrown]=before.hollow[3];
  const oldBed=[1,2,1,1,2,1], deepBed=[1,2,2,3,4,4,4,3,2,2,1];
  for (let r=0;r<404;r++) {
    if (before.mine[r]===after.mine[r]) continue;
    const prior=before.mine[r].split(','), restored=after.mine[r].split(',');
    for (let c=0;c<prior.length;c++) {
      if (prior[c]===restored[c]) continue;
      const offset=c-glassCol, depth=r-glassCrown-9;
      assert.ok(depth>=(oldBed[offset+2]||0) && depth<deepBed[offset+5], 'terrain at '+r+','+c);
      assert.ok(['stone','dirt'].includes(prior[c]) && restored[c]==='', 'only earth was removed');
    }
  }
  assert.equal(after.dug,'dirt');
  assert.ok(after.damage.bore);
  assert.deepEqual(after.damage,before.damage);
  assert.deepEqual(after.bath,before.bath);
  assert.ok(before.inside.length);
  assert.deepEqual(after.inside,before.inside);
  assert.deepEqual(after.moon,before.moon);
  assert.ok(after.parcels.some(a => a[0]===0 && a[1]===1104 && a[2]===612*32));
  assert.ok(after.parcels.some(a => a[0]===2 && a[1]===4904+dx && a[2]===60*32));
  assert.equal(after.guest,before.guest+dx);
  assert.equal(after.passenger,before.passenger+dx);
  assert.ok(before.residents.length);
  assert.equal(after.residents.length,before.residents.length);
  // A freshly hydrated soft-body's mesh centroid can differ by a subpixel.
  before.residents.forEach(([id,h,x,y],i)=>{
    const [id2,h2,x2,y2] = after.residents[i];
    assert.equal(id2,id);
    assert.equal(h2,h+dx);
    assert.ok(Math.hypot(x2-x-dx,y2-y)<0.5);
  });
  assert.deepEqual(after.hollow,before.hollow.map(([c,r,f])=>[c+dc,r,f]));
  assert.deepEqual(after.ponds.slice(0,before.ponds.length),before.ponds.map(([l,r,d])=>[l+dc,r+dc,d]));
  assert.equal(after.wet,before.wet);
  if (before.wet) assert.ok(before.pockets.length && before.pockets[0][5]);
  assert.deepEqual(after.pockets,before.pockets.map(([c,r,k,o,h,n])=>[c+dc,r,k,o,h,n && {...n,c:n.c+dc}]));
  assert.deepEqual(after.deposits,before.deposits.map(p=>({...p,c:p.c+dc})));
  if (before.wet) {
    assert.ok(after.rain.includes(4905.25+dx));
    assert.ok(after.snow.includes(4912.5+dx));
    assert.deepEqual(after.grain,[4032+dx,42,3,1,1,1,0.75,0.5]);
    assert.equal(after.wind,before.wind+dx);
  }
  assert.ok(after.newAreas.every(Boolean));
}

async function scenario(browser,wet,rev,version) {
  console.log('Importing ' + version);
  console.log(wet ? 'Wet valley, rig at 58 m' : 'Dry valley, rig on Moon');
  let old = true;
  const p = await browser.newPage();
  try {
    const errors = [];
    p.on('pageerror',e=>errors.push(e.message));
    p.on('console',e=>{if (/save:/.test(e.text())) console.log(e.text())});
    await p.route('**/*', async route => {
      const url = new URL(route.request().url());
      if (url.origin !== origin) return route.abort();
      const file = decodeURIComponent(url.pathname).slice(1);
      const local = path.resolve(root,file);
      if (!local.startsWith(root+path.sep) || !fs.existsSync(local)) return route.fulfill({status:404,body:''});
      if (old && file==='grand-motherload.html') return route.fulfill({contentType:'text/html',body:legacyFile(rev,file)});
      if (file!=='js/sluice.js') return route.fulfill({path:local});
      const source = (old ? legacyFile(rev,file) : current)
        .replace('function p3Reset() {', () => `
          ${seedLegacy}
          ${inspectMine}
          window.seed = seedLegacy;
          window.wipe = () => {
            SAVE_DISABLED = false;
            saveWipe();
            const empty = saveLoadEnvelope() === null;
            SAVE_DISABLED = true;
            return empty;
          };
          function p3Reset() {`)
        .replace('saveApply(__saveEnv, true);', () => `
          saveApply(__saveEnv, true);
          bathPickSite();
          if (!saveNow('manual')) throw Error('v5 write failed');
          window.restored = inspectMine(saveLoadEnvelope());
          SAVE_DISABLED = true;
        `);
      return route.fulfill({contentType:'text/javascript', body:source});
    });
    async function boot() {
      await p.goto(origin+'/grand-motherload.html?rain='+Number(wet),{waitUntil:'domcontentloaded'});
      await p.waitForFunction(()=>document.getElementById('game-intro')?.dataset.state==='ready');
      assert.deepEqual(errors,[]);
    }
    const slots = () => p.evaluate(()=>['a','b'].map(k => localStorage.getItem('sluice.hollow.v4.'+k)));
    await boot();
    const before = await p.evaluate(()=>window.seed());
    assert.equal(before.game,version);
    assert.equal(before.keep[2].diveLevel,version==='v29.9.0'?0:1);
    assert.equal(before.width,320);
    assert.equal(before.wet,wet);
    assert.equal(!!before.moon.pos,!wet);
    const v4 = await slots();
    assert.ok(v4.every(Boolean));
    old = false;
    for (const phase of ['import','reload']) {
      await boot();
      const after = await p.evaluate(()=>window.restored);
      assert.ok(after,'restoration failed');
      check(before,after);
      assert.ok((await slots()).every((v,i)=>v===v4[i]),'v4 changed');
      console.log(phase+' PASS. Shifted by 160 columns and kept the local bathhouse.');
    }
    assert.ok(await p.evaluate(()=>['a','b'].every(k =>
      JSON.parse(localStorage.getItem('sluice.hollow.v5.'+k))?.world.cols===640)));
    assert.ok(await p.evaluate(()=>window.wipe()));
    assert.ok((await slots()).every((v,i)=>v===v4[i]));
    console.log('New game PASS. Legacy slots preserved without resurrection.');
  } finally { await p.close(); }
}

async function main() {
  const browser = await chromium.launch({executablePath, headless:true,
    args:['--enable-unsafe-webgpu','--ignore-gpu-blocklist']});
  try {
    for (const [rev,version] of [['edb75dad2','v29.14.0'], ['f2c3d4424','v29.9.0']]) {
      await scenario(browser,true,rev,version);
      await scenario(browser,false,rev,version);
    }
  } finally { await browser.close(); }
}
main().catch(e=>{console.error(e); process.exitCode=1;});
