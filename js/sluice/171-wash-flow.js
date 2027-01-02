  // A second native liquid world, in the same game clock as the valley.
  // The small tank is a ledger. Only the screen at the bottom returns water.
  // We subdivide each of the rig's 3,000 volume units into six native parcels.
  var WASH_SPEED=1.55, WASH_CAPACITY=3000, WASH_RESERVE=18000, WASH_PITCH=68, WASH_SLOPE=.128;
  var WASH_UNIT=WASH_RESERVE/WASH_CAPACITY, WASH_LOW=1000;
  var WASH_LEFT=53, WASH_RIGHT=381, WASH_RUN=288, WASH_TOP=60;
  var WASH_RIFFLE_START=77, WASH_RIFFLE_STEP=82, WASH_RIFFLE_WIDTH=6, WASH_RIFFLE_HEIGHT=6;
  var WASH_W=400, WASH_H=416, WASH_MAX=WASH_RESERVE+4096;
  var washBed=null, washRushing=false;

  // Mix the racket of the riffles and the adjacent spillway once. A
  // collected pan can feed the shaft with the wash stopped or unloaded.
  // Only actual transfers count, so an open but blocked gate stays quiet.
  function washAudioTick() {
    var b=washBed, ready=b&&b.ready, spill=0, wash=0, flow=0;
    var near=ready&&sluiceAudible() ? Math.max(0,1-Math.hypot(
      player.x+PLAYER_W/2-sluiceAnchorX()-138, player.y+PLAYER_H-sluiceTop())/420) : 0;
    var wet=ready ? Math.min(1,(b.count-b.grains)/5500) : 0;
    if (near && wet>0 && b.drainTail>0) {
      var measured=b.litresPerSec || (b.meterTime>.04 ? b.meterWater*30/WASH_RESERVE/b.meterTime : 0);
      flow=Math.min(1,measured/7);
      wash=near*(.09*b.drainTail*Math.sqrt(wet)+.28*Math.sqrt(flow));
    }
    if (p3Gate && p3GateFlow>0) {
      var d=Math.hypot(player.x+PLAYER_W/2-sluiceOutletX(),player.y+PLAYER_H-SKY_ROWS*TILE+46);
      spill=.44*Math.sqrt(p3GateFlow)*Math.max(0,1-d/490);
    }
    if (wash+spill>.003) {
      var share=spill/(wash+spill);
      var pan=wash ? sfxPanAt(sluiceAnchorX()+138)*(1-share) : 0;
      if (spill) pan+=sfxPanAt(sluiceOutletX())*share;
      sfxLoop('water-sluice',{gain:Math.hypot(wash,spill),pan:pan,
        pitch:(.79+.13*wet+.18*flow)*(1-share)+.88*share,
        filter:(1430+1880*flow+620*wet)*(1-share)+3350*share,ramp:.18});
      washRushing=true;
    } else if (washRushing) {
      sfxStopLoop('water-sluice',180);
      washRushing=false;
    }
    if (near && b.gritTail>0) {
      sfxLoop('sluice-grit',{gain:near*(.21+.26*b.hatch),pitch:b.gravel ? .89 : 1.08,
        pan:sfxPanAt(sluiceAnchorX()+b.inlet),filter:(b.gravel?2900:1800)+950*b.hatch,ramp:.075});
      b.rattling=true;
    } else if (b && b.rattling) {
      sfxStopLoop('sluice-grit',95);
      b.rattling=false;
    }
  }

  // The screen and its six-unit plenum clear the *next* bed, even
  // with water in flight when the owner installs a new tier below.
  function washScreenY(count) { return WASH_TOP+count*WASH_PITCH-12; }
  function washGeometry(i) {
    return {x:i%2 ? WASH_RIGHT : WASH_LEFT, dir:i%2 ? -1 : 1, y:WASH_TOP+i*WASH_PITCH};
  }
  function washCreate() {
    var b={head:paydirt.water*WASH_UNIT,returned:0,count:0,grains:0,seq:0,ops:[],slots:[],a:{},
      air:new Float32Array(10),spillTime:0,airUntil:0,spray:0,spilled:0,packet:new Uint32Array(WASH_UNIT),
      hits:[],caught:[],trays:[],queue:[],feedList:[],fed:0,feed:0,done:0,seed:paydirt.seed,
      litresPerSec:0,meterTime:0,meterWater:0,gritTail:0,drainTail:0,
      hatch:0,feeding:null,fines:0,portion:0,released:0,
      spout:{x:WASH_LEFT+15,y:16},inlet:90,ready:false,starting:false,lifting:false,rinse:0,clean:null,pan:null,
      retired:false,error:null,clock:0,readGen:0,gpu:null,model:null};
    for (var i=0;i<paydirt.trays;i++) {
      b.trays.push(washGeometry(i)); b.hits.push(0); b.caught.push(0);
    }
    b.sump=washScreenY(b.trays.length);
    return b;
  }
  function washRetire(b) {
    b.retired=true;
    if (b.ready && b.gpu) b.gpu.dispose();
    b.ready=false;
  }
  function washFault(b,error) {
    if (b.retired || b.error) return;
    b.error=error.message || String(error);
    console.warn('Sluice water unavailable',b.error);
    b.ready=false;b.feeding=null;b.hatch=0;
    if (b.gpu) b.gpu.dispose();
  }
  async function washBoot(b) {
    b.starting=true;
    try {
      if (!window.LiquidWGPU || !navigator.gpu || !window.LiquidMaterialSlipWGPU ||
          !window.WSSWaterFeed || !window.WSSSluiceTransfer || !window.WSSMachines)
        throw Error('The sluice needs WebGPU and the water demo modules.');
      var a=b.a;
      ['type','origin','sleeping','frozen'].forEach(function(k){a[k]=new Uint8Array(WASH_MAX);});
      ['x','y','vx','vy','g00','g01','g10','g11','density','aeration'].forEach(function(k){
        a[k]=new Float32Array(WASH_MAX);
      });
      a.restFrames=new Uint16Array(WASH_MAX);
      b.fields=Object.values(a);
      var view=b.view={camX:0,camY:0,worldScale:1,dpr:2,canvasW:WASH_W*2,canvasH:WASH_H*2,
        viewW:WASH_W,viewH:WASH_H,regionMinX:-16,regionMinY:-64,regionMaxX:WASH_W+16,regionMaxY:WASH_H+16};
      var gpu=b.gpu=window.LiquidWGPU.createLocal({
        mainCanvas:null,hudInset:0,dropletStretch:0,surfaceGapBridge:0,surfaceFromPositions:true,
        particleRegularization:true,frameSteps:12,materialSlipFactory:window.LiquidMaterialSlipWGPU.create,
        liquid:{maxParticles:WASH_MAX,arrays:a,world:{COLS:WASH_W/8,TILE:8,TOTAL_ROWS:WASH_H/8},
          getCount:function(){return b.count;},getMutationSeq:function(){return b.seq;},
          peekOps:function(){return b.ops;},takeOps:function(){return b.ops;},
          getView:function(){return view;},
          fillTerrainSolid:function(x,y,w,h,out){
            for (var i=0;i<h;i++) for (var j=0;j<w;j++)
              out[i*w+j]=+(x+j<0 || x+j>=WASH_W/8 || y+i<0 || y+i>=WASH_H/8);
          },
          getGameState:function(){return {player:null,rocket:{active:false},explosions:[],guests:null};}
        }
      });
      await gpu.readyPromise;
      if (b.retired) {gpu.dispose();return;}
      if (!gpu.simActive || !gpu.renderActive) throw Error('WebGPU liquid initialization failed.');
      gpu.toyNativeDomain={minX:0,minY:0,maxX:WASH_W,maxY:WASH_H};
      // Share the demo's fluid controls, inlet, mineral masses, drag and
      // grain contacts. Only the tray solids differ from Gold Sluice Box.
      window.WSSWaterFeed.applyWaterFeel(gpu,.42,0);
      gpu.setSimParam('AERATION_COEFF',5);
      gpu.setSimParam('GRAVITY',250);
      gpu.setSimParam('TIMESCALE',WASH_SPEED);
      gpu.setSimParam('DBG_READBACK_EVERY',2);
      var colors={WATER_R:.13,WATER_G:.34,WATER_B:.52,WATER_FOAM_R:.66,WATER_FOAM_G:.78,
        WATER_FOAM_B:.82,WATER_ALPHA:.86,SURFACE_THRESH:1.8,SURFACE_RSCALE:.9};
      Object.keys(colors).forEach(function(k){gpu.setRenderParam(k,colors[k]);});
      var demo=window.WSSMachines['gold-sluice-box'].make({w:1440,h:584,tile:8},{initialCharge:false});
      b.grainRate=demo.sluice.feedRate;
      gpu.prepareMaterialState({reset:true});
      b.model=await gpu.configureMaterialSlip(Object.assign({},demo.materialSlip,{
        width:WASH_W,height:WASH_H,grainColors:[.83,.69,.47,1,1,.82,.06,1,.16,.18,.2,1],
        cascade:{left:WASH_LEFT,right:WASH_RIGHT,run:WASH_RUN,top:WASH_TOP,pitch:WASH_PITCH,
          slope:WASH_SLOPE,count:b.trays.length,firstRiffle:WASH_RIFFLE_START,
          riffleStep:WASH_RIFFLE_STEP,riffleWidth:WASH_RIFFLE_WIDTH,riffleHeight:WASH_RIFFLE_HEIGHT}
      }));
      if (b.retired) {gpu.dispose();return;}
      b.model.setCascadeCount(b.trays.length);
      b.waterIn=function(type,x,y,vx,vy){washAdd(b,x,y,vx,vy,null,0);};
      b.ready=true;
    } catch(error) {
      if (b.retired && b.gpu) b.gpu.dispose();
      else washFault(b,error);
    }
  }
  function washDrawNative(c,b) {
    if (!b.ready || !b.gpu.uploadedCount) return;
    b.gpu.draw(b.view);
    c.drawImage(b.gpu.renderCanvas,0,0,WASH_W,WASH_H);
  }
  // Use the demo's resident add/swap-remove protocol. Each payable grain
  // keeps its lot in a parallel slot through every move of the dense array.
  function washAdd(b,x,y,vx,vy,grain,origin) {
    var i=b.count++,a=b.a,kind=grain ? 5 : 0;
    a.x[i]=x;a.y[i]=y;a.vx[i]=vx;a.vy[i]=vy;a.type[i]=kind;a.origin[i]=origin;
    a.g00[i]=a.g01[i]=a.g10[i]=a.g11[i]=a.aeration[i]=0;a.density[i]=4;
    a.sleeping[i]=a.frozen[i]=a.restFrames[i]=0;
    b.slots[i]=grain;
    if (grain) b.grains++; else b.head--;
    b.ops.push(1,x,y,vx,vy,kind,origin);b.seq++;
  }
  function washRemove(b,i,spilled) {
    if (b.slots[i]) b.grains--;
    else if (!spilled) {b.head++;b.returned++;}
    var last=--b.count;
    if (last!==i) {
      for (var k=0;k<b.fields.length;k++) b.fields[k][i]=b.fields[k][last];
      b.slots[i]=b.slots[last];
    }
    b.slots.pop();
    b.ops.push(2,i);b.seq++;
  }
  function washRandom(b) {
    b.seed=(Math.imul(b.seed,1664525)+1013904223)>>>0;
    return b.seed/4294967296;
  }
  function washFeed(p,inlet) {
    var b=washBed || (washBed=washCreate());
    b.inlet=washClamp(inlet || 104,65,156);
    b.pan=null;b.fines=0;
    b.queue.length=0; b.fed=b.done=b.feed=b.feedList.length=0;
    b.caught.fill(0);
    b.lots=washLots(p);
    var remaining=0;
    b.lots.forEach(function(lot) {
      remaining+=lot.count-washSum(lot.pan)-(lot.missed ? washSum(lot.missed) : 0);
    });
    // A device can be lost after the final impact but before the mats
    // have folded back. Rebuild that completed quote on a water retry.
    if (!remaining) { washFinish(b,p); return; }
    // Small loads have one inclusion per scoop. Pack large historic stocks
    // by type and grade, so a packet can never contain two different items.
    b.lots.forEach(function(lot,k) {
      var stone=paydirtType(lot.typeId).kind==='stone';
      for (var j=0;j<lot.load.length;j++) {
        var n=lot.load[j]-lot.pan[j]-(lot.missed ? lot.missed[j] : 0);
        var packs=Math.min(n,Math.max(j>=3 ? 8 : 0,Math.ceil(n*360/remaining)));
        for (var s=0;s<packs;s++) b.queue.push({lot:k,item:j,stone:stone,
          n:Math.floor((s+1)*n/packs)-Math.floor(s*n/packs)});
      }
    });
    for (var i=b.queue.length-1;i>0;i--) {
      var at=Math.floor(washRandom(b)*(i+1)), swap=b.queue[i];
      b.queue[i]=b.queue[at]; b.queue[at]=swap;
    }
    // A physical mixture, released through the same seven lanes and at
    // the same feed speed as the demo hopper. No downstream launch.
    var sand=Math.max(1,Math.min(7,Math.ceil(540/b.queue.length)));
    b.queue.forEach(function(g) {
      var k=Math.floor(washRandom(b)*(sand+1));
      for (var j=0;j<=sand;j++) b.feedList.push(j===k?g:{item:-1});
    });
    p.status='washing'; p.elapsed=p.progress=0; p.revision++;
  }
  function washResolve(b,p,g,caught,tier) {
    if (g.item<0 || !p || p.status!=='washing') return;
    var lot=b.lots[g.lot];
    b.done++;
    if (caught) {lot.pan[g.item]+=g.n;b.caught[tier]+=g.n;}
    else {
      if (!lot.missed) lot.missed=washEmpty();
      lot.missed[g.item]+=g.n;
    }
    p.revision++;
  }
  function washFinish(b,p) {
    if (p.status!=='washing' || b.done!==b.queue.length) return;
    washTotals(p);p.status='ready';p.progress=1;paydirt.revision++;
    saveNow('sluice-ready');
  }
  // An observation of the native grain positions, never a catch force.
  function washPocket(b,x,y) {
    var cell=washMatCell(b,x,y);
    return cell ? cell.tier : -1;
  }
  // The rack lives in its own coordinate system. Its material solver
  // applies air to water only, before the ordinary bed collision pass.
  function washGust() {
    var storm=rain.climate && rain.climate.storm && rain.climate.phase===2;
    return mtnEase(storm ? .42 : .56, .9, Math.abs(surfaceWind.current || 0));
  }
  function washAir(b) {
    var a=b.air;
    a[2]=p4WindSpeed();
    a[3]=washGust();
    a[4]=0;
    a[5]=surfaceWind.age*3+surfaceWind.distance*.045;
    if (player && !bathMode && rocketJetVisible()) {
      var x=sluiceAnchorX(),y=sluiceTop();
      if (player.x>x-200 && player.x<x+WASH_W+200 && player.y>y-220 && player.y<y+b.sump) {
        var dir=rocketExhaustDir(),nz=rocketNozzles();
        a[0]=dir.x;a[1]=dir.y;a[4]=rocketIntensity;
        a[6]=nz[0].x-x;a[7]=nz[0].y-y;a[8]=nz[1].x-x;a[9]=nz[1].y-y;
      }
    }
    // Include the last airborne sheet when a short jet tap ends before
    // its GPU snapshot arrives. Quiet frames need no second particle scan.
    if (a[3] || a[4]) b.airUntil=b.gpu.simulationClock+.16;
    b.model.setCascadeAir(a);
  }
  // The side view resolves height and flow along the trays. Estimate
  // spray across the front rail from the volume of aerated water above
  // it. Integrate once per fresh GPU observation, in simulation seconds.
  // Six native parcels become one scoopable drop in the valley.
  function washSpill(b) {
    var now=b.gpu.readbackAppliedTime, dt=Math.min(.48,now-b.spillTime);
    b.spillTime=now;
    if (!(dt>0)) return;
    if (now>b.airUntil) {b.spray=0;return;}
    var a=b.a, pack=b.packet, n=0, lost=0, exposed=false;
    for (var i=b.count-1;i>=0;i--) {
      if (b.slots[i] || a.y[i]>=b.sump || !(a.aeration[i]>0)) continue;
      exposed=true;
      b.spray+=dt*a.aeration[i]*.55;
      if (b.spray<1) continue;
      b.spray--; pack[n++]=i;
      if (n<WASH_UNIT) continue;
      var x=sluiceAnchorX()+a.x[i],y=sluiceTop()+a.y[i];
      var vx=a.vx[i]+b.air[2]*.38, vy=-18-Math.min(76,Math.abs(a.vy[i])*.58);
      // Descending indices keep unvisited slots intact through swaps.
      for (var k=0;k<n;k++) washRemove(b,pack[k],true);
      n=0; lost++;
      if (x<cam.x-120 || x>cam.x+screenW+120 || y<cam.y-120 || y>cam.y+screenH+120 ||
          addLiquidParticle(0,x,y,vx,vy,0)<0) mineralLiquidPark(0,x,y);
    }
    b.spray=exposed ? b.spray+n : 0;
    if (!lost) return;
    var before=paydirt.water;
    b.spilled+=lost;
    paydirt.water-=lost;
    paydirt.spilled=true;
    paydirt.revision++;
    if (paydirt.running && paydirt.water<=WASH_LOW) {
      paydirt.running=false;
      washHatchRelease();
      showMsg('Sluice stopped. Refill the tank on the grate.');
      saveNow('sluice-low');
    } else if (paydirt.running && before>WASH_CAPACITY-10 && paydirt.water<=WASH_CAPACITY-10) {
      showMsg('Water spilling from the sluice. Stop the pump to save water.');
    }
  }
  function washScreen(b,p) {
    if (b.readGen===b.gpu.readbackApplyGen) return;
    b.readGen=b.gpu.readbackApplyGen;
    washSpill(b);
    var wet=[0,0,0,0,0],active=p && p.status==='washing' && !b.clean;
    if (active) b.caught.fill(0);
    for (var i=b.count-1;i>=0;i--) {
      var g=b.slots[i],y=b.a.y[i];
      if (y>=b.sump) {
        if (g) washResolve(b,p,g,false);
        washRemove(b,i);
      } else if (g) {
        if (active && g.item>=0) {
          var tier=washPocket(b,b.a.x[i],y);
          if (tier>=0) b.caught[tier]+=g.n;
        }
      } else {
        var row=Math.floor((y-WASH_TOP+14)/WASH_PITCH);
        if (row>=0 && row<b.trays.length) wet[row]++;
      }
    }
    for (i=0;i<b.hits.length;i++) b.hits[i]=Math.max(wet[i],b.hits[i]);
  }
  function washLift(b,p) {
    if (!b.ready || b.feeding || b.rinse || b.clean || b.lifting || b.fed<b.feedList.length || p.status!=='washing') return;
    // Close the supply and allow loose material to continue downstream.
    b.rinse=.85;
  }
  async function washTakeMats(b,p) {
    b.lifting=true;
    try {
      b.gpu.prepareMaterialState();
      var s=await window.WSSSluiceTransfer.capture(b.gpu,{x:0,y:0,width:WASH_W,height:WASH_H});
      if (b.retired || b!==washBed || p!==paydirt.pending) return;
      washTurnBegin(b,p,s);
    } catch(error) {
      washFault(b,error);
    } finally {b.lifting=false;}
  }
  function washTick(b,p,dt) {
    var gpu=b.gpu;
    gpu.syncReadback();
    washScreen(b,p);
    var h=b.count ? Math.max(0,gpu.simulationClock-b.clock) : dt*WASH_SPEED;
    b.clock=gpu.simulationClock;
    var tap=window.WSSWaterFeed;
    b.gritTail=Math.max(0,b.gritTail-dt);
    b.drainTail=Math.max(0,b.drainTail-dt);
    // Meter what the tank can actually supply. An empty header can
    // interrupt flow even at full valve opening.
    if (paydirt.running && paydirt.valve && !b.rinse && !b.clean) {
      var poured=tap.pour(b.spout,h,tap.machineRate*paydirt.valve/100,12,0,110,b.head,250,8,null,b.waterIn);
      if (poured) b.drainTail=1;
      b.meterWater+=poured;
      b.meterTime+=dt;
      if (b.meterTime>=.35) {
        b.litresPerSec=b.meterWater*30/WASH_RESERVE/b.meterTime;
        b.meterTime=b.meterWater=0;
      }
    } else b.meterTime=b.meterWater=b.litresPerSec=0;
    if (b.feeding || b.hatch) {
      washHatchStep(b,dt,h);
      p=paydirt.pending;
    }
    if (p && p.status==='washing') {
      p.elapsed+=dt;
      // Restore only grains already discharged before a reload.
      if (b.fed<b.feedList.length) b.feed+=h*b.grainRate;
      while (b.feed>=1 && b.fed<b.feedList.length) {
        var g=b.feedList[b.fed],lane=(b.fed*3)%7;
        washEmit(b,g,b.inlet+(lane-3)*2.1,12);
        b.feed--;
      }
      p.progress=b.done/b.queue.length;
    }
    gpu.update(dt);
    if (b.clean) washTurnStep(b,p,dt);
    else if (b.rinse>0) {
      b.rinse=Math.max(0,b.rinse-dt);
      if (!b.rinse) washTakeMats(b,p);
    }
    if (gpu.materialStateError || !gpu.simActive || !gpu.renderActive)
      throw Error(gpu.materialStateError || 'WebGPU liquid device lost');
  }
  function paydirtAdvance(dt) {
    if (!(dt>0) || !Number.isFinite(dt) || !paydirt) return false;
    if (sluiceTransfer) sluiceTransferStep(dt);
    if (!millOpenForTrade() || (paydirt.water<WASH_CAPACITY && !washBed && !paydirt.running)) return false;
    var p=paydirt.pending;
    if (!washBed && p && p.status==='washing') washFeed(p);
    var b=washBed || (washBed=washCreate());
    if (!b.starting) washBoot(b);
    if (!b.ready || b.lifting || (!paydirt.running && !b.count && !p && !b.hatch)) return false;
    try {
      washAir(b);
      // Short inlet batches keep every pour inside the open nozzle even
      // on long frames. The native fixed-step accumulator owns the clock.
      var n=Math.max(1,Math.ceil(dt/.025));
      for (var i=0;i<n && !b.lifting;i++) washTick(b,p,dt/n);
    } catch(error) {washFault(b,error);}
    return !!(p && p.status==='ready');
  }
