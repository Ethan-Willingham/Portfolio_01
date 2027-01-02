// SOURCE=1 node tools/sluice-deck-smoke.cjs checks live fragments without a build.
// All fixtures run inside an isolated page with saving turned off.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');
const root = path.resolve(__dirname, '..');
const dir = path.join(root, 'js/sluice');
const game = process.env.SOURCE === '1'
  ? fs.readdirSync(dir).filter(file => /^\d{3}-.*\.js$/.test(file)).sort()
      .map(file => fs.readFileSync(path.join(dir,file), 'utf8')).join('')
  : fs.readFileSync(path.join(root,'js/sluice.js'), 'utf8');
const end = game.lastIndexOf('})();');
assert(end > 0);
const probe = `
window.__deckChecks = function() {
  if(gameRafId) cancelAnimationFrame(gameRafId);
  gameRafId=0; gamePaused=false; introPhase='done';
  var notices=[], result=[], original=showMsg;
  showMsg=function(text){notices.push(text);};
  function check(name, ok) {
    result.push({name:name,ok:!!ok,x:player.x+PLAYER_W/2-sluiceAnchorX(),
      gap:sluiceTop()-player.y-PLAYER_H,vx:player.vx,onDeck:playerOnSluicePlatform()});
  }
  function approach(o) {
    keys={}; dpad.down=dpad.up=dpad.left=dpad.right=false;
    gameOver=gameWon=false; hitPauseT=chimneyCapDropT=0; drilling=null;
    p3.oldTown=false; p3.oreSales=o.closed ? 0 : MILL_TRADE;
    paydirt.trays=o.trays || 3; upgrades.diveLevel=o.dive ? 1 : 0;
    player.x=player.renderX=sluiceAnchorX()+(o.x || 104)-PLAYER_W/2;
    player.y=player.renderY=sluiceTop()-PLAYER_H-(o.gap || 2);
    player.vx=o.vx || 0; player.vy=o.vy || 350;
    player.onGround=player.onCeiling=player.onJello=player.thrusting=false;
    player.drillGlideT=player.drillCooldownT=player.divePower=player.thrustSpool=0;
    player.lastMoveU=player.lastMoveD=player.lastMoveL=player.lastMoveR=false;
    player.fuel=getMaxFuel(); player.hull=getMaxHull();
    notices.length=0;
  }
  function ticks(frames,dt) { for(var i=0;i<frames;i++)update(dt || 1/60); }
  function checkView(name,mode) {
    // Sample the follow target without the camera's normal movement lag.
    cam.snap=true; updateCamera();
    check(name,zoomMode===mode && targetWorldScale===computeTargetWorldScale(mode) &&
      worldScale===targetWorldScale &&
      Math.abs(player.x+PLAYER_W/2-cam.x-screenW/2)<.01 &&
      Math.abs(player.y+PLAYER_H/2-cam.y-screenH*CAMERA_SURFACE_FRAC)<.01);
  }
  var on=playerOnSluicePlatform;
  approach({closed:true}); ticks(30);
  check('closed deck supports the rig and keeps operations locked',on()&&!sluiceStationCanOpen());
  check('one unlock hint per landing',notices.filter(function(t){return t===millClosedHint();}).length===1);
  [3,4,5].forEach(function(n) {
    approach({trays:n,gap:54,dive:true});
    checkView('normal view approaching '+n+' trays','out');
    keys.ArrowDown=true; ticks(60);
    check('held dive lands on '+n+' trays',on() && sluiceStationCanOpen() && !player.divePower);
    checkView('landing keeps wide view on '+n+' trays','out');
    toggleZoom(); updateZoomLerp(zoomDuration);
    checkView('manual close view on '+n+' trays','in');
    toggleZoom(); updateZoomLerp(zoomDuration);
    checkView('manual wide view on '+n+' trays','out');
    keys.ArrowDown=false; ticks(2); keys.ArrowDown=true; ticks(6);
    check('a new press drops through '+n+' trays',!on() && player.y+PLAYER_H>sluiceTop()+2);
    checkView('normal view leaving '+n+' trays','out');
  });
  approach({x:123}); dpad.down=true; ticks(15);
  check('touchdown on a held D-pad is stable',on() && Math.abs(player.x+PLAYER_W/2-sluiceAnchorX()-123)<.01);
  dpad.down=false; ticks(1); dpad.down=true; ticks(6);
  check('a second D-pad press drops through',!on() && player.y+PLAYER_H>sluiceTop()+2);
  [-1,1].forEach(function(dir) {
    approach({vx:410*dir}); ticks(40);
    check('coasting stops on contact '+dir,on()&&player.vx===0);
    approach({x:dir<0?45:163,vx:350*dir,vy:480});
    ticks(1,1/24); ticks(20);
    check('swept corner landing '+dir,on()&&player.vx===0);
    approach({x:dir<0?39:169}); ticks(10);
    check('the tread catches a narrow overlap '+dir,on());
    approach({x:dir<0?25:183}); ticks(10);
    check('clear of the deck stays in free fall '+dir,!on()&&player.y+PLAYER_H>sluiceTop());
    approach({vx:285*dir});
    var key=dir<0?'ArrowLeft':'ArrowRight';
    keys[key]=true; ticks(10); keys[key]=false; ticks(10);
    check('landing while steering leaves time to release '+dir,on()&&player.vx===0);
    keys[key]=true; ticks(5); var x=player.x;
    keys[key]=false; ticks(5);
    check('precise tread motion and no idle slide '+dir,on()&&player.vx===0&&Math.abs(player.x-x)<.01);
    keys[key]=true; ticks(90);
    check('intentional walk off the edge '+dir,!on()&&player.y+PLAYER_H>sluiceTop());
  });
  approach({gap:-12,vy:-180}); keys.ArrowUp=true; ticks(14);
  check('upward flight passes through the deck',!on()&&player.y+PLAYER_H<sluiceTop()-2);
  approach({}); ticks(4); keys.ArrowUp=keys.ArrowRight=true; ticks(3);
  check('takeoff has immediate steering and lift',!on()&&player.vy<0&&player.vx>0);
  checkView('takeoff keeps the rig in normal view','out');
  approach({gap:54});
  p3.hints=true; money=0;
  paydirt.pending={status:'ready'};
  check('a finished pan adds no landing reminder',p3Town() && !p3Cue());
  paydirt.held.topsoil=1;
  check('a partial pan adds no landing reminder',!p3Cue());

  // Touch down on real tiles. A landing can stop just above the floor,
  // or with only the outer edge of a tread on the lip of a shaft.
  var shaft=DECK_CENTER_COL-6, lip=shaft*TILE, floor=SKY_ROWS*TILE-PLAYER_H;
  world[SKY_ROWS][shaft]=null;
  function land(x,hz) {
    approach({});
    player.x=player.renderX=x;
    player.y=player.renderY=floor-TILE;
    player.vy=0;
    ticks(hz,1/hz);
    check('land on rock before launch at '+hz+' Hz',player.onGround && Math.abs(player.y-floor)<3);
  }
  land(lip+TILE+5,30);
  keys.ArrowUp=true; ticks(15,1/30);
  check('lift off flat ground after a low frame rate landing',!player.onGround && player.y<floor-TILE);
  [20,60,120].forEach(function(hz) {
    land(lip-2,hz);
    dpad.up=true; ticks(hz/2,1/hz);
    check('lift from a two pixel overlap at '+hz+' Hz',!player.onGround && player.y<floor-TILE);
  });
  approach({vy:350});
  player.x=player.renderX=lip-2;
  player.y=player.renderY=floor-1;
  keys.w=true; ticks(1);
  check('a late burn still touches down',player.onGround && player.thrusting);
  ticks(30);
  check('held thrust lifts again without another tap',!player.onGround && player.y<floor-TILE);
  land(lip-4.5,60);
  keys[' ']=keys.ArrowRight=true; ticks(1);
  check('lift while steering off the lip',player.x>lip-4 && !player.onGround && player.vy<0);
  land(lip-4.5,60);
  keys.ArrowRight=true; ticks(5);
  check('driving off the lip still drops the rig',!player.onGround && player.vy>0 && player.y>floor);
  showMsg=original;
  return result;
};
`;
(async()=>{
  const executablePath=process.platform==='darwin'
    ? path.join(require('node:os').homedir(),'.local/bin/agent-chrome-for-testing')
    : process.env.CHROME || chromium.executablePath();
  const browser=await chromium.launch({headless:true,executablePath,args:['--enable-unsafe-webgpu','--mute-audio']});
  try {
    const page=await browser.newPage({serviceWorkers:'block'});
    const errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    const origin='http://127.0.0.1:8894';
    await page.route('**/*',async route=>{
      const url=new URL(route.request().url());
      if(url.origin!==origin || url.pathname.startsWith('/assets/music/'))return route.fulfill({status:204});
      if(url.pathname==='/js/sluice.js')return route.fulfill({contentType:'application/javascript',body:game.slice(0,end)+probe+game.slice(end)});
      const file=path.resolve(root,'.'+decodeURIComponent(url.pathname));
      if(!file.startsWith(root+path.sep)||!fs.existsSync(file)||!fs.statSync(file).isFile())return route.fulfill({status:404});
      return route.fulfill({path:file});
    });
    await page.goto(origin+'/grand-motherload.html?nosave=1',{waitUntil:'domcontentloaded'});
    await page.waitForFunction(()=>window.__deckChecks&&window.SluiceLoading&&!window.SluiceLoading.active(),null,{timeout:90000});
    const results=await page.evaluate(()=>window.__deckChecks());
    const failed=results.filter(r=>!r.ok);
    console.log(results.length-failed.length+'/'+results.length+' sluice landing checks passed.');
    assert.deepEqual(errors,[]);
    assert.deepEqual(failed,[]);
  } finally { await browser.close(); }
})().catch(e=>{console.error(e);process.exitCode=1;});
