// An autosave spread over frames (049-save-job.js) must hold exactly what an instant save would have, however
// much is dug, drilled or refilled while it is under way. node tools/test-save-job.cjs
const fs = require('fs'), path = require('path'), vm = require('vm'), assert = require('assert');
const read = f => fs.readFileSync(path.join(__dirname, '../js/sluice/' + f), 'utf8');
function game(seed, rows, cols) {
  const store = new Map(), c = vm.createContext({ console: { log() {}, warn() {} }, store, performance, btoa: s => Buffer.from(s, 'binary').toString('base64'), atob: s => Buffer.from(s, 'base64').toString('binary'),
    localStorage: { setItem: (k, v) => { if (store.full) { const e = Error('full'); e.name = 'QuotaExceededError'; throw e; } store.set(k, v); }, getItem: k => store.has(k) ? store.get(k) : null, removeItem: k => store.delete(k) },
    document: { addEventListener() {}, hidden: false }, location: { search: '' } });
  c.window = c; c.addEventListener = () => {};
  // Timers run by hand, so that a menu can be held open for as long as a check needs.
  c.timers = []; c.setTimeout = (fn, ms) => { c.timers.push({ fn, ms }); return c.timers.length; };
  vm.runInContext(`var seed=${seed};function rnd(){seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;}
    var TOTAL_ROWS=${rows},WORLD_COLS=${cols},COLS=${cols},TILE=32,SKY_ROWS=4,ORES={dirt:{hp:3},stone:{hp:5},coal:{hp:4},gold:{hp:9},jello:{hp:8},foundation:{hp:999999}};
    var DIRT=Object.freeze({type:'dirt',hp:3}),STONE=Object.freeze({type:'stone',hp:5}),world=[],terrainClearedKinds={},lunarActive=false,lunar={},introPhase='done',gameOver=false,gameWon=false,gamePhysicsBlocked=false;
    function tile(){var r=rnd();return r<.62?DIRT:r<.9?STONE:r<.95?{type:'coal',hp:4,shiny:r<.905}:r<.97?{type:'gold',hp:rnd()<.5?9:4}:null;}
    for(var r=0;r<TOTAL_ROWS;r++){world[r]=[];for(var k=0;k<WORLD_COLS;k++)world[r][k]=r<SKY_ROWS?null:tile();}
    var money=5,cargo=[1,2],depthRecord=9,upgrades={a:1},player={x:400,y:3000,fuel:1,hull:1,onGround:true},timeOfDay=.3,moonPhase=0,paydirt={revision:3},drillBoresDirty=false,siphon={tank:[0],passenger:null},skySlimes=[],bathGuests=[],bathServed=0,bathGuestCap=1;
    var teleporters=0,balloons=0,bombsSmall=0,bombsLarge=0,reserveFuel=0,oilGallons=0,lastDockTown=0,ledgerData={},seamComplete=false,tutorialDone=true,surfacePonds=[],worldPondStyle='regular',forgeStock={coal:1,iron:0,flint:0,steel:0},hearthJob={stage:'empty',hits:0},hearthBeds={boiler:{fuelSeconds:0},forge:{fuelSeconds:0}};
    var snowList=[],waterList=[];for(var i=0;i<41000;i++)snowList.push(rnd()*9999-20,rnd()*400,0,rnd()<.1?rnd()*60-30:0);for(i=0;i<3111;i++)waterList.push(rnd()*9999,rnd()*300);
    function rigExhaustSave(){return {id:'a'};}function paydirtSave(){return {r:paydirt.revision};}function rainSave(){return {enabled:true,snow:{version:2,particles:snowList.slice()},water:waterList.slice()};}function p4WindSave(){return {};}function lunarSave(){return null;}
    function bathServiceSave(){return {served:bathServed};}function skySlimeSave(){return [];}function surfaceSlimeSave(){return [];}function siphonSave(){return {};}function mineralLiquidSave(){return {deposits:[],parked:{'1:2':waterList.slice(0,300),'3:4':[1,2,3]}};}
    ${read('211-miner-wrecks.js')}
    minerWrecks.push({x:120,y:320,dir:1,hull:3,tool:0,parts:[{id:0,x:120,age:0},{id:1,x:102,age:.3},{id:2,x:140,age:0}]});
    function playerTownIndex(){return 0;}function showMsg(){}function applyDeathPenalty(){}function validDrillBore(b){return !!b&&!!b.faces;}
    ${read('047-save.js').replace('  // Persist on tab close / hide.', '  return;')}`.replace(/\n  return;[\s\S]*$/, '\n') + read('048-creek-storage.js') + read('049-save-job.js'), c);
  const run = x => vm.runInContext(x, c);
  run('SAVE_DISABLED=false;SAVE_SLICE_MS=.15;');
  const slots = () => [c.SAVE_KEY_A,c.SAVE_KEY_B].filter(k => store.has(k)).map(k => JSON.parse(store.get(k)));
  return { run, store, slots, latest: () => slots().sort((a, b) => b.n - a.n)[0] };
}
// Plain JSON of the decoded ground, labels and all, so two encodings can be compared.
const ground = `(function(w){var d=saveDecodeWorld(w),k={};Object.keys(d.clearedKinds).sort().forEach(function(n){k[n]=d.clearedKinds[n];});return JSON.stringify([d.grid,k]);})`;
let frames = 0, changes = 0;
function same(a, b, name) {
  if (a === b) return;
  const [x, k] = JSON.parse(a), [y, l] = JSON.parse(b);
  for (let r = 0; r < y.length; r++) for (let c = 0; c < y[r].length; c++) if (JSON.stringify(x[r][c]) !== JSON.stringify(y[r][c])) assert.fail(name + ' differs at ' + r + ':' + c + ' ' + JSON.stringify(x[r][c]) + ' should be ' + JSON.stringify(y[r][c]));
  for (const n of new Set([...Object.keys(k), ...Object.keys(l)])) if (k[n] !== l[n]) assert.fail(name + ' label ' + n + ' ' + k[n] + ' should be ' + l[n]);
}
for (let trial = 0; trial < 6; trial++) {
  const g = game(11 + trial, trial % 2 ? 1412 : 300, trial % 2 ? 320 : 64);
  g.run(`for(var n=0;n<${trial * 500};n++){var r=SKY_ROWS+Math.floor(rnd()*(TOTAL_ROWS-SKY_ROWS)),k=Math.floor(rnd()*WORLD_COLS);if(world[r][k]){terrainClearedKinds[r+':'+k]=rnd()<.5?'dirt':'stone';world[r][k]=null;}}`);
  assert.strictEqual(g.run(`saveNow('dock')`), true); assert.strictEqual(g.store.size, 0, 'nothing is written on the spot');
  let instant = null, steps = 0;
  while (g.run('!!saveJob') && steps++ < 20000) {
    // Dig, refill, and wear a tile in place beside the rig, between any two slices.
    g.run(`(function(){if(rnd()<.5){var r=Math.floor(player.y/TILE)+Math.floor(rnd()*30)-10,k=Math.floor(rnd()*WORLD_COLS);if(world[r]&&world[r][k]){terrainClearedKinds[r+':'+k]='dirt';world[r][k]=null;saveNoteRow(r);}}
      if(rnd()<.2){var q=SKY_ROWS+Math.floor(rnd()*90),m=Math.floor(rnd()*WORLD_COLS);world[q][m]={type:'gold',hp:9};delete terrainClearedKinds[q+':'+m];if(rnd()<.5||!/names|rows/.test(saveJob.phase))saveNoteRow(q);} // a change nobody reports is caught by the check pass
      var p=Math.floor(player.y/TILE)+1,z=Math.floor(rnd()*WORLD_COLS),t=world[p]&&world[p][z];if(t){if(Object.isFrozen(t))t=world[p][z]={type:t.type,hp:t.hp};t.hp=Math.max(1,t.hp-1);if(rnd()<.3)t.bore={progress:rnd(),faces:{}};}
      player.y=Math.max(200,Math.min((TOTAL_ROWS-4)*TILE,player.y+(rnd()-.5)*24));money++;})()`); changes++;
    const before = g.run('saveJob&&saveJob.phase');
    const now = before === 'moment' ? g.run(`JSON.stringify([${ground}(saveSerializeWorld()),money,JSON.stringify(rainSave().snow.particles),JSON.stringify(waterList)])`) : null;
    g.run('saveJobStep()'); frames++;
    if (now && g.run(`!saveJob||saveJob.phase!=='moment'`)) { instant = JSON.parse(now); g.run('snowList.length=8;waterList.reverse();'); }
  }
  const saved = g.latest(); assert(saved && instant, 'saved'); g.run('var back=null'); const env = g.run(`(function(){var e=creekParticles(JSON.parse(${JSON.stringify(JSON.stringify(saved))}),creekUnpack);return e;})()`);
  same(g.run(`${ground}(${JSON.stringify(saved.world)})`), instant[0], trial + ' ground'); assert.strictEqual(saved.profile.money, instant[1]);
  const f = a => JSON.stringify(Array.from(a, Math.fround)); assert.strictEqual(f(env.rain.snow.particles), f(JSON.parse(instant[2])), 'snow'); assert.strictEqual(f(env.rain.water), f(JSON.parse(instant[3])), 'water');
  assert.deepStrictEqual(Array.from(env.mineralLiquids.parked['3:4']), [1, 2, 3]);
  assert.deepStrictEqual(saved.wrecks, [{x:120,y:320,dir:1,hull:3,tool:0,at:[120,null,140]}]);
  assert(steps > 5, 'spread over frames');
}
// The packer matches the one-piece one, for every length around a buffer's edge.
const g = game(3, 40, 20);
for (const n of [64, 65, 71, 3839, 3840, 3841, 7680, 20011]) assert.strictEqual(g.run(`(function(){var a=[];for(var i=0;i<${n};i++)a.push((rnd()-.5)*20000);var P=saveListStart(a);while(!saveListStep(P,97));var d=P.out.join(''),w=creekPack(a);return d===w.data&&saveListCount(d)===w.count;})()`), true, 'packed ' + n);
// Leaving the page saves at once and drops the slow one. A save asked for meanwhile follows it.
g.run(`saveNow('dock');saveJobStep();`); assert.strictEqual(g.run(`saveNow('hide')`), true); assert.strictEqual(g.run('saveJob'), null); assert.strictEqual(g.slots().length, 1);
assert.strictEqual(g.store.get('sluice.valley.started'),'1','instant write marks the valley');
g.store.delete('sluice.valley.started');
g.run(`saveCooldownT=0;saveNow('bath-order');saveNow('bath-order');`); for (let i = 0; i < 4000 && g.run('!!saveJob'); i++) g.run('saveJobStep()'); assert.strictEqual(g.slots().length, 2);
assert.strictEqual(g.store.get('sluice.valley.started'),'1','sliced write marks the valley');
assert.strictEqual(g.run('saveAgain'), 'bath-order'); g.run('saveCooldownT=8;saveJobStep();'); assert.strictEqual(g.run('!!saveJob'), true, 'the second request is not lost');
// With a menu open no frame carries a save along: the timer does, and a second purchase made meanwhile is saved too.
{
  const m = game(5, 120, 40), wait = ms => { const until = performance.now() + ms; while (performance.now() < until); };
  m.run(`saveNow('shop');`); assert.strictEqual(m.run('timers.length'), 1, 'one timer waits beside the job');
  m.run('saveJobStep()'); m.run('timers.shift().fn()'); assert(m.run('!!saveJob') && m.store.size === 0 && m.run('timers[0].ms') === 300, 'it stays out of the way while frames do the work');
  wait(260); let ticks = 0;
  m.run(`money=777;saveNow('shop');`); assert.strictEqual(m.run('saveAgain'), 'shop');
  while (m.run('timers.length') && ticks++ < 4000) m.run('timers.shift().fn()');
  assert.strictEqual(m.run('saveJob'), null); assert.strictEqual(m.run('saveAgain'), ''); assert.strictEqual(m.latest().profile.money, 777, 'the last purchase is in storage without a single frame');
  assert.strictEqual(m.run('saveJobTimer'), 0, 'and the timer stops');
}
// A new world, or full storage, ends it cleanly.
g.run('var keep=world;world=world.slice();saveJobStep();'); assert.strictEqual(g.run('saveJob'), null); g.run('world=keep;saveAgain="";');
g.store.full = true; g.store.clear(); g.run(`saveNow('bath-order');`); for (let i = 0; i < 4000 && g.run('!!saveJob'); i++) g.run('saveJobStep()'); assert.strictEqual(g.run('saveLastOk'), false); assert.strictEqual(g.run('saveRetryT'), 30);
console.log('PASS ' + frames + ' slices with ' + changes + ' changes to the ground between them: saves match an instant one exactly');
