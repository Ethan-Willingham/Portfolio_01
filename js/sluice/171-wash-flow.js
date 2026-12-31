  // Open cascade. Lengths are world pixels relative to the landing grate,
  // times are active seconds. A water packet is 2 siphon units (20 mL).
  // One solver domain spans all the trays, including the air between them.
  var WASH_CAPACITY=3000, WASH_HZ=120, WASH_PITCH=62, WASH_SLOPE=.128;
  var WASH_LEFT=53, WASH_RIGHT=381, WASH_RUN=288, WASH_TOP=38;
  var washBed=null;

  function washGeometry(i) {
    return {x:i%2 ? WASH_RIGHT : WASH_LEFT, dir:i%2 ? -1 : 1, y:WASH_TOP+i*WASH_PITCH};
  }
  function washCreate() {
    var b={
      lag:0, time:0, head:paydirt.water/2, valve:0, pump:[], returned:0,
      water:[], rocks:[], queue:[], flashes:[], hits:[], caught:[], catches:new Float32Array(15), trays:[],
      issued:0, done:0, feed:0, sound:0, rattle:0, inlet:90,
      bins:new Int32Array(60*64), all:[], seed:paydirt.seed
    };
    for (var i=0;i<paydirt.trays;i++) {
      b.trays.push(washGeometry(i)); b.hits.push(0); b.caught.push(0);
    }
    b.sump=b.trays.length*WASH_PITCH+42;
    return b;
  }
  function washRandom(b) {
    b.seed=(Math.imul(b.seed,1664525)+1013904223)>>>0;
    return b.seed/4294967296;
  }
  function washFeed(p,inlet) {
    var b=washBed || (washBed=washCreate());
    b.inlet=washClamp(inlet || 90,61,132);
    b.queue.length=0; b.issued=b.done=b.feed=0;
    b.catches.fill(0);
    b.lots=washLots(p);
    var remaining=0;
    b.lots.forEach(function(lot) {
      remaining+=lot.count-washSum(lot.pan)-(lot.missed ? washSum(lot.missed) : 0);
    });
    if (!remaining) { p.status='ready'; return; }
    // Small loads have one inclusion per scoop. Pack large historic stocks
    // by type and grade, so a packet can never contain two different items.
    b.lots.forEach(function(lot,k) {
      var stone=paydirtType(lot.typeId).kind==='stone';
      for (var j=0;j<lot.load.length;j++) {
        var n=lot.load[j]-lot.pan[j]-(lot.missed ? lot.missed[j] : 0);
        var packs=Math.min(n,Math.max(j>=3 ? 8 : 0,Math.ceil(n*100/remaining)));
        for (var s=0;s<packs;s++) b.queue.push({lot:k,item:j,stone:stone,
          n:Math.floor((s+1)*n/packs)-Math.floor(s*n/packs)});
      }
    });
    for (var i=b.queue.length-1;i>0;i--) {
      var at=Math.floor(washRandom(b)*(i+1)), swap=b.queue[i];
      b.queue[i]=b.queue[at]; b.queue[at]=swap;
    }
    p.status='washing'; p.elapsed=p.progress=0; p.revision++;
  }
  function washResolve(b,p,g,caught,tier) {
    if (g.item<0 || !p || p.status!=='washing') return;
    var lot=b.lots[g.lot || 0];
    b.done++;
    if (!caught) {
      if (!lot.missed) lot.missed=washEmpty();
      lot.missed[g.item]+=g.n;
      return;
    }
    lot.pan[g.item]+=g.n; p.revision++;
    washTotals(p);
    b.caught[tier || 0]+=g.n;
    if (tier!=null) {
      var t=b.trays[tier];
      b.catches[tier*3+Math.floor((g.x-t.x)*t.dir/82)-1]+=g.n;
    }
    b.flashes.push({x:g.x,y:g.y,age:0,item:g.item,n:g.n,v:g.n*washPrice(lot,g.item)});
    if (b.sound<=0 && typeof sluiceAudible==='function' && sluiceAudible()) {
      sfxPlay(g.item>=3?'ore-pickup':'sell-tick',{pan:(g.x-210)/300,gain:.34,rate:1+.1*tier+.03*(b.done%5)});
      b.sound=.075;
    }
  }
  function washParticle(x,y,u,v,r,density,item) {
    return {x:x,y:y,u:u,v:v,r:r,im:4/(density*r*r),item:item,
      next:-1,tier:-1,lot:0,n:0,tint:0,wet:false};
  }
  function washAdmit(b) {
    var pack=b.queue[b.issued++], wide=pack.stone ? 1.14 : 1;
    var sand=1+Math.ceil(4/(1+b.queue.length*.022));
    for (var i=0;i<=sand;i++) {
      var item=i ? -1 : pack.item;
      var r=i ? (.94+.64*washRandom(b))*wide : item>=3 ? 2.15 : 1.55;
      // Each pull drops material through the open grate immediately
      // below the rig. Scatter comes from the drum's discharge velocity.
      var g=washParticle(b.inlet+(washRandom(b)-.5)*16,1+washRandom(b)*4,
        15+washRandom(b)*85,46+washRandom(b)*84,r,i ? 2.65 : item===0 ? 19.3 : 5.2,item);
      g.tint=Math.floor(washRandom(b)*4)+(pack.stone ? 4 : 0);
      g.lot=pack.lot; g.n=i ? 0 : pack.n;
      b.rocks.push(g);
    }
  }

  // Local pressure and drag, adapted from the sand dam's shared occupancy
  // and liquid-material-slip's backward Euler exchange. Each pair sees
  // equal and opposite impulses. No prescribed downstream speed.
  function washPairs(b) {
    var all=b.all, bins=b.bins, w=b.water.length;
    bins.fill(-1); all.length=w+b.rocks.length;
    for (var i=0;i<all.length;i++) {
      var a=all[i]=i<w ? b.water[i] : b.rocks[i-w];
      a.wet=false;
      var cell=((a.x/7)|0)+60*(((a.y+42)/7)|0);
      for (var row=cell-60;row<=cell+60;row+=60) {
        for (var col=row-1;col<=row+1;col++) {
          for (var k=bins[col];k>=0;k=other.next) {
            var other=all[k], dx=a.x-other.x, dy=a.y-other.y, d2=dx*dx+dy*dy;
            if (d2>=49 || d2<.000001) continue;
            var d=Math.sqrt(d2), mix=i>=w && k<w, both=k>=w;
            var inv=a.im+other.im, du=other.u-a.u, dv=other.v-a.v;
            if (mix && d<5) a.wet=true;
            var h=1-d/7;
            var drag=(mix ? 2.2 : both ? 0 : .17)*h*h;
            var f=drag/(1+drag*inv), jx=du*f, jy=dv*f;
            var depth=(a.r+other.r)*(mix ? .82 : 1)-d;
            if (depth>0) {
              dx/=d; dy/=d;
              var normal=(du*dx+dv*dy);
              var j=Math.max(0,depth*(both ? 66 : 46)+normal*.63)/inv;
              var t=both ? washClamp((dv*dx-du*dy)/inv,-.35*j,.35*j) : 0;
              jx+=dx*j-dy*t; jy+=dy*j+dx*t;
            }
            a.u+=jx*a.im; a.v+=jy*a.im;
            other.u-=jx*other.im; other.v-=jy*other.im;
          }
        }
      }
      a.next=bins[cell]; bins[cell]=i;
    }
  }
  function washMove(b,p,g,water,dt) {
    var oldY=g.y;
    g.v+=dt*1250;
    g.x+=dt*g.u; g.y+=dt*g.v;
    if (g.x<WASH_LEFT+g.r) {g.x=WASH_LEFT+g.r; g.u=Math.abs(g.u)*.38;}
    if (g.x>WASH_RIGHT-g.r) {g.x=WASH_RIGHT-g.r; g.u=-Math.abs(g.u)*.38;}
    if (g.y<-12 && g.v<0) {g.v*=-.28; g.y=-12;}
    if (g.y>=b.sump) {
      if (water) b.pump.push(b.sump);
      else washResolve(b,p,g,false);
      return false;
    }
    // Potential contact determined from position, never a stage clock.
    var i=Math.floor((g.y+8-WASH_TOP)/WASH_PITCH);
    if (i<0 || i>=b.trays.length) return true;
    var t=b.trays[i], s=(g.x-t.x)*t.dir;
    if (s>WASH_RUN) return true;
    var floor=t.y+s*WASH_SLOPE;
    if (oldY>floor+2 || g.y+g.r<floor-3) return true;
    // Three brass riffles. The cut just behind each crest accepts dense
    // concentrate striking the lower part of the slot. Bouncing grains
    // and suspended fines go over the ramp with the water.
    var local=s%82, slot=s>=82 && local<13;
    var rise=local>69 && s<246 ? (local-69)*.18 : 0;
    if (g.y+g.r<floor-rise) return true;
    if (g.tier<i) {
      g.tier=i;
      if (water) b.hits[i]++;
    }
    if (!water && g.item>=0 && slot) {
      washResolve(b,p,g,true,i);
      return false;
    }
    var slope=(WASH_SLOPE-(rise ? .18 : 0))*t.dir;
    g.y=floor-rise-g.r;
    var j=(g.v-g.u*slope)/(1+slope*slope);
    if (j>0) {
      var loss=(water ? .002 : g.wet ? .055 : .35)*j;
      var friction=washClamp(g.u,-loss,loss);
      j*=water ? 1.02 : 1.19;
      g.u+=slope*j-friction; g.v-=j+slope*friction;
    }
    return true;
  }
  function washStep(b,p,dt) {
    b.time+=dt; b.sound-=dt; b.rattle-=dt;
    // Intake head is finite. Only parcels crossing the bottom strainer
    // enter the positive-displacement return line. The outlet sees no
    // water from that loop until it has risen back to the tank.
    for (var j=b.pump.length-1;j>=0;j--) {
      b.pump[j]-=dt*600;
      if (b.pump[j]<=0) {
        b.pump[j]=b.pump[b.pump.length-1]; b.pump.pop();
        b.returned++; b.head++;
      }
    }
    var pressure=Math.sqrt(b.head/1500);
    b.valve+=dt*164*pressure;
    while (b.head && b.valve>=1) {
      b.head--; b.valve--;
      b.water.push(washParticle(56,19+washRandom(b)*11,92+110*pressure,18+washRandom(b)*20,2,1,-2));
    }
    var running=p && p.status==='washing';
    if (running) {
      p.elapsed+=dt;
      // Only the feed rate is metered. A pass ends at the last real
      // catch or exit. No elapsed-time fallback awards or removes a grain.
      b.feed+=dt*38;
      while (b.issued<b.queue.length && b.feed>=1) {
        b.feed--; washAdmit(b);
        if (b.rattle<=0 && typeof sluiceAudible==='function' && sluiceAudible()) {
          sfxPlay(b.queue[b.issued-1].stone?'drill-break-stone':'drill-break-dirt',{gain:.23,rate:1.07+.08*(b.issued%5),pan:-.36});
          b.rattle=.16;
        }
      }
    }
    washPairs(b);
    for (var pass=0;pass<2;pass++) {
      var a=pass ? b.rocks : b.water;
      for (var k=a.length-1;k>=0;k--) {
        if (!washMove(b,p,a[k],!pass,dt)) {
          a[k]=a[a.length-1]; a.pop();
        }
      }
    }
    for (j=b.flashes.length-1;j>=0;j--) {
      b.flashes[j].age+=dt;
      if (b.flashes[j].age>.66) b.flashes.splice(j,1);
    }
    if (running) {
      p.progress=b.done/b.queue.length;
      if (b.done===b.queue.length) {
        p.status='ready'; paydirt.revision++;
        showMsg('Sluice ready  ·  $'+p.value.toLocaleString()+' in the pan');
        saveNow('sluice-ready');
      }
    }
  }
  function paydirtAdvance(dt) {
    if (!(dt>0) || !Number.isFinite(dt) || !paydirt || paydirt.water<WASH_CAPACITY || !millOpenForTrade()) return false;
    if (!washBed && paydirt.pending && paydirt.pending.status==='washing') washFeed(paydirt.pending);
    var b=washBed || (washBed=washCreate());
    b.lag+=dt*WASH_HZ;
    while (b.lag>=1) {
      washStep(b,paydirt.pending,1/WASH_HZ);
      b.lag--;
    }
    return !!(paydirt.pending && paydirt.pending.status==='ready');
  }
