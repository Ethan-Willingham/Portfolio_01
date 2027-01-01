  // The far side of the moon. Only an intentional climb enters this scene.
  // The valley stays resident. Both scenes use the same fuel tank, but
  // samples stay separate. Finished cuts use one bit each. Only unfinished
  // cuts need their individual tool marks, keyed by the wrapped cell index.
  var LUNAR_START = 48, LUNAR_CROSSING = 128;
  var LUNAR_COLS = 192, LUNAR_FLOOR = 64, LUNAR_PAD = 96, LUNAR_SURFACE = 10;
  var LUNAR_COLORS = ['', '#d4d7e4', '#959bb6', '#7ee7ff', '#ffd377', '#cc9cff'];
  var LUNAR_ORES = ['', 'Moon dust', 'Basalt', 'Blue ice', 'Sunstone', 'Star glass'];
  var LUNAR_SFX = ['', 'dirt', 'basalt', 'ice', 'gold', 'crystal'];
  var LUNAR_PODS = [
    { c:96, r:18, name:'Mica', kind:3 },
    { c:55, r:36, name:'Flint', kind:4 },
    { c:161, r:52, name:'Opal', kind:5 }
  ];
  var lunar = null, lunarActive = false;
  var lunarCourse=0, lunarBank=0;
  function lunarLaunchReady() { return upgrades.boosterLevel===shop.booster.length; }
  // The ceiling is the last metre of powered climb. Above it the rig
  // keeps its launch velocity and falls back along a low-gravity arc.
  var LUNAR_COAST_GRAVITY=.45;
  var LUNAR_RELIGHT=.75, LUNAR_REBOUND_RANGE=3;
  function lunarCeiling() {
    return LUNAR_START+(LUNAR_CROSSING-LUNAR_START)*(upgrades.boosterLevel||1)/shop.booster.length;
  }
  function lunarThinAir() {
    var altitude=lunarAltitude();
    if (altitude<=LUNAR_START || lunarLaunchReady()) return 0;
    return lunarEase(1+(altitude-lunarCeiling())/5);
  }
  function lunarLiftAllowed(held) {
    var alt=lunarAltitude();
    if (alt<=LUNAR_START || lunarLaunchReady()) {
      player.liftCutoff=false;
      player.coastPeak=0;
      return held;
    }
    // The engine breathes again a little below the cutoff. Keeping the
    // two crossings separate prevents chatter even if Up stays held.
    var depth=lunarCeiling()-alt;
    if (depth<=0) {
      if (!player.coastPeak && p3Watch) showMsg('Tier '+shop.booster.length+' lift engines required to escape the atmosphere.',true);
      player.liftCutoff=true;
      player.coastPeak=Math.max(player.coastPeak||0,alt);
    } else if (depth>=LUNAR_RELIGHT) {
      player.liftCutoff=false;
      if (depth>18) player.coastPeak=0;
    }
    return held && !player.liftCutoff;
  }
  function lunarReboundThrust(firing) {
    // Recover a fraction of the braking energy on this burn only.
    // Work per unit mass is acceleration times distance. Spread it over
    // the last few metres of climb instead of reversing velocity on tap.
    if (!firing || !player.coastPeak) {
      player.reboundThrust=0;
      return 0;
    }
    if (!player._thrustWas) {
      var speed=Math.max(0,Math.min(500,player.vy));
      player.reboundThrust=.22*speed*speed/(2*LUNAR_REBOUND_RANGE*TILE);
    }
    return player.vy<=0 && lunarAltitude()>=lunarCeiling()-LUNAR_REBOUND_RANGE ?
      player.reboundThrust||0 : 0;
  }
  function lunarLimitClimb(dt) {
    var alt=lunarAltitude();
    if (alt<=LUNAR_START || lunarLaunchReady() || player.vy>=0 || dt<=0) return;
    // Leave normal arcs alone. Only an exceptional impulse (e.g. a tank
    // dump) needs a braking distance to keep it this side of orbit.
    var room=Math.max(0,(LUNAR_CROSSING-1-alt)*TILE);
    player.vy=Math.max(player.vy,-Math.min(room/dt,Math.sqrt(2*flyTune.gravity*LUNAR_COAST_GRAVITY*room)));
  }
  function lunarSteer(axis,dt) {
    // Releasing the stick levels the cab without losing the selected course.
    lunarCourse=Math.max(-1,Math.min(1,lunarCourse+axis*dt*1.42));
    lunarBank+=(axis-lunarBank)*(1-Math.exp(-dt*12));
  }
  function lunarRightLimit(w,scale) {
    // Keep the entire cab left of the touch wheel, including the drill.
    return isMobile?Math.max(.5,(DPAD_CX-DPAD_SIZE*.93-22*scale)/w):1;
  }
  function lunarDestination() {
    return LUNAR_PODS[lunarCourse<-.42?1:lunarCourse>.42?2:0].c;
  }
  function lunarRegion(c) {
    return c<20||c>=178?'The far rim':c<75?'Cinder Sea':c<108?'Tranquility Base':c<143?'Long Shadow':'Glass Basin';
  }
  function lunarLandingColumn(c) {
    // Aim at the transmitter. If a previous visit left a shaft, take
    // the nearest intact lip, even after the whole crater has been dug.
    for (var i=0;i<=LUNAR_COLS/2;i++) {
      var left=lunarCol(c-i),right=lunarCol(c+i);
      var a=lunarAt(left,lunar.top[left]),b=lunarAt(right,lunar.top[right]);
      if (a && a!==6) return left;
      if (b && b!==6) return right;
    }
    return 93; // Permanent lander foot.
  }
  function lunarReset() {
    lunarCourse=lunarBank=0;
    lunar = null;
    lunarActive = false;
  }
  function lunarCol(c) { return (c % LUNAR_COLS + LUNAR_COLS) % LUNAR_COLS; }
  function lunarDelta(a,b) { return lunarCol(a-b+LUNAR_COLS/2)-LUNAR_COLS/2; }
  function lunarAt(c,r) {
    return r < 0 ? 0 : r >= LUNAR_FLOOR ? 6 : lunar.rock[r*LUNAR_COLS+lunarCol(c)];
  }
  function lunarPodAt(c,r) {
    for (var i=0;i<LUNAR_PODS.length;i++) {
      var p=LUNAR_PODS[i];
      if (p.c===lunarCol(c) && p.r===r) return p;
    }
    return null;
  }
  function lunarMake() {
    var size=LUNAR_COLS*LUNAR_FLOOR;
    var m={rock:new Uint8Array(size), cuts:new Uint8Array(size/8), bores:Object.create(null), top:[],
      samples:[0,0,0,0,0,0], crew:[], t:0, dust:[], pickup:null, trips:0, total:0};
    // A round trip crosses the same meridian. Cuts on either side connect.
    var craters=[[0,16,6],[26,8,3],[55,17,6],[78,6,2],[115,9,5],[138,8,3],[161,14,5]];
    var c,r,i,d,k;
    for (c=0;c<LUNAR_COLS;c++) {
      var a=c*2*Math.PI/LUNAR_COLS;
      var h=LUNAR_SURFACE+Math.sin(7*a)*1.1+Math.sin(18*a)*.55;
      for (i=0;i<craters.length;i++) {
        var bowl=craters[i];
        var u=Math.abs(lunarDelta(c,bowl[0]))/bowl[1];
        h+=bowl[2]*Math.max(0,1-u*u)-2.3*Math.max(0,1-Math.abs(u-1)*4);
      }
      var top=m.top[c]=Math.abs(c-LUNAR_PAD)<=6 ? LUNAR_SURFACE : Math.round(h);
      for (r=top;r<LUNAR_FLOOR;r++) {
        d=r-top;
        k=d<5.8+1.4*Math.sin(c*.25)+tileHash01(r,c,228) ? 1 : 2;
        // Broken shelves and winding lava tubes, preserved between visits.
        if (d>8 && r<61 && (Math.abs(r-29-3*Math.sin(5*a)-1.2*Math.sin(11*a))<1.7+1.4*Math.cos(7*a) ||
            Math.abs(r-46-4*Math.sin(4*a)-1.7*Math.cos(9*a))<1.9+1.6*Math.cos(12*a))) k=0;
        m.rock[r*LUNAR_COLS+c]=k;
      }
    }
    // Mineral veins, weighted by depth. Leave air alone and break up runs.
    for (i=0;i<240;i++) {
      c=Math.floor(tileHash01(i,14,5)*LUNAR_COLS);
      r=m.top[c]+1+Math.floor(tileHash01(i,5,15)*(LUNAR_FLOOR-m.top[c]-1));
      k=r<25 ? 3 : r<44 ? 4 : 5;
      var len=2+Math.floor(5*tileHash01(i,7,4));
      for (var j=0;j<len && r<LUNAR_FLOOR;j++) {
        var idx=r*LUNAR_COLS+c;
        if (m.rock[idx] && r>m.top[c]) m.rock[idx]=k;
        if (tileHash01(i,j,88)>.5) r++;
        else c=lunarCol(c+1);
      }
    }
    // Each emergency capsule is sealed into the floor of its own geode.
    // A drill straight down from its aerial always reaches it.
    for (i=0;i<LUNAR_PODS.length;i++) {
      var pod=LUNAR_PODS[i];
      for (var dx=-5;dx<=5;dx++) for (var dy=-4;dy<=4;dy++) {
        var dist=dx*dx/20+(dy+1)*(dy+1)/8;
        if (dist<1.48) m.rock[(pod.r+dy)*LUNAR_COLS+pod.c+dx]=
          dist<.92 ? 0 : tileHash01(dx,dy,i)>.44 ? pod.kind : 2;
      }
      m.rock[pod.r*LUNAR_COLS+pod.c]=pod.kind;
    }
    // Protect just the landing craft's feet, never the player's first cut.
    for (c=91;c<=93;c++) m.rock[LUNAR_SURFACE*LUNAR_COLS+c]=6;
    m.rock[(LUNAR_SURFACE+2)*LUNAR_COLS+LUNAR_PAD]=3;
    return m;
  }
  function lunarRemove(m,idx) {
    var k=m.rock[idx];
    if (!k || k===6) return;
    m.cuts[idx>>3]|=1<<(idx&7);
    m.rock[idx]=0;
    delete m.bores[idx];
    // Restored cuts replay before landing. Rebuild that map once, settled.
    if (m.light) lightingOnClear(Math.floor(idx/LUNAR_COLS),idx%LUNAR_COLS,m);
    m.samples[k]++;
    m.total++;
    var pod=lunarPodAt(idx%LUNAR_COLS,Math.floor(idx/LUNAR_COLS));
    if (pod) m.crew.push(pod);
    return pod;
  }
  function lunarSave() {
    if (!lunar) return undefined;
    var s='',m=lunar;
    for (var i=0;i<m.cuts.length;i++) s+=String.fromCharCode(m.cuts[i]);
    // During the approach the rig is on a scripted flight path. A reload
    // should resume on the intact pad, never mid-burn over the edge of a pit.
    var pos=lunarActive && !m.depart ? (m.intro>0 ? [m.entry.pad,m.entry.floor,m.rig.dir] :
      [m.rig.x,m.rig.y,m.rig.dir]) : null;
    var data={v:1,cuts:btoa(s),trips:m.trips,pos:pos};
    if (Object.keys(m.bores).length) data.bores=m.bores;
    return data;
  }
  function lunarRestore(data) {
    lunarReset();
    if (!data || data.v!==1 || typeof data.cuts!=='string' ||
        data.cuts.length!==LUNAR_COLS*LUNAR_FLOOR/6) return;
    // A damaged optional record must never invalidate the player's mine.
    var s;
    try { s=atob(data.cuts); } catch (e) { return; }
    if (s.length!==LUNAR_COLS*LUNAR_FLOOR/8) return;
    var m=lunar=lunarMake();
    for (var i=0;i<s.length;i++) {
      var bits=s.charCodeAt(i);
      for (var j=0;bits;bits>>=1,j++) if (bits&1) lunarRemove(m,i*8+j);
    }
    // Cleared cells and the lander's iron feet can never have a live bore.
    if (data.bores && typeof data.bores==='object' && !Array.isArray(data.bores)) {
      for (var key in data.bores) {
        var idx=+key, k=m.rock[idx];
        if (String(idx)===key && k && k!==6 && validDrillBore(data.bores[key]))
          m.bores[idx]=data.bores[key];
      }
    }
    m.trips=Number.isSafeInteger(data.trips) && data.trips>0 ? data.trips : 1;
    if (Array.isArray(data.pos)) lunarBegin(data.pos);
  }
  function lunarPrism() {
    return lunar.samples[3]>=5 && lunar.samples[4]>=5 && lunar.samples[5]>=5;
  }
  function lunarLog() {
    if (!lunar) return '';
    var m=lunar;
    var names=m.crew.map(function (p) { return p.name; });
    return '<h4>Moon  /  '+m.trips+(m.trips===1?' landing':' landings')+'</h4>'+
      '<p>'+m.total+' cuts. Blue ice '+m.samples[3]+'   ·   Sunstone '+m.samples[4]+
      '   ·   Star glass '+m.samples[5]+'.</p><p>'+
      (names.length?'Home from the Moon   ·   '+names.join('   ·   ')+'. ':'')+
      (names.length<3?(lunarLaunchReady()?'Climb to '+LUNAR_CROSSING+' m. ':'Fit Tier '+shop.booster.length+' lift engines in the Workshop to fly back. ')+
        'Steer left for Cinder Sea, right for Glass Basin or fly straight to the base. Follow the pulses underground.':
       'All three pilots made it back. Look for them outside the red shop.')+'</p>'+
      '<p>Choose Go home at any depth to reach the pumps on Earth. If the tank runs dry, the rig flies home on its own.</p>'+
      (lunarPrism()?'<p>The lander is casting ribbons of light over the Moon.</p>':
        names.length<3?'<p>A note on the lander reads “Five of each to light the sky.”</p>':
        '<p>Five of each mineral will light the lunar sky. The crew tuned your receiver to the missing samples.</p>');
  }

  function lunarLift() {
    return keys.ArrowUp || keys.w || keys.W || keys[' '] || keys.Space || keys.Spacebar || dpad.up;
  }
  function lunarAltitude() { return (SKY_ROWS*TILE-player.y-PLAYER_H)/TILE; }
  function lunarLowFuel() { return player.fuel<=maxFuel*.15; }
  function lunarBegin(pos) {
    // A saved landing belongs to the pilot even if it predates the upgrade.
    if (!pos && !lunarLaunchReady()) return;
    if (!lunar) lunar=lunarMake();
    var m=lunar;
    // Carry the exact screen position, zoom and bank across the scene boundary.
    // This is sampled before the valley rig parks or any inputs get released.
    var entry=pos?null:{
      x:(player.renderX+PLAYER_W/2-cam.x)*worldScale/viewW,
      y:(player.renderY+PLAYER_H/2-cam.y)*worldScale/viewH,
      dir:player.dir||1, tilt:player.bodyTiltRender||0, vy:player.vy||0,
      zoom:worldScale, skyTime:performance.now()/1000, spool:player.thrustSpool||0,
      quiet:combatReduceMotion, elapsed:0, startCourse:lunarCourse
    };
    lightingInit(m);
    cargoManifestClearInput(!pos);
    surfaceSlimeGrabEnd(undefined,true);
    siphon.equipped=false; siphonStop(); p3Jet.pointer=null; p3Jet.armed=false;
    devWaterStop(); p4Fan.power=0;
    // Park on the intact foundation, clear of the pump's auto-sell strip.
    // Even a build without Moon support can load the valley here safely.
    player.x=player.renderX=(DECK_CENTER_COL+3.5)*TILE-PLAYER_W/2;
    player.y=player.renderY=DECK_ROW*TILE-PLAYER_H;
    player.vx=player.vy=player.jetForce=player.thrustSpool=player.divePower=0;
    player.drillGlideT=player.drillCooldownT=0;
    player.drillGlideDir=player.drillGlideLockX=player.drillGlideLockY=null;
    player.onGround=true; player._thrustWas=false;
    resetFlightBank(); resetLandingFeedback(); drilling=null; cam.snap=true;
    var pad=lunarLandingColumn(pos?LUNAR_PAD:lunarDestination());
    var x=(pad+.5)*TILE-PLAYER_W/2, y=m.top[pad]*TILE-PLAYER_H-96;
    if (pos && Number.isFinite(pos[0]) && Number.isFinite(pos[1]) &&
        Math.abs(pos[0])<1e8 && pos[1]>-1200 && pos[1]<=LUNAR_FLOOR*TILE-PLAYER_H &&
        !lunarSolid(pos[0],pos[1])) { x=pos[0]; y=pos[1]; }
    m.entry=entry; m.skyTime=entry?entry.skyTime:0;
    if (entry) {
      entry.pad=entry.pathX=entry.firstPad=x;
      entry.floor=entry.pathFloor=m.top[pad]*TILE-PLAYER_H;
      entry.site=lunarDestination();
      entry.bearing=lunarCourse;
    }
    m.rig={x:x,y:y,renderX:x,renderY:y,waterFrac:0,dir:entry?entry.dir:pos[2]===-1?-1:1,
      vx:0,vy:0,thrustSpool:0,divePower:0,bodyTiltRender:0,onGround:false,fx:{landN:0}};
    m.camX=x+PLAYER_W/2; m.camY=y+PLAYER_H; m.dig=null;
    m.intro=pos?0:LUNAR_LAND_TIME; m.depart=0; m.t=0; m.sinceSave=0; m.dirty=false;
    m.dust=[]; m.pickup=null; m.hidden=false; m.thrustLock=!pos; m.emptyTime=0;
    m.friends=[]; m.cheer=0; m.sounding=false; m.notice=''; m.noticeTime=0;
    if (!pos) m.trips++;
    lunarActive=true;
    if (p3UI) p3UI.hidden=true;
    if (!pos) { lunarSetApproach(m,0); saveNow('moon landing'); }
  }
  function lunarRequestReturn() {
    if (!lunarActive || lunar.depart || gamePaused || mobileLandscapeBlocked) return;
    if (lunar.intro>0) lunarSetApproach(lunar,LUNAR_LAND_TIME);
    cargoManifestClearInput();
    lunar.flight=lunarPlanReturn(lunar);
    lunar.depart=.001; lunar.dig=null; lunar.entry=null;
    lunar.rig.divePower=0;
    lunar.rig.wash=null;
    sfxPlay('ui-confirm');
  }
  function lunarHome() {
    player.bodyTiltRender=0;
    player.dir=lunar.rig.dir;
    player.onGround=true;
    canvas.style.cursor='';
    cargoManifestClearInput();
    cam.snap=true; p3LastHud=0;
    player.lastMoveU=player.lastMoveD=player.lastMoveR=player.lastMoveL=false;
    // With departure still set, lunarSave records a town spawn. Release
    // the serialized valley before the first live simulation step.
    saveNow('back from the moon');
    lunar.parkedGrid=null;
    lunarCourse=lunarBank=0;
    lunar.flight=null; lunar.depart=0;
    lunarActive=false;
    showMsg(lunarLowFuel() && player.fuel>0 ? 'Roll right to the striped pumps for free fuel.' :
      lunar.crew.length ? 'Back in town. Check your journal for the lunar crew.' :
      'Back in town. Your lunar samples are in the journal.');
  }
