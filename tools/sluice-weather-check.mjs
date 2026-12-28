// Run with node tools/sluice-weather-check.mjs. Uses the actual source
// fragments so the unit conversion is checked without a GPU or a browser.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';

const source = name => readFileSync(new URL('../js/sluice/'+name+'.js', import.meta.url),'utf8');
function declaration(name, fn) {
  const code=source(name);
  const i=code.indexOf('  function '+fn+'('), j=code.indexOf('\n  }',i);
  assert.ok(i>=0 && j>i,fn);
  return code.slice(i,j+4);
}
const world = vm.createContext({
  worldSnowEnabled:true,worldRainEnabled:true,weatherTune:{precipMode:2},
  rain:{climate:{}},snow:{temperature:-4,time:0},weather:{pcp:.58},smokeTune:{},
  cam:{y:-192},TILE:32,SKY_ROWS:4,smokeFluidDomainWorldH:960,smokeFluidMarginWorldY:160,
  player:{x:0,y:0,thrusting:false},PLAYER_W:22,PLAYER_H:25,bathMode:false,
  rainWeather(){},sfxPlay(){}
});
vm.runInContext([
  'var seed=831; Math.random=function(){ seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296; };',
  source('154-wind'),source('156-particle-weather'),source('159-snow-air'),
  declaration('190-smoke-webgl','smokeFluidApplyWind'),
  declaration('155-weather','weatherPrecipType'),
  declaration('081-creek','p3Front')
].join('\n'),world);

world.initSurfaceWind();
for(const mode of ['snow','rain','squall','storm']){
  world.p3Front(mode);
  assert.equal(world.weatherPrecipType(), mode==='rain'||mode==='storm'?'rain':'snow');
}
for(const dir of [-1,1]){
  world.p4CallWind(dir);
  // A late modal close may precede the timestamp of a queued frame.
  for(const dt of [-.001,0,...Array(220).fill(1/120)])world.updateSurfaceWind(dt);
  world.updateSnowAir(1/120);
  const wind=world.snowAir.wind;
  assert.ok(wind*dir>95);
  for(const width of [672,1344,2560]){
    world.smokeFluidDomainWorldW=width;
    for(const clock of [.22,.6,1]){
      const driver={config:{}};
      world.smokeFluidApplyWind(driver,clock);
      const drift=driver.config.wind_x * width * clock;
      assert.ok(Math.abs(drift-wind)<1e-8,'the plume and the powder must share one gust');
      assert.equal(driver.config.wind_above_y,.5);
    }
  }
  world.p4AirAt(128,190);
  assert.equal(world.p4AirX,0);
  assert.equal(world.p4AirY,0);
  const before=JSON.stringify(world.p4WindSave());
  world.initSurfaceWind();
  world.p4WindRestore(JSON.parse(before));
  assert.equal(JSON.stringify(world.p4WindSave()),before);
  for(let frame=0;frame<1500;frame++)world.updateSurfaceWind(1/60);
  assert.equal(world.surfaceWind.pulse,0);
  assert.ok(Object.values(world.surfaceWind).every(Number.isFinite));
  assert.ok(world.p4SnowCover()<=1);
}
console.log('Weather OK: rain, snow, gusts, smoke clocks, zoom, underground shelter and persistence.');
