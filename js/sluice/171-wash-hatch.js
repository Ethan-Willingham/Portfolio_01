  // A press owns the gate until that same key, stick or pointer comes up.
  // The gate is transient. Inventory and the pan survive a save independently.
  function washHatchOpen(b,owner) {
    if (!owner || b.feeding || b.clean || b.lifting || b.rinse || b.fed<b.feedList.length) return;
    if (washRigMouth()<WASH_LEFT+8) {showMsg('Roll right to clear the water pipe.');return;}
    b.feeding=owner;
    if (!paydirt.pending) b.fines=0;
    b.inlet=washRigMouth();
    b.portion=0;b.rattle=0;b.released=0;
    sfxPlay('rover-deploy',{gain:.43,rate:1.26});
    if (typeof _hapPulse==='function') _hapPulse(.4,.2,42);
  }
  function washDoorAngle(hatch) { return 1.55*hatch*(2-hatch); }
  function washRigMouth() {
    return player.x+PLAYER_W/2-sluiceAnchorX();
  }
  function washHatchRelease(owner) {
    var b=washBed;
    if (!b || !b.feeding || (owner!=null && b.feeding!==owner)) return;
    b.feeding=null;
    b.portion=0;
    if (b.released) saveNow('sluice-gate');
  }
  // Allocate the inclusion at the instant its scoop reaches the opening.
  // Prefer the miner's own bin, then rewash stored dirt with its old rolls.
  function washMeterScoop(b) {
    var held=paydirtUsed()>0, stock=held ? paydirt.held : paydirt.stored;
    var type;
    for (var i=0;i<PAYDIRT_TYPES.length;i++) {
      if (stock[PAYDIRT_TYPES[i].id]>0) {type=PAYDIRT_TYPES[i];break;}
    }
    if (!type) return null;
    var p=paydirt.pending, scoop=paydirtReserve(type,1,held);
    var item=scoop.load.indexOf(1);
    if (!p) {
      p=paydirt.pending=scoop;
      p.status='washing'; p.progress=0;
      b.fed=b.feed=b.done=b.queue.length=b.feedList.length=0;
      b.caught.fill(0);b.lots=[p];b.pan=null;
      // Leave headroom for the circulating water even with an upgraded bin.
      b.stride=washClamp(Math.floor(2100/(1+paydirtUsed()+paydirtStored())),3,14);
    }
    var k=b.lots.findIndex(function(lot){return lot.typeId===type.id;});
    if (k<0) {
      k=b.lots.length;b.lots.push(scoop);
      (p.more || (p.more=[])).push(scoop);
    } else if (b.lots[k]!==scoop) {
      b.lots[k].count++;b.lots[k].load[item]++;
    }
    var g={lot:k,item:item,n:1,stone:type.kind==='stone'};
    b.queue.push(g);b.released++;
    p.revision++;paydirt.revision++;
    return g;
  }
  function washEmit(b,g,x,y) {
    washAdd(b,x,y,0,65,g,g.item<0?0:g.item===0?3:2);
    b.fed++;
  }
  function washHatchStep(b,dt,h) {
    if (b.feeding && (!sluiceStationCanOpen() || washRigMouth()<WASH_LEFT+8)) washHatchRelease();
    if (!b.feeding) {
      if (b.hatch>0) {
        b.hatch=Math.max(0,b.hatch-dt/.19);
        if (!b.hatch && sluiceAudible()) sfxPlay('footstep-metal',{gain:.3,rate:1.29});
      }
      return;
    }
    b.inlet=washRigMouth();
    b.hatch=Math.min(1,b.hatch+dt/.28);
    // The plates throttle the aperture and mass flow, never the velocity
    // or gravity of grains that have left the miner.
    if (b.hatch<.2) return;
    b.portion+=h*b.grainRate*b.hatch;
    b.rattle-=dt;
    while (b.portion>=1) {
      if (b.grains>=WASH_MAX-WASH_RESERVE) {washHatchRelease();break;}
      var g=b.fines>0 ? {item:-1} : washMeterScoop(b);
      if (!g) {washHatchRelease();break;}
      if (g.item<0) b.fines--;
      else b.fines=(b.stride || 14)-1;
      // Vary the starting lane on each pass. A regular 14-particle
      // scoop must not send all the heavy inclusions down one side.
      var lane=(b.fed*3+Math.floor(b.fed/7))%7-3+(washRandom(b)-.5)*.84;
      var gap=Math.min(6.95,9.8*(1-Math.cos(washDoorAngle(b.hatch)))-.85);
      b.feedList.push(g);
      washEmit(b,g,b.inlet+lane*gap/3.42,3);
      b.portion--;
      if (b.rattle<=0) {
        sfxPlay('drill-break-dirt',{gain:.26,rate:.82+(b.fed%7)*.04});
        b.rattle=.19;
      }
      if (g.item>=0 && !paydirtUsed() && !paydirtStored()) {
        b.fines=0;washHatchRelease();break;
      }
    }
  }
