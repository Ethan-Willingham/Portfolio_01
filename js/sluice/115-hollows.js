  /* A save owns its mine. Rebuild only its immutable room outlines, landmarks
     and mineral traces from the seed. Dug rock, water and living residents
     stay in the same simulation and save streams as the rest of the world. */
  var hollowsSites = [], hollowTime = 0, hollowMapSeed = 0;
  function hollowsLayout(seed) {
    hollowTime = 0;
    hollowMapSeed = seed >>> 0;
    hollowsSites = [
      // name, offset range, roof range, height, half width, pearl offset,
      // prize, host ore, liquid, finite discharge, palette, rumor and field note
      ['Lantern Spring', -28,-20, 24,30, 7,9,5, 120, 'copper', 0,1700,
        ['#062532','#087076','#70f4ce','#ffbd63'],
        'Below the west pond, follow the green-stained copper past 15 m.',
        'The willow holds rain in its lanterns. Brush the hanging lights.'],
      ['The Drowned Bell', 24,36, 51,60, 8,10,-6, 190, 'malachite', 0,1420,
        ['#101b38','#295294','#6ee8ff','#ffb650'],
        'Miners east of town heard a bell near 60 m. Follow the blue-gray seams.',
        'A rush of air or a jet against the bronze can ring the bell.'],
      ['The First Molt', -19,-11, 84,96, 7,10,5, 280, 'iron', -1,0,
        ['#271638','#8e3562','#ff9caf','#ffd88f'],
        'Pink flecks in the iron west of town. Some say they blink.',
        'One eye in the pink shell. Fly close to see what stirs.'],
      ['Glass Cathedral', 15,28, 129,139, 9,12,-6, 420, 'turquoise', 2,0,
        ['#091c3b','#215d83','#7adffe','#feaeec'],
        'Far down the east shafts, even a lamp gives off a rainbow.',
        'Brush the heart of the window. Watch where the light goes.'],
      ['Amber Orchard', -38,-24, 177,188, 7,11,5, 740, 'amber', 3,0,
        ['#27121f','#934730','#ffae57','#ffed91'],
        'A sweet smell runs along the last golden seams before the western ice.',
        'Ripe lantern fruit spills nectar when shaken. Empty skins stay behind.'],
      ['The Sleeper', 24,39, 244,256, 9,12,-6, 1200, 'gold', -1,600,
        ['#1e123c','#5b399f','#c2a3ff','#6bffea'],
        'A violet pulse in the eastern ice. Some nights it follows you home.',
        'Its eye follows movement. Come close enough to catch a tear.']
    ].map(function (a, i) {
      var random = hollowSeed(hollowMapSeed ^ Math.imul(i+1,0x9e3779b1));
      var c = DECK_CENTER_COL + a[1] + Math.floor(random()*(1+a[2]-a[1]));
      var crown = SKY_ROWS + a[3] + Math.floor(random()*(1+a[4]-a[3]));
      var base = crown + a[5], w = a[6];
      var s = { name:a[0], c:c, crown:crown, base:base, w:w,
        x:(c + a[7] + 0.5) * TILE, y:base * TILE - 27,
        entryX:(c + 0.5) * TILE, entryY:crown * TILE,
        depth:base-SKY_ROWS, reward:a[8], shell:1, index:i, ore:a[9], water:a[10],
        head:a[11], pal:a[12], rumor:a[13], note:a[14],
        found:false, seeded:false, traced:false, visited:false, touched:false,
        open:false, bloom:0, swing:0, speed:0, awake:0, top:[], bottom:[], wall:null,
        flow:0, glints:[], shoots:[], pulse:0, ring:0 };
      s.px=s.x; s.py=s.y;
      // The bed is the actual collision surface, including the ledges and
      // shallow shoulders where a stream meets the pool. Leave a dry landing.
      var bowl = [[1,1,2,2,1,1],[1,1,1,2,2,1,1,1],[],[1,2,2,3,4,4,4,3,2,2,1],[1,1,2,1,1],[]][i];
      for (var d=-w; d<=w; d++) {
        var edge=Math.abs(d)/w, slope=1+0.22*Math.sin(d*0.71+i);
        var up = Math.round(Math.pow(edge,2.7)*(a[5]-2)*slope+random()*1.3-0.45);
        if (Math.abs(d)<=3) up=0;
        var pool=bowl[d+Math.floor((bowl.length-1)/2)] || 0;
        var shelf=(edge>=0.84 ? 1 : 0)+(edge>=0.97 && (d<0)===(i%2===0) ? 1 : 0);
        var bottom=base+pool-shelf;
        s.top.push(Math.min(bottom-2,crown+Math.max(0,up)));
        s.bottom.push(bottom);
      }
      // Keep two rows of clear headroom through every change in elevation.
      for (var k=1;k<s.top.length;k++) {
        var limit=Math.min(s.bottom[k-1],s.bottom[k])-2;
        s.top[k-1]=Math.min(s.top[k-1],limit);
        s.top[k]=Math.min(s.top[k],limit);
      }
      s.bed=Math.max(s.base+2,Math.max.apply(null,s.bottom));
      hollowTraces(s,random);
      hollowShoots(s,random);
      return s;
    });
  }

  // Loose mineral threads converge on the roof and flanks. One
  // crosses the old workings so even a narrow shaft can expose a clue.
  function hollowTraces(s,random) {
    var sign=s.c<DECK_CENTER_COL ? -1 : 1;
    function trace(c0,r0,c1,r1,bow) {
      var steps=Math.ceil(Math.hypot(c1-c0,r1-r0)*2.6);
      for (var n=0;n<steps;n++) {
        var t=n/steps, bend=Math.sin(t*Math.PI);
        var x=c0+(c1-c0)*t + 0.34*Math.sin(14*t)+0.36*random();
        var y=r0+(r1-r0)*t + bend*bow + 0.4*Math.sin(17*t) + 0.34*random();
        var strength=0.23+0.77*t;
        s.glints.push({c:Math.floor(x),r:Math.floor(y),x:x*TILE,y:y*TILE,
          strength:strength, phase:random()*0.8+t*16});
      }
    }
    var high=s.crown-(s.index===0?9:17);
    trace(DECK_CENTER_COL-sign*3,high,s.c-sign*3,s.crown,-1.75);
    // A horizontal branch lingers beside the first crosscut. A miner
    // following the seam east or west may otherwise miss its downward bend.
    if (s.index===0) trace(DECK_CENTER_COL-8,high+0.4,s.c+4,high+3.9,-0.9);
    trace(s.c+sign*(s.w+8),s.crown-8,s.c+sign*2,s.crown,1.9);
    trace(DECK_CENTER_COL-sign*3,s.base+5,s.c-sign*(s.w+0.5),s.base-3,-2.6);
    s.traceTop=high-3;
  }

  function hollowShoots(s,random) {
    if (s.index!==0 && s.index!==4) return;
    var orchard=s.index===4;
    var n=orchard ? 11 : 18;
    for (var i=0;i<n;i++) {
      var u=i/(n-1);
      var x=s.entryX+(orchard ? (u-0.5)*TILE*16 : -4*TILE+(u-0.5)*196) + 5*random();
      var k=Math.floor(x/TILE)-s.c+s.w;
      var y=orchard ? s.top[k]*TILE : s.base*TILE-157+Math.pow(2*u-1,2)*49+random()*14;
      var len=orchard ? 52+random()*94 : 26+random()*56;
      len=Math.min(s.bottom[k]*TILE-44-y,len);
      s.shoots.push({x:x,y:y,len:len,k:k,dx:0,v:0,phase:random()*6.28,
        tipX:x,tipY:y+len,head:orchard ? 130 : 48,flow:0,ripe:false});
    }
  }

  function hollowsGenerate() {
    hollowsLayout(Math.floor(Math.random()*4294967296));
    for (var i=0;i<hollowsSites.length;i++) {
      var s=hollowsSites[i];
      // Absorb any older, rectangular deposit intersecting this chamber
      // before carving. A second liquid source in the wall would reseed it.
      for (var j=mineralDeposits.length-1;j>=0;j--) {
        var p=mineralDeposits[j];
        if (p.r+2<s.crown-1 || p.r>s.bed || p.c+4<s.c-s.w || p.c-1>s.c+s.w) continue;
        for (var z=p.r;z<p.r+2;z++) for (var a=p.c;a<p.c+4;a++)
          if (!world[z][a]) world[z][a]=STONE_PROTO;
        mineralDeposits.splice(j,1);
      }
      for (var k=0;k<s.top.length;k++) {
        var c=s.c-s.w+k, roof=s.top[k], floor=s.bottom[k];
        for (var r=roof; r<floor; r++) world[r][c]=null;
        if (!world[roof-1][c]) world[roof-1][c]=STONE_PROTO;
        if (!world[floor][c]) world[floor][c]=STONE_PROTO;
        // Stone keeps rain from soaking into the soil until the miner
        // cuts a drain. Include vertical faces and both lips of the bowl.
        var lip=Math.max(s.bottom[k-1]||0,s.bottom[k+1]||0,floor);
        if (s.water>=0 && lip>s.base) {
          for (r=floor;r<=lip;r++) world[r][c]=STONE_PROTO;
        }
        // Fresh water now reaches the flat shelves. Line exposed dirt
        // through the first raised bank without replacing ore.
        if (s.water===0 && floor>=s.base-1 && world[floor][c].type==='dirt') world[floor][c]=STONE_PROTO;
        if ((k===1 || k===s.top.length-3 || k===s.top.length-2) && ORES[s.ore])
          world[floor][c]={type:s.ore, hp:ORES[s.ore].hp};
      }
    }
  }

  function hollowsSave() {
    return { seed:hollowMapSeed, highWater:true, deepGlass:true, rooms:hollowsSites.map(function(s) {
      return { found:s.found, seeded:s.seeded, traced:s.traced, visited:s.visited,
        touched:s.touched, head:s.head,
        fruit:s.shoots.length ? s.shoots.map(function(b) {return b.ripe ? b.head : -1;}) : undefined };
    })};
  }
  // The former six-column bowl started two columns west of the window.
  function hollowOldGlassDepth(s,k) {
    return [1,2,1,1,2,1][k-s.w+2] || 0;
  }

  function hollowDeepenGlass(s) {
    // Lower unworked rock only. Keep ores, drill progress and open cuts.
    // Existing brine settles into the excavation through normal physics.
    for (var k=0;k<s.bottom.length;k++) {
      var c=s.c-s.w+k, floor=s.bottom[k];
      var oldFloor=s.base+hollowOldGlassDepth(s,k);
      if (oldFloor>s.base && !world[oldFloor][c]) s.glassDrain=true;
      for (var r=oldFloor;r<floor;r++) {
        var cell=world[r][c];
        if (!cell || cell.bore || (cell.type!=='stone' && cell.type!=='dirt') ||
            cell.hp!==ORES[cell.type].hp || !world[r+1][c]) break;
        world[r][c]=null;
      }
    }
  }

  function hollowsRestore(a) {
    hollowsSites=[];
    if (!a || !Number.isInteger(a.seed) || !Array.isArray(a.rooms) || a.rooms.length!==6) return;
    hollowsLayout(a.seed);
    if (!a.deepGlass) hollowDeepenGlass(hollowsSites[3]);
    for (var i=0;i<hollowsSites.length;i++) {
      var s=hollowsSites[i], state=a.rooms[i] || {};
      s.found=!!state.found; s.seeded=!!state.seeded;
      s.traced=!!state.traced; s.visited=!!state.visited; s.touched=!!state.touched;
      s.head=Math.max(0,Math.min(s.head,state.head|0));
      if (s.shoots.length && Array.isArray(state.fruit)) {
        for (var j=0;j<s.shoots.length;j++) {
          var b=s.shoots[j], count=state.fruit[j];
          if (count>=0) { b.ripe=true; b.head=Math.min(b.head,count|0); }
        }
      }
    }
  }
  function hollowsFound() {
    var n=0;
    for (var i=0;i<hollowsSites.length;i++) if (hollowsSites[i].found) n++;
    return n;
  }
  function hollowsNext() {
    for (var i=0;i<hollowsSites.length;i++) if (!hollowsSites[i].found) return hollowsSites[i];
    return null;
  }
  function pearlBearing() {
    var s=hollowsNext();
    if (!s || !player) return '';
    if (!p3Nav) return 'Show bearing';
    var x=player.x+PLAYER_W/2, y=player.y+PLAYER_H/2;
    var dx=s.x-x, dy=s.y-y, dist=Math.round(Math.hypot(dx,dy)/TILE);
    var arrow='→↘↓↙←↖↑↗'[(8+Math.round(Math.atan2(dy,dx)*4/Math.PI))%8];
    return (s.visited?s.name:'Pearl')+'  '+arrow+' '+dist+' m';
  }

  function hollowVisible(s,pad) {
    pad = pad || 0;
    return s.entryX + (s.w+1)*TILE >= cam.x - pad && s.entryX - (s.w+1)*TILE <= cam.x + screenW + pad &&
      s.bed*TILE >= cam.y - pad && s.crown*TILE <= cam.y + screenH + pad;
  }

  function hollowExposed(v) {
    return tileAt(v.r,v.c) && litRingHit(v.r,v.c,1);
  }

  // Keep the cathedral waterline below its stone rim. Older saves can
  // still have a vein or a partly drilled tile within the new outline.
  function hollowPoolLayer(s,upgrade) {
    var step=LIQUID_CELL*LIQUID_PDELTA, base=s.base*TILE;
    for (var k=0;k<s.bottom.length;k++) {
      var floor=s.bottom[k], col=s.c-s.w+k;
      var line=base+[ -16,-19,0,6,-16,0 ][s.index];
      if (s.index===3) {
        for (var r=s.base;r<floor;r++) {
          if (tileAt(r,col)) { floor=r; break; }
        }
        if (upgrade) line=Math.max(line,base+hollowOldGlassDepth(s,k)*TILE+1.5);
      } else if (upgrade) floor=Math.min(floor,s.base);
      var left=col*TILE;
      for (var py=floor*TILE-1.5;py>=line;py-=step) {
        for (var px=left+1.5;px<left+TILE-1;px+=step)
          if (!liquidPointInMiner(px,py)) mineralLiquidPark(s.water,px,py);
      }
    }
  }

  // Before highWater, add only the extra space around a still-full
  // original bowl, once, before streaming.
  function hollowRaiseSavedPools() {
    for (var i=0;i<hollowsSites.length;i++) {
      var s=hollowsSites[i];
      if (!s.seeded || s.water<0 || s.glassDrain) continue;
      var x0=(s.c-s.w)*TILE, x1=(s.c+s.w+1)*TILE, base=s.base*TILE;
      var intact=true, original=0;
      for (var k=0;k<s.bottom.length;k++) {
        var depth=i===3 ? hollowOldGlassDepth(s,k) : s.bottom[k]-s.base;
        // A cut on a dry shelf is fine. Respect drains in the old bowl.
        if (depth<=0) continue;
        if (!tileAt(s.bottom[k],s.c-s.w+k)) intact=false;
        original+=24*Math.ceil((depth*TILE-1.5-(i===0?15:9))/1.25);
      }
      if (!intact) continue;
      var below=mineralLiquidParkedSampleRect(x0,base,x1,base+2*TILE);
      if (below[s.water]<original*0.9) continue;
      // A converted pool already has brine below the old two-tile bed.
      if (i===3 && mineralLiquidParkedSampleRect(x0,base+2*TILE,x1,s.bed*TILE)[s.water]) continue;
      var above=mineralLiquidParkedSampleRect(x0,base-TILE,x1,base-0.25);
      if (above.some(function(n){return n>0;})) continue;
      // Rain has a separate particle list, also parked during restore.
      for (var j=0;j<rain.parked.length;j+=2) {
        if (rain.parked[j]>=x0 && rain.parked[j]<x1 &&
            rain.parked[j+1]>=base-TILE && rain.parked[j+1]<base) break;
      }
      if (j===rain.parked.length) hollowPoolLayer(s,true);
    }
  }

  // Populate the bowl only on first breach. An excavated drain is allowed
  // to empty it immediately. Store parked particles in the normal journal
  // so a return visit can never recreate water or duplicate the harvest.
  function hollowFill(s) {
    if (s.water<0 || s.seeded) return;
    s.seeded=true;
    hollowPoolLayer(s,false);
    mineralLiquidClock=0;
    mineralLiquidTick(0);
  }
  function hollowPour(tank,type,x,y,vx,vy,rate,dt) {
    if (!tank.head) return;
    tank.flow=Math.min(30,tank.flow+dt*rate);
    var n=Math.min(tank.head,Math.floor(tank.flow));
    if (n) {
      var added=liquidToolEmit(type,n,x,y,vx,vy);
      tank.head-=added;
      tank.flow-=added;
    }
  }

  // Target coordinates are absolute, shared by the drawing and contact tests.
  function hollowSpray(x,y,r) {
    if (typeof p3Jet==='undefined' || !p3Jet || !p3Jet.armed || !(p3Jet.force>0.15)) return 0;
    var px=player.x+PLAYER_W/2, py=player.y+5;
    var vx=Math.cos(p3Jet.angle), vy=Math.sin(p3Jet.angle);
    var dx=x-px, dy=y-py, side=Math.abs(dx*vy-dy*vx), along=dx*vx+dy*vy;
    if (along<0 || along>216 || side>=r || !liquidLineClear(px,py,x,y)) return 0;
    return p3Jet.force*(1-side/r);
  }
  function hollowStir(s,x,y,dt,inside) {
    var orchard=s.index===4;
    for (var j=0;j<s.shoots.length;j++) {
      var b=s.shoots[j], near=inside ? Math.max(0,1-Math.hypot(x-b.tipX,y-b.tipY)/69) : 0;
      var spray=hollowSpray(b.tipX,b.tipY,22);
      var load=near*(player.vx*1.9+(player.thrusting?Math.sign(b.tipX-x)*520:0));
      if (spray) load+=spray*Math.cos(p3Jet.angle)*1200;
      var gravity=28*84/b.len;
      b.v+=(load+60*Math.sin(hollowTime*1.44+b.phase)-b.dx*gravity-b.v*3.5)*dt;
      b.dx=Math.max(-b.len*0.65,Math.min(b.len*0.65,b.dx+b.v*dt));
      b.tipX=b.x+b.dx;
      b.tipY=b.y+Math.sqrt(b.len*b.len-b.dx*b.dx);
      if (near>0.48 || spray>0.18) {
        s.touched=true;
        b.ripe=true;
      }
      if (b.ripe && b.head)
        hollowPour(b,orchard?3:0,b.tipX,b.tipY+9,b.v*0.55,73,orchard?200:105,dt);
    }
  }
  function hollowInteract(s,x,y,dt,inside) {
    var i=s.index, cx=s.entryX, cy=(s.base+s.crown)*TILE*0.5;
    if (i===0 || i===4) {
      hollowStir(s,x,y,dt,inside);
      if (i===0 && s.visited) {
        var jet=43+Math.min(1,s.head/470)*63;
        hollowPour(s,0,cx-43,s.crown*TILE+6,jet,72,445,dt);
      }
    } else if (i===1) {
      var bx=cx+32, by=s.crown*TILE;
      var mx=bx-Math.sin(s.swing)*127, my=by+Math.cos(s.swing)*127;
      var wake=inside ? Math.max(0,1-Math.hypot(x-mx,y-my)/162) : 0;
      var spray=hollowSpray(mx,my,55);
      var force=(-player.vx*0.044+(player.thrusting?Math.sign(x-mx)*10:0))*wake;
      if (spray) force-=Math.cos(p3Jet.angle)*spray*21;
      var past=s.swing;
      s.speed+=(force-s.swing*14-s.speed*1.43)*dt;
      s.swing=Math.max(-0.40,Math.min(0.40,s.swing+s.speed*dt));
      if (Math.abs(s.swing)>=0.15 && Math.abs(past)<0.15 && s.ring<=0) {
        s.chime=hollowTime; s.ring=1.2; s.touched=true;
        sfxPlay('bath-bell',{gain:.29+.21*Math.min(1,Math.abs(s.speed)),rate:.61,jitter:.005,pan:sfxPanAt(mx)});
      }
      if (s.ring>0 && s.head) {
        var lip=by+Math.cos(s.swing)*150;
        hollowPour(s,0,bx-Math.sin(s.swing)*150,lip,-s.speed*96,89,490,dt);
      }
    } else if (i===2 && !s.touched) {
      var hx=cx-68, hy=cy-6;
      if ((inside && Math.hypot(x-hx,y-hy)<65) || hollowSpray(hx,hy,36)>0.08) {
        var egg={seed:0.3796,hue:337,r:22};
        if (ENABLE_JELLO && bathResidentExitClear(hx,hy,egg)) {
          var body=surfaceSlimeBuild(hx,hy,egg);
          if (body) {
            s.touched=true; s.ring=1.2;
            jelloLaunchBody(body,(x>hx?-1:1)*112,-126,{h:JELLO_H*jelloImpulseScale()});
            sfxPlay('jello-wobble',{gain:.51,rate:.89,pan:sfxPanAt(hx)});
          }
        }
      }
    } else if (i===3) {
      var contact=(inside && Math.hypot(x-cx,y-cy)<52) || hollowSpray(cx,cy,53)>0.1;
      if (contact && s.pulse<.21) {
        s.touched=true; s.pulse=1.9;
        // The light can keep breathing while parked on the glass. Sound
        // only the touch that excited it, not each repeat of the animation.
        if (!s.glassHeld) sfxPlay('ring-collect',{gain:.42,rate:1.18,pan:sfxPanAt(cx)});
      }
      s.glassHeld=contact;
    } else if (i===5) {
      if ((inside && Math.hypot(x-cx-44,y-cy)<76) || hollowSpray(cx+44,cy,62)>0.1) s.touched=true;
      if (s.touched && s.head) hollowPour(s,4,cx+65,cy+35,18,72,137,dt);
    }
  }
  function hollowsTick(dt) {
    if (!player || !world || !lightArr || !dt || bathMode || gameOver || gameWon ||
        shopOpen || gamePaused || ledgerOpen || cargoManifestOpen) return;
    dt=Math.min(dt,0.05);
    hollowTime+=dt;
    var x=player.x+PLAYER_W/2, y=player.y+PLAYER_H/2, dirty=false;
    for (var i=0;i<hollowsSites.length;i++) {
      var s=hollowsSites[i];
      if (!s.traced && y>s.traceTop*TILE && y<(s.base+8)*TILE) {
        for (var j=0;j<s.glints.length;j++) {
          var v=s.glints[j];
          if (Math.abs(x-v.x)>72 || Math.abs(y-v.y)>60 || !hollowExposed(v)) continue;
          s.traced=true; dirty=true;
          break;
        }
      }
      if (!hollowVisible(s,48)) {s.glassHeld=false;continue;}
      if (!s.open) {
        if (!lightArr[(s.base-1)*lightCols+s.c]) continue;
        s.open=true;
        hollowFill(s);
      }
      var k=Math.floor(x/TILE)-s.c+s.w;
      var inside=k>=0 && k<s.top.length && y>=s.top[k]*TILE && y<s.bottom[k]*TILE;
      if (inside && !s.visited) {
        dirty=true;
        s.traced=s.visited=true;
        if (!s.found) {
          showMsg(s.name+'   ·   Touch the pearl',false,{tag:'FOUND',key:'hollow',dur:3.5});
          sfxPlay('discovery',{gain:0.53});
        }
      }
      s.bloom=Math.max(0,s.bloom-dt);
      s.ring=Math.max(0,s.ring-dt);
      s.pulse=Math.max(0,s.pulse-dt);
      s.awake+=((inside?1:0)-s.awake)*Math.min(1,dt*2.4);
      var touched=s.touched;
      hollowInteract(s,x,y,dt,inside);
      if (s.touched!==touched) dirty=true;
      if (s.found) continue;
      s.px=s.x+Math.cos(i+hollowTime*1.52)*2;
      s.py=s.y+Math.sin(i+hollowTime*2.43)*4;
      if (!inside || Math.hypot(x-s.px,y-s.py)>32) continue;
      s.found=dirty=true;
      if (typeof p3WaterCredit==='function') p3WaterCredit(2000);
      s.bloom=1.9;
      money+=s.reward;
      if (s.shell && typeof p3GrantShell==='function') p3GrantShell(1);
      sfxPlay('ring-collect',{gain:0.9});
      showMsg(s.name+'   +$'+s.reward+(s.shell?'   +1 shell':''),false,
        {tag:'PEARL',key:'hollow',dur:4.3});
    }
    if (dirty && typeof saveNow==='function') saveNow('hollow');
  }


  function hollowSeed(z) {
    return function () {
      z = (Math.imul(z,1664525) + 1013904223) >>> 0;
      return z / 4294967296;
    };
  }
  function hollowPoly(g, points, color) {
    g.fillStyle = color;
    g.beginPath(); g.moveTo(points[0],points[1]);
    for (var j = 2; j < points.length; j += 2) g.lineTo(points[j],points[j+1]);
    g.closePath(); g.fill();
  }
  function hollowDisk(g,x,y,r,fill) {
    g.fillStyle = fill; g.beginPath(); g.arc(x,y,r,0,Math.PI*2); g.fill();
  }
  function hollowLine(g,x,y,tx,ty,color,width) {
    g.strokeStyle = color; g.lineWidth = width;
    g.beginPath(); g.moveTo(x,y); g.lineTo(tx,ty); g.stroke();
  }
  function hollowGlow(g,x,y,r,tint,gain) {
    if (gain <= 0) return;
    var alpha = g.globalAlpha;
    g.globalAlpha = Math.min(1, alpha*gain);
    var grad = g.createRadialGradient(x,y,0,x,y,r);
    grad.addColorStop(0,tint); grad.addColorStop(0.36,tint+'6e'); grad.addColorStop(1,tint+'00');
    g.fillStyle = grad; g.fillRect(x-r,y-r,r*2,r*2);
    g.globalAlpha = alpha;
  }
  function hollowCrystal(g,x,y,h,w,angle,pal) {
    g.save(); g.translate(x,y); g.rotate(angle);
    hollowPoly(g,[-w,0,-w*0.72,-h*0.74,0,-h,w*0.82,-h*0.77,w,0],pal[1]);
    hollowPoly(g,[-w*0.72,-h*0.74,0,-h,w*0.82,-h*0.77,w*0.18,-h*0.63],pal[2]);
    hollowPoly(g,[-w,0,-w*0.72,-h*0.74,w*0.18,-h*0.63,0,0],pal[2]+'6a');
    hollowPoly(g,[0,0,w*0.18,-h*0.63,w*0.82,-h*0.77],pal[0]+'9d');
    hollowLine(g,-w*0.72,-h*0.74,0,-h,'#f1ffff',0.94);
    hollowLine(g,w*0.18,-h*0.63,0,-h*0.17,pal[2]+'94',0.8);
    g.restore();
  }

  function hollowArc(g,x,y,r,start,end,tint,width) {
    g.beginPath(); g.arc(x,y,r,start,end); g.lineWidth=width; g.strokeStyle=tint; g.stroke();
  }
  function hollowWillow(g,s,random) {
    // An old tree leans over the spring. The thinner, unsupported roots
    // vanish into the pool and the luminous beard moves in the rig's wake.
    var pal=s.pal;
    g.translate(-4*TILE,0);
    hollowGlow(g,-5,-129,140,'#40ffbc',0.56);
    for (var row=0;row<2;row++) {
      for (var leaf=0;leaf<160;leaf++) {
        var u=random()*2-1, x=u*110, y=-145+44*u*u+random()*28-row*17;
        var h=3+random()*17, w=1+random()*4;
        var color=row ? (leaf%3?'#0a4544':'#136d5e') : '#08363995';
        hollowPoly(g,[x-w,y,x+4*u,y-h,x+w,y,x+3*u,y+h*0.52],color);
        if (leaf%5===0) hollowLine(g,x-w,y,x+4*u,y-h,pal[2]+'88',0.88);
      }
    }
    g.lineCap='round';
    // Repeated tapering contours reveal twisted grain in the trunk.
    for (var side=-1;side<=1;side+=2) {
      for (var branch=0;branch<4;branch++) {
        var reach=(39+branch*21)*side, high=155-branch*13;
        for (var band=0;band<3;band++) {
          g.beginPath(); g.moveTo(9*side-6,3);
          g.bezierCurveTo(22,-49,-39,-61,6*side-5,-96);
          g.quadraticCurveTo(11*side,-130,reach,-high+band*2);
          g.strokeStyle=['#071e2c','#0c4045','#137060'][band];
          g.lineWidth=[17,10,4][band]-branch;
          g.stroke();
        }
      }
      for (var root=0;root<6;root++) {
        var bx=side*(31+root*10);
        g.beginPath(); g.moveTo(side*5-9,-79);
        g.bezierCurveTo(side*20+29,-13,bx*0.63,-25,bx,7+7*random());
        g.lineWidth=10-root; g.strokeStyle='#061d29'; g.stroke();
        g.strokeStyle='#176461'; g.lineWidth=1.2; g.stroke();
      }
    }
    for (var vein=0;vein<10;vein++) {
      g.beginPath(); g.moveTo(-25+vein*5,3);
      g.bezierCurveTo(31-vein,-17,-37+vein*3,-64,vein*4-22,-102);
      g.lineWidth=0.68+random()*1.4; g.strokeStyle=vein%3?'#135354':'#248479'; g.stroke();
    }
    for (var i=0;i<72;i++) {
      var angle=random()*6.28, radius=Math.sqrt(random());
      var lx=Math.cos(angle)*95*radius, ly=-153+Math.sin(angle)*18*radius+lx*lx*0.003;
      hollowDisk(g,lx,ly,3+random()*6,i%4?'#0b5354':'#1b7967');
      hollowLine(g,lx-2,ly-3,lx+2,ly-4,pal[2]+'b0',0.95);
    }
  }
  function hollowLandmarks(g,s,mid,bottom) {
    var pal=s.pal, random=hollowSeed(hollowMapSeed^s.c);
    g.save(); g.translate(mid,bottom);
    if (s.index===0) hollowWillow(g,s,random);
    if (s.index===1) {
      g.translate(32,0);
      // The bell hangs in a drowned stone belfry. Continue the arches past
      // the platform to dissolve their bases along the waterline.
      for (var i=-1;i<=1;i++) {
        g.save(); g.translate(i*178,Math.abs(i)*50);
        for (var j=0;j<3;j++) {
          var w=76+j*6;
          g.strokeStyle=['#0f1c39','#26395a','#0a1530'][j];
          g.lineWidth=9;
          g.beginPath(); g.moveTo(-w,7); g.lineTo(-w,-116);
          g.arc(0,-116,w,Math.PI,Math.PI*2); g.lineTo(w,7); g.stroke();
          hollowArc(g,0,-116,w-4,Math.PI,Math.PI*2,'#6cd2ef72',1.2);
        }
        for (var side=-1;side<=1;side+=2) {
          var px=side*82;
          for (var q=0;q<6;q++) {
            var y=-115+q*20;
            g.fillStyle='#091632';
            g.fillRect(px-13,y,26,18);
            hollowLine(g,px-side*12,y,px-side*12,y+18,pal[2]+'60',1.6);
          }
          for (var k=0;k<3;k++) {
            g.fillStyle=k===1?'#725842':'#2b2e40';
            g.fillRect(px-20+2*k,-120+k*5,40-k*4,5);
          }
        }
        g.restore();
      }
      hollowGlow(g,-3,-134,134,pal[2],0.37);
    }
    if (s.index===3) {
      g.translate(0,-bottom/2);
      // A rose window assembled from mirrored mineral shards. Leaded
      // outlines keep its pattern legible through water and jet exhaust.
      hollowDisk(g,0,0,109,'#061429cd');
      var palette=['#85eeea','#86acff','#d49bff','#ffaecc','#ffc090','#fff6b9'];
      for (var segment=0;segment<12;segment++) {
        var tint=palette[segment%6];
        g.rotate(Math.PI/6);
        hollowPoly(g,[0,-8,-20,-73,0,-98,20,-73],tint+'6d');
        hollowPoly(g,[0,-8,0,-65,20,-73,0,-98],tint+'90');
        hollowPoly(g,[0,-26,-10,-68,0,-86,10,-68],'#13254c');
        hollowPoly(g,[0,-45,-6,-68,0,-80,6,-68],tint);
        hollowDisk(g,0,-69,2.7,'#fffceb');
        hollowLine(g,-3,-14,-22,-78,tint,1.2);
        hollowLine(g,0,-98,-20,-73,'#a0eaff',1.2);
        hollowDisk(g,24,-90,5.7,tint+'a7');
        hollowDisk(g,24,-90,3.3,'#0a1833');
      }
      for (var ring=0;ring<3;ring++)
        hollowArc(g,0,0,98+ring*5,0,Math.PI*2,ring===1?'#243355':'#8cc9de',ring===1?4:1.3);
      hollowDisk(g,0,0,22,'#0d2031');
      hollowArc(g,0,0,21,0,Math.PI*2,'#d6f3ef',2);
      hollowDisk(g,0,0,16,'#9fdffd');
      hollowDisk(g,-3,-3,10,'#fff7e0');
      hollowGlow(g,0,0,100,'#d6f4ff',0.69);
    }
    if (s.index===4) {
      for (var cell=0;cell<135;cell++) {
        var hx=(cell%15-7)*39, hy=-245+Math.floor(cell/15)*42+(cell%2)*21;
        var r=6+random()*16;
        g.beginPath();
        for (var a=0;a<6;a++) g.lineTo(hx+r*Math.cos(a*Math.PI/3),hy+r*Math.sin(a*Math.PI/3));
        g.closePath();
        g.strokeStyle='#ef923251'; g.lineWidth=1.1; g.stroke();
        g.fillStyle=cell%6===0 ? '#ffc45740' : '#42102246'; g.fill();
        if (cell%5===0) hollowGlow(g,hx,hy,36,pal[3],0.34);
      }
    }
    if (s.index===2 || s.index===5) {
      g.translate(s.index===2 ? -68 : 44,-bottom*0.5);
      var radius=bottom*0.52;
      // Other shells cast off long ago in the rose quartz.
      if (s.index===2) for (var part=0;part<44;part++) {
        var p=part%2 ? -1 : 1;
        var ox=p*(70+212*random()), oy=bottom*0.5-random()*27;
        var size=6+random()*21;
        hollowPoly(g,[ox-size,oy+size,ox-size,oy-size*0.31,ox,oy-size,
          ox+size*0.9,oy-size*0.66,ox+size,oy+size],'#321f39');
        hollowLine(g,ox-size,oy-size*0.31,ox,oy-size,pal[2]+'91',1.25);
      }
      if (s.index===5) {
        hollowGlow(g,0,0,radius*2,pal[1],0.58);
        for (var ray=0;ray<54;ray++) {
          g.rotate(Math.PI/27);
          var length=radius*(1.18+random()*0.60);
          hollowPoly(g,[-11,-radius,0,-length,11,-radius],ray%3?'#140a31af':'#241440eb');
          hollowLine(g,-11,-radius,0,-length,pal[2]+'77',1.1);
          hollowDisk(g,0,-length,ray%6?1.1:3.2,pal[3]);
        }
      }
    }
    g.restore();
  }

  // Bake a soft, uneven edge into the artwork once. Sample in world units
  // so adjacent sheets agree and camera motion never moves the boundary.
  // The inset is zero at the transparent edge and one in the interior.
  function featherCaveArt(g,left,top,w,h,inset) {
    var mask=document.createElement('canvas');
    var cols=mask.width=Math.ceil(w/4), rows=mask.height=Math.ceil(h/4);
    var m=mask.getContext('2d'), pixels=m.createImageData(cols,rows);
    for (var j=0;j<rows;j++) {
      var y=top+(j+0.5)*h/rows;
      for (var i=0;i<cols;i++) {
        var x=left+(i+0.5)*w/cols, t=Math.min(1,inset(x,y));
        if (t<=0) continue;
        if (t<1) {
          var warp=0.09*Math.sin(x*0.047+y*0.031)+0.05*Math.cos(y*0.081-x*0.064)
            +0.03*Math.sin(x*0.15+y*0.11);
          t+=warp*4*t*(1-t);
        }
        pixels.data[(j*cols+i)*4+3]=255*t*t*(3-2*t);
      }
    }
    m.putImageData(pixels,0,0);
    g.save();
    g.setTransform(1,0,0,1,0,0);
    g.globalAlpha=1;
    g.globalCompositeOperation='destination-in';
    g.drawImage(mask,0,0,g.canvas.width,g.canvas.height);
    g.restore();
  }

  // Distance to the union of the original columns, including recessed
  // pools and overhangs. A neighbouring ledge can soften a corner without
  // leaving a stripe at the join. Live terrain still covers the whole pass.
  var HOLLOW_PAD=2*TILE;
  function hollowWallInset(s,x,y) {
    var d2=HOLLOW_PAD*HOLLOW_PAD;
    var first=Math.max(0,Math.floor((x-HOLLOW_PAD)/TILE));
    var last=Math.min(s.top.length-1,Math.floor((x+HOLLOW_PAD)/TILE));
    for (var k=first;k<=last;k++) {
      var dx=Math.max(0,k*TILE-x,x-(k+1)*TILE);
      var dy=Math.max(0,(s.top[k]-s.crown)*TILE-y,y-(s.bottom[k]-s.crown)*TILE);
      d2=Math.min(d2,dx*dx+dy*dy);
      if (!d2) return 1;
    }
    return 1-Math.sqrt(d2)/HOLLOW_PAD;
  }

  // Cache the deep rock, dust, shafts of light, and mineral shelves once
  // per site. No canvas is allocated until the miner opens a way in.
  function hollowBackdrop(s) {
    var tex = document.createElement('canvas'), w = (s.w*2+1)*TILE, h = (s.bed-s.crown)*TILE;
    var pad=HOLLOW_PAD;
    tex.width = (w+2*pad)*2; tex.height = (h+2*pad)*2;
    var g = tex.getContext('2d');
    g.setTransform(2,0,0,2,pad*2,pad*2);
    var seed = hollowSeed(7303+s.index*99);
    var pal = s.pal, solid = '#071222', bottom = (s.base-s.crown)*TILE;
    var mid = w*0.5, z = bottom*0.54;
    var bg = g.createLinearGradient(0,0,0,h);
    bg.addColorStop(0,solid); bg.addColorStop(0.48,pal[0]); bg.addColorStop(0.70,pal[1]); bg.addColorStop(1,solid);
    g.fillStyle = bg; g.fillRect(-pad,-pad,w+2*pad,h+2*pad);
    hollowGlow(g,mid,z,w*0.43,pal[1],0.98);
    hollowGlow(g,mid-12,bottom*0.81,bottom*0.83,pal[2],0.38);
    // Layered stone needles, with angled facets that catch the spring's light.
    for (var row = 0; row < 3; row++) {
      var y0 = bottom*(0.75 + row*0.16), x = -pad;
      while (x < w+pad) {
        var extent = Math.min(1,Math.abs(x-mid)/mid);
        var rise = (0.06+Math.pow(extent,2)*0.66) * bottom;
        var ht = rise + (0.13 + seed()*0.24)*bottom;
        var span = (8 + row*6)*(0.7+seed()*1.5);
        var ax = x + span * (seed()*0.62+0.54);
        var ay = y0 - ht;
        g.globalAlpha = [0.2,0.34,0.76][row];
        var foot=h+pad;
        hollowPoly(g,[x,foot,x,ay+ht*0.3,ax,ay,ax+span*0.15,ay+ht*0.36,x+span*1.4,foot],pal[0]);
        hollowPoly(g,[ax,ay,ax+span*0.15,ay+ht*0.36,x+span*1.4,foot,ax+1,foot],solid);
        hollowLine(g,x,ay+ht*0.3,ax,ay,pal[2]+'72',0.8);
        x += span*0.65;
      }
      g.globalAlpha = 1;
    }
    // Broken light shafts have a common angle. Fade them toward the ground.
    var lit = g.createLinearGradient(0,0,0,bottom);
    lit.addColorStop(0,pal[2]+'00'); lit.addColorStop(0.38,pal[2]+'26'); lit.addColorStop(1,pal[2]+'00');
    for (var beam = 0; beam < 23; beam++) {
      var bx = mid+(seed()-0.5)*w*0.75, bw = 1+seed()*seed()*30;
      hollowPoly(g,[bx,0,bx+bw,0,bx+bw+40,bottom,bx+30,bottom],lit);
    }
    if (s.index === 0 || s.index === 3) {
      // Receding arches cut into the back wall, a suggestion of older workings.
      for (var side = -2; side <= 2; side++) {
        var ax0 = mid + side*50;
        g.lineWidth = 4; g.strokeStyle = pal[0]+'6d';
        g.beginPath(); g.moveTo(ax0-18,bottom); g.lineTo(ax0-18,bottom-40);
        g.arc(ax0,bottom-40,18,Math.PI,2*Math.PI);
        g.lineTo(ax0+18,bottom); g.stroke();
        g.fillStyle=pal[0]+'83'; g.fillRect(ax0-22,bottom-42,8,3); g.fillRect(ax0+14,bottom-42,8,3);
        hollowGlow(g,ax0,bottom-51,13,pal[3],0.34);
        hollowDisk(g,ax0,bottom-51,1.3,pal[3]);
      }
    }
    hollowLandmarks(g,s,mid,bottom);
    // Distinctive mineral beds and a luminous rim. Keep the point of contact
    // readable for the excavator. Foreground crystals depend on live support.
    for (var tier = 0; tier < 2; tier++) {
      for (var c = 0; c < s.top.length; c++) {
        var py = ((tier ? s.bottom[c] : s.top[c])-s.crown)*TILE;
        var sx = c*TILE;
        var dir = tier ? -1 : 1;
        var edge = Math.abs(sx-mid+16)/mid;
        var count = 4+Math.floor(seed()*3);
        for (var tip = 0; tip < count; tip++) {
          var height = (5+seed()*(tier?20:32))*(0.47+edge*edge);
          var width = (5 + seed()*12);
          var cy = py+height*dir, cx = sx+seed()*32;
          var root=py-dir*(12+width*1.7);
          hollowPoly(g,[cx-width,py,cx-width*0.24,root,cx+width,py,cx+width*0.52,cy-height*dir*0.27,cx,cy],pal[0]);
          hollowPoly(g,[cx-width,py,cx-width*0.24,root,cx,cy],solid);
          if (seed()>0.54) hollowLine(g,cx,cy,cx+width*0.52,cy-height*dir*0.27,pal[2]+'62',0.84);
        }
      }
    }
    for (var dust = 0; dust < 1600; dust++) {
      g.fillStyle = seed() < 0.25 ? '#dfecf716' : '#0b0d1922';
      g.fillRect(seed()*(w+2*pad)-pad,seed()*(h+2*pad)-pad,1+seed()*2,1);
    }
    for (var i = 0; i < 8; i++) {
      var xp = seed()*w, yp = Math.floor(seed()*4);
      if (i%2) yp = bottom-yp;
      hollowGlow(g,xp,yp,22+seed()*55,pal[2],0.17);
    }
    featherCaveArt(g,-pad,-pad,w+2*pad,h+2*pad,function(x,y) {
      return hollowWallInset(s,x,y);
    });
    return tex;
  }

  // Each age left a different structure behind. When the bell's chamber
  // stirs the assembly swings, right down to the lip and suspended tongue.
  function hollowBell(g,s,x,y,z) {
    g.save(); g.translate(x,y); g.rotate(s.swing); g.scale(z,z);
    var brass = g.createLinearGradient(-45,0,45,0);
    brass.addColorStop(0,'#392431'); brass.addColorStop(0.26,'#769484');
    brass.addColorStop(0.39,'#b4844d'); brass.addColorStop(0.64,'#563039');
    brass.addColorStop(0.9,'#333040'); brass.addColorStop(1,'#204663');
    for (var k=-1;k<=1;k+=2) {
      hollowLine(g,k*32,-8,k*21,53,'#101620',5);
      for(var j=0;j<7;j++) hollowLine(g,k*(31-1.38*j),9*j,k*(33-1.38*j),9*j+2,'#c99a5e',1.1);
    }
    hollowPoly(g,[-27,41,27,41,28,56,37,83,47,99,47,107,-47,107,-47,99,-37,83,-28,56],brass);
    g.fillStyle='#1c2d3c';g.fillRect(-30,36,60,8);g.fillRect(-49,99,98,7);
    hollowLine(g,-47,99,47,99,'#e4b06b',2);
    hollowLine(g,-47,104,47,104,'#dce4ac',1);
    hollowPoly(g,[8,49,0,68,9,79,-5,105,1,105,12,78,4,67],'#11283b');
    // Patina, beaten metal rims, and the builders’ eye.
    hollowLine(g,-28,56,27,56,'#312335',3.3);
    hollowLine(g,-28,55,27,55,'#f5d78f',1.4);
    for (var i=-4; i<=4;i++) {
      hollowDisk(g,i*9,91,1.7,'#34202a');
      hollowDisk(g,i*9-0.4,90.5,0.95,'#f1cc78');
    }
    hollowDisk(g,-11,72,9,'#422c38');
    hollowDisk(g,-11,72,7.5,'#c79b5e');
    hollowDisk(g,-11,72,6,'#24435b');
    hollowDisk(g,-12,72,3.5,'#efcf8c');
    g.translate(0,105); g.rotate(-s.swing*1.5); g.translate(0,-105);
    hollowLine(g,0,105,0,120,'#181f2c',4);
    hollowDisk(g,0,121,6,'#aa7947');
    hollowGlow(g,0,121,22,s.pal[3],0.36+s.awake*0.38);
    if (s.chime && hollowTime-s.chime<0.85) {
      var progress=(hollowTime-s.chime)/0.85;
      g.globalAlpha=0.67*(1-progress);g.lineWidth=1.15;g.strokeStyle=s.pal[3];
      g.beginPath();g.arc(0,121,8+progress*68,0,Math.PI*2);g.stroke();
    }
    g.restore();
  }

  function hollowFossil(s,live) {
    // The fossil uses the same irregular fitted geometry as the visitors.
    // At the first molt the seam is empty, its outer plates sliding apart.
    var t=document.createElement('canvas'); t.width=t.height=384;
    var g=t.getContext('2d'), seed=hollowSeed(404), pal=s.pal;
    g.translate(192,192); g.scale(2.5,2.5);
    var plates=skySlimeCrustPlates({seed:0.3796});
    if (live) hollowDisk(g,0,0,59,'#221838');
    for (var i=0;i<plates.length;i++) {
      var plate=plates[i], pt=plate.points;
      var norm=Math.hypot(plate.x,plate.y);
      if (!live && (norm<23 || (plate.x<-22 && plate.y>5))) continue;
      g.save();
      var amount=live?0:Math.max(0,7*(seed()-0.22))/norm;
      g.translate(plate.x*amount,plate.y*amount);
      g.beginPath();
      for (var q=0;q<pt.length;q++) g.lineTo(pt[q].x,pt[q].y);
      g.closePath();
      var edge=plate.tone-2, gradient=g.createLinearGradient(plate.x-9,plate.y-13,plate.x+10,plate.y+12);
      gradient.addColorStop(0,['#7c6987','#70557c','#806272'][edge]);
      gradient.addColorStop(0.31,['#5b4b73','#543c67','#67415e'][edge]);
      gradient.addColorStop(1,'#24162d');
      g.fillStyle=gradient;g.fill();
      g.strokeStyle=pal[0];g.lineWidth=1.2;g.stroke();
      g.clip();
      for (q=0;q<pt.length;q++) {
        var a=pt[q], b=pt[(q+1)%pt.length];
        if (Math.max(a.y,b.y)<plate.y+5) hollowLine(g,a.x+0.7,a.y+0.7,b.x+0.7,b.y+0.7,pal[2]+'9a',0.9);
      }
      for (q=0;q<18;q++) {
        var x=plate.x+seed()*30-15, y=plate.y+seed()*29-14;
        g.fillStyle=seed()>0.5?'#130f2342':'#dac4ff21';
        g.fillRect(x,y,1.2+seed()*2,0.65);
      }
      g.restore();
    }
    for(var f=0;f<23;f++) {
      var theta=f*2.38, age=0.8+seed()*0.2;
      if (!live && Math.sin(theta)>0.04 && Math.cos(theta)<0) continue;
      var rx=Math.cos(theta)*age*60, ry=Math.sin(theta)*age*60;
      if (Math.sin(theta)<0.2 && f%2) hollowCrystal(g,rx,ry,4+seed()*11,2+seed()*2,theta+Math.PI/2,pal);
      else hollowDisk(g,rx,ry,0.4+seed()*1.3,pal[2]+'99');
    }
    var shade=g.createRadialGradient(-16,-22,5,0,0,66);
    shade.addColorStop(0,pal[2]+'26');shade.addColorStop(0.62,pal[0]+'04');shade.addColorStop(1,'#170e2680');
    hollowDisk(g,0,0,59,shade);
    if (!live) {
      hollowDisk(g,-3,-3,24,pal[0]);
      hollowDisk(g,-4,-4,21,'#120c21');
      hollowGlow(g,-3,5,20,pal[1],0.36);
      for (var q=0;q<5;q++) hollowCrystal(g,seed()*19-14,16,4+seed()*9,3,seed()-0.4,pal);
    }
    return t;
  }
  function hollowShell(g,s,x,y,r) {
    var pal=s.pal, live=s.index===5;
    if (!s.fossil) s.fossil=hollowFossil(s,live);
    g.save(); g.translate(x,y);
    var size=r*1.28;
    var breath=Math.sin(hollowTime*1.1+s.awake*0.8);
    hollowGlow(g,0,0,r*1.3,pal[2],0.42+0.13*breath);
    if (live) {
      g.scale(1+0.019*breath,1-0.019*breath);
      var t=hollowTime*0.12;
      for (var arc=0;arc<6;arc++) {
        var angle=t+arc*Math.PI/3;
        hollowArc(g,0,0,r*1.14,angle,angle+0.91,pal[3]+'97',1.4);
        hollowDisk(g,r*1.14*Math.cos(angle),r*1.14*Math.sin(angle),2.4,pal[3]);
      }
    }
    g.drawImage(s.fossil,-size,-size,size*2,size*2);
    var blink=Math.max(0,1-Math.abs(5.15-((hollowTime+0.35)%7.15))*8);
    var look=Math.atan2(player.y+PLAYER_H/2-y,player.x+PLAYER_W/2-x);
    if (live) {
      g.translate(-r*0.055,-r*0.08);
      g.scale(1,0.024+s.awake*(1-blink)*0.98);
      hollowGlow(g,0,0,r*0.81,pal[3],0.43);
      hollowDisk(g,0,1,r*0.424,'#170e26');
      var eye=g.createRadialGradient(-9,-9,r*0.1,0,0,r*0.40);
      eye.addColorStop(0,'#fffde1');eye.addColorStop(0.7,'#d7f5ef');eye.addColorStop(1,'#77bdbb');
      hollowDisk(g,0,0,r*0.40,eye);
      g.translate(r*0.16*Math.cos(look),r*0.16*Math.sin(look));
      hollowDisk(g,0,0,r*0.21,'#312548');
      hollowDisk(g,0,0,r*0.193,'#5d48a7');
      hollowDisk(g,0,0,r*0.132,'#0e1023');
      hollowDisk(g,-7,-8,r*0.044,'#f3ffff');
      hollowDisk(g,8,9,r*0.022,'#b9ffed');
    } else if (!s.touched) {
      // A single soft resident still curled up in the old shell.
      g.translate(-5,-6+breath*4);
      hollowGlow(g,0,0,41,pal[2],0.62);
      hollowDisk(g,0,0,20+breath,'#a65a81');
      hollowDisk(g,0,1,17+breath,'#f68dac');
      hollowArc(g,0,0,15,3.77,4.87,'#ffcecf',1.8);
      g.translate(3*Math.cos(look),3*Math.sin(look));
      g.scale(1,1-blink*0.96);
      hollowDisk(g,0,0,8.4,'#fff9e4');
      hollowDisk(g,1.9*Math.cos(look),1.9*Math.sin(look),4.4,'#291934');
      hollowDisk(g,-1,-2,1.4,'#ffffff');
    } else if (s.ring>0) {
      g.globalAlpha=s.ring/1.2;
      hollowGlow(g,0,0,70,pal[2],0.6);
      for (var star=0;star<14;star++) {
        var spin=star*2.4, extent=22+(1.2-s.ring)*(26+star*3);
        hollowDisk(g,Math.cos(spin)*extent,Math.sin(spin)*extent,2.1,pal[3]);
      }
    }
    g.restore();
  }

  function hollowPendants(g,s) {
    var orchard=s.index===4, pal=s.pal;
    for (var j=0;j<s.shoots.length;j++) {
      var b=s.shoots[j], x=b.tipX, y=b.tipY;
      var twinkle=0.5+0.5*Math.sin(hollowTime*1.9+b.phase);
      var tint=orchard ? pal[3] : (j%3?'#ffc05d':'#d8ff96');
      var k=orchard ? 0.83+0.37*twinkle : 0.39+twinkle*0.18;
      var px=b.x-b.dx*0.23, py=(b.y+y)*0.5;
      g.beginPath(); g.moveTo(b.x,b.y); g.quadraticCurveTo(px,py,x,y);
      g.strokeStyle=orchard?'#260f1a':'#05302a'; g.lineWidth=orchard?3.2:1.9; g.stroke();
      g.strokeStyle=pal[2]+'92'; g.lineWidth=0.84; g.stroke();
      for (var leaf=0;leaf<5;leaf++) {
        var q=(leaf+1)/6, m=1-q;
        var ax=m*m*b.x+2*q*m*px+q*q*x;
        var ay=m*m*b.y+2*q*m*py+q*q*y;
        var len=(leaf%2?-1:1)*(orchard?10:6);
        hollowPoly(g,[ax,ay,ax+len,ay+7,ax+len*0.31,ay+6],leaf%2?pal[1]:pal[2]+'ac');
      }
      g.save(); g.translate(x,y); g.scale(k,k);
      g.rotate(-Math.atan2(b.dx,b.len)*1.35);
      if (!orchard || b.head) {
        var high=0.25+0.24*twinkle+Math.min(0.34,Math.abs(b.v)*0.005);
        if (!orchard && b.ripe) {
          high*=b.head?1.8:0.51;
          tint=b.head?'#d2ffeb':'#78dbbb';
        }
        hollowGlow(g,0,0,40,tint,high);
        hollowGlow(g,0,0,23,tint,high*1.12);
        hollowPoly(g,[-9,-6,-2,-13,6,-10,10,0,5,10,0,15,-7,8,-10,0],'#dd7833');
        hollowPoly(g,[-7,-4,-4,-9,3,-8,7,-1,4,9,0,14,-7,5],tint);
        hollowPoly(g,[-6,0,-3,-8,1,-8,-1,7],'#fff9cf');
        hollowDisk(g,0,16,1.8,'#fff198');
      } else {
        hollowPoly(g,[-7,-6,0,-11,6,-7,2,6,-3,10,-4,4],'#6f392b');
        hollowLine(g,-3,-5,-2,7,pal[2]+'bb',1);
      }
      hollowPoly(g,[-11,-6,-5,-13,0,-14,8,-12,11,-7,0,-9],pal[0]);
      hollowLine(g,-6,-12,4,-12,'#ffe3a6',1.2);
      g.restore();
    }
  }

  function hollowPrisms(g,s,cx,y0,ht) {
    var rainbow=['#85eeea','#86acff','#d49bff','#ffaecc','#ffc090','#fff6b9'];
    var cy=y0+ht/2;
    if (s.pulse>0) {
      var f=(1.9-s.pulse)/1.9;
      hollowGlow(g,cx,cy,166,'#fff8bf',Math.min(1,s.pulse)*0.7);
      g.save();
      g.translate(cx,cy);
      g.globalAlpha=Math.sin(f*Math.PI)*0.49;
      for (var k=0;k<24;k++) {
        g.rotate(Math.PI/12);
        var reach=(0.04+f*1.7)*240, spread=4+f*22;
        hollowPoly(g,[0,0,-spread,-reach,spread,-reach],rainbow[k%6]+'88');
        hollowArc(g,0,0,reach,4.58,4.84,rainbow[k%6],2.7);
      }
      g.restore();
    }
    for (var i=-7;i<=7;i++) {
      if (Math.abs(i)<=1) continue;
      var n=Math.abs(Math.sin(2.41*i));
      var h=(28+Math.pow(n,2)*121)*Math.min(1,Math.abs(i)*0.34), sway=Math.sin(i*1.23)*0.34;
      var px=cx+i*46, py=y0+ht+4;
      var tx=px+Math.sin(sway)*h, ty=py-Math.cos(sway)*h;
      // Keep the lit tips in place and root the inner prisms in the basin.
      var bed=s.bottom[s.w+Math.round(i*46/TILE)];
      if (bed>s.base) {
        py+=(bed-s.base)*TILE;
        h=Math.hypot(tx-px,py-ty);
        sway=Math.atan2(tx-px,py-ty);
      }
      var excitation=s.pulse>0 ? Math.max(0,1-Math.abs((1.9-s.pulse)*212-Math.hypot(cx-tx,cy-ty))/97) : 0;
      var color=s.pulse && excitation ? rainbow[(i+7)%6] : s.pal[2];
      var pal=[s.pal[0],s.pal[1],color];
      g.globalAlpha=0.58;
      hollowCrystal(g,px-7,py,h*0.76,11,sway-0.22,pal);
      g.globalAlpha=0.78;
      hollowCrystal(g,px,py,h,9+n*8,sway,pal);
      g.globalAlpha=1;
      hollowCrystal(g,px+2,py,h*0.44,7,sway+0.47,pal);
      // The bed may be drilled out. Seat each cluster in a faceted root.
      var foot=py+12+n*14, ridge=px+Math.sin(i*5.67)*8;
      var lip=py-7+Math.cos(i*4.48)*5;
      hollowPoly(g,[px-23,py-1,px-12,lip,ridge,py-4,px+15,py-8,
        px+20,py+3,px+9,foot-6,ridge-6,foot,px-18,py+9],pal[0]);
      hollowPoly(g,[px-23,py-1,px-12,lip,ridge,py-4,ridge-8,py+6],pal[1]);
      hollowPoly(g,[ridge,py-4,px+15,py-8,px+20,py+3,ridge+3,py+7],pal[1]+'99');
      hollowGlow(g,tx,ty,28+38*excitation,color,0.42+0.42*excitation);
    }
  }

  function hollowsBackground() {
    for (var i=0;i<hollowsSites.length;i++) {
      var s=hollowsSites[i];
      if (!s.open || !hollowVisible(s,HOLLOW_PAD)) continue;
      if (!s.wall) s.wall=hollowBackdrop(s);
      var x0=(s.c-s.w)*TILE, y0=s.crown*TILE;
      var cx=s.entryX, cy=(s.crown+s.base)*TILE*0.5, ht=(s.base-s.crown)*TILE;
      ctx.save();
      ctx.drawImage(s.wall,x0-HOLLOW_PAD,y0-HOLLOW_PAD,s.wall.width/2,s.wall.height/2);
      if (i===0 || i===4) hollowPendants(ctx,s);
      if (i===1) hollowBell(ctx,s,cx+32,y0,1.4);
      if (i===2 || i===5) hollowShell(ctx,s,cx+(i===2?-68:44),cy,ht*0.43);
      if (i===3) hollowPrisms(ctx,s,cx,y0,ht);
      for (var j=0;j<51;j++) {
        var t=hollowTime*0.24+j*1.87;
        var v=(Math.sin(j*13.58+1)*0.41+0.5);
        var fx=cx+Math.sin(j*2.1)*(s.w-1)*TILE+Math.sin(t)*18;
        var fy=y0+(0.1+v*0.82)*ht+Math.cos(t*2)*9;
        var wake=Math.max(0,1-Math.hypot(player.x-fx,player.y-fy)/100);
        ctx.globalAlpha=0.18+Math.abs(Math.sin(t))*0.63;
        ctx.fillStyle=j%4 ? s.pal[2] : '#e2fcf6';
        ctx.fillRect(fx+wake*12*Math.cos(j+t),fy+wake*12*Math.sin(j+t),j%5===0?2:1,1);
      }
      ctx.restore();
    }
  }

  // A cut across the same strata shows a low, weathered ledge in
  // the chamber. Vary the lip with the bed, leaving the pearl clear.
  function hollowOutcrop(g,s,x,y,z) {
    var p=hollowLodes[s.index], grain=0.5+0.49*Math.sin(1.27*x+s.index);
    var h=4.5+grain*5, w=12+grain*6;
    g.save();g.translate(x,y+1.5);g.scale(z,z);
    hollowPoly(g,[-w,0,-w+3,-h*0.63,-1,-h,6,-h+1,w,-1,9,2,-3,1],p[0]);
    hollowPoly(g,[-w+2,-1,-w+3,-h*0.63,-1,-h,6,-h+1,9,-h+3,-5,-h*0.51],p[1]);
    hollowPoly(g,[-w+3,-h*0.63,-1,-h,6,-h+1,2,-h+2,-6,-h*0.64],p[3]+'b8');
    hollowSeam(g,s,-2,-h*0.41,-0.17,w*1.44,0.8,grain,0.13);
    g.restore();
  }

  // Rock shadow, matrix, mineral, tarnish, exposed lip, glint. The first
  // two trails are near the surface, where copper and slate get weathered.
  var hollowLodes = [
    ['#321e17','#784529','#bc7443','#699680','#edaf64','#d1ebc4'],
    ['#242128','#434246','#53717d','#718e99','#acbebb','#c8edee'],
    ['#281e22','#574444','#97564a','#c37d73','#dc9b84','#ffcfb9'],
    ['#172432','#384860','#588e93','#aa8fac','#a6cfce','#fff1be'],
    ['#321e18','#814021','#c6752f','#db8938','#fcc25b','#ffebac'],
    ['#221e35','#443d64','#836daa','#9b8fbf','#c8b9ea','#efe2ff']
  ];

  function hollowSeamBand(g,ridge,top,bottom,color) {
    g.beginPath();
    for (var j=0;j<ridge.length;j++) {
      var a=ridge[j];
      g.lineTo(a.x,a.y+top*a.w);
    }
    for (j=ridge.length-1;j>=0;j--) {
      a=ridge[j];g.lineTo(a.x,a.y+bottom*a.w);
    }
    g.closePath();g.fillStyle=color;g.fill();
  }

  // Broken mineral bands follow a narrow fault in the host. Both ends
  // come back to the same line so adjacent lengths can follow a bend.
  // Paint the exposed edges separately for a quiet travelling reflection.
  var hollowSeams = [];
  function hollowSeamSheet(index) {
    if (hollowSeams[index]) return hollowSeams[index];
    var sheet=document.createElement('canvas'), p=hollowLodes[index];
    sheet.width=96*12; sheet.height=96;
    // Local grain never consumes the random stream used for mine layouts.
    var g=sheet.getContext('2d'), rand=hollowSeed(72891+index*701);
    for (var v=0;v<12;v++) {
      var ridge=[], rough=0.34+rand()*0.63, width=0.82+rand()*0.34;
      var bend=(rand()-0.5)*2.6;
      for (var i=0;i<=10;i++) {
        var u=i/10, fall=Math.sin(u*Math.PI);
        ridge.push({x:i===0||i===10?i*2-10:i*2-10+rand()-0.5,
          y:fall*(bend+(rand()-0.5)*rough*2.18),
          w:0.25+fall*width*(0.64+rand()*1.16)});
      }
      g.setTransform(4,0,0,4,48+96*v,24);
      // Short split seams pinch out above and below the main bed.
      var split=v%2?-1:1;
      var cut=1+v%4, root=ridge[cut], end=ridge[cut+5];
      var lipY=Math.max(-5,Math.min(5,root.y+split*(2.1+rand()*1.38)));
      hollowPoly(g,[root.x-2,lipY,root.x+2,lipY-split*0.24,root.x+4,lipY-split*1.38,
        end.x,end.y,root.x+4.7,lipY-split*0.48,root.x+2,lipY+split*0.5],p[0]+'ae');
      hollowPoly(g,[root.x,lipY,root.x+4,lipY-split*0.96,end.x,end.y,
        root.x+4,lipY-split*0.38],p[3]+'cc');
      hollowSeamBand(g,ridge,-1.66,1.74,p[1]+'63');
      hollowSeamBand(g,ridge,-1.06,1.10,p[0]+'e0');
      hollowSeamBand(g,ridge,-0.62,0.84,p[1]);
      hollowSeamBand(g,ridge,-0.53,0.61,p[2]);
      for (i=1;i<10;i++) {
        var a=ridge[i-1], b=ridge[i], c=ridge[i+1];
        var x=b.x, y=b.y, w=b.w;
        // Staining on one bank. The duller grains scatter into the rock.
        var side=rand()<0.5?1:-1;
        for (var k=0;k<3;k++) {
          var fx=x+rand()*2-1, fy=y+side*w*(1.12+rand()*1.28);
          var size=0.35+rand()*0.97;
          fy=Math.max(-5.2,Math.min(5.2,fy));
          g.fillStyle=k===0?p[3]+'b8':k===1?p[0]+'80':p[2]+'b0';
          g.fillRect(fx-size*0.63,fy-size*0.41,size*1.26,size*0.82);
        }
        if (rand()<(index===0?0.49:0.62)) hollowPoly(g,[a.x,a.y,x-0.2,y-w*0.85,
          x+1.2,y-w*0.65,c.x,c.y,x,y+w*0.5],p[3]);
        if (rand()<0.61) hollowPoly(g,[a.x,a.y-a.w*0.22,x,y-w*0.53,
          x+0.8,y-w*0.19,x-0.4,y+w*0.13],p[4]);
        if (rand()<0.55) {
          g.fillStyle=p[0]+'aa';
          g.fillRect(x,y+w*0.21,0.45+rand(),w*0.62);
        }
        if (i===3+v%5) {
          var ey=y+side*w*0.85;
          hollowPoly(g,[x-2,y,x-1.4,ey,x+0.2,ey+side*1.08,x+1.7,ey,x+2,y],p[0]);
          hollowPoly(g,[x-2,y,x-1.1,ey,x+0.1,ey+side*0.63,x+1.3,ey,x+2,y],p[3]);
          hollowPoly(g,[x-1.4,y,x-0.8,ey,x+0.15,ey+side*0.24,x+0.8,y],p[5]+'a8');
        }
        if (i===6 || rand()<0.28) {
          var lip=y-w*0.27;
          // Shallow copper only reflects along the edge. The buried
          // glass and deeper minerals also carry a little light.
          if (index>=3) hollowGlow(g,x,lip+12,3.5,p[4],0.56);
          hollowPoly(g,[a.x,a.y+12,x-0.5,lip+11.42,x+1.68,lip+11.94,x,lip+12.58],p[5]);
        }
      }
    }
    hollowSeams[index]=sheet;
    return sheet;
  }

  function hollowSeam(g,s,x,y,angle,length,thickness,grain,pulse) {
    var sheet=hollowSeamSheet(s.index), u=Math.floor(grain*12)*96;
    if (window.SluiceOptions && window.SluiceOptions.lowFlash) pulse=0.18;
    g.save();g.translate(x,y);g.rotate(angle);g.scale(length/20,thickness*Math.min(1,0.35+length/25));
    g.drawImage(sheet,u,0,96,48,-12,-6,24,12);
    g.globalAlpha*=0.08+pulse*(s.index<2?0.72:0.92);
    g.drawImage(sheet,u,48,96,48,-12,-6,24,12);
    g.restore();
  }

  // The trace positions and phases belong to the saved mine. Join only
  // consecutive exposed faces, never through a crosscut or across ore.
  function hollowVein(g,s) {
    if (!lightArr || cam.y+screenH<s.traceTop*TILE || cam.y>(s.base+9)*TILE) return;
    var prev=null, lastX, lastY, lastOre, linked=false;
    g.save();
    if (s.found) g.globalAlpha*=0.43;
    // One empty sample at the end flushes a final isolated mark.
    for (var j=0;j<=s.glints.length;j++) {
      var v=s.glints[j];
      if (v && (v.x<cam.x-32 || v.x>cam.x+screenW+32 || v.y<cam.y-32 ||
          v.y>cam.y+screenH+32 || !hollowExposed(v))) v=null;
      if (!v && !prev) continue;
      var join=false;
      if (v) {
        var cx=(v.c+0.5)*TILE, cy=(v.r+0.5)*TILE;
        var type=tileAt(v.r,v.c).type, ore=type!=='stone' && type!=='dirt';
        var x=cx+Math.min(10,Math.max(-10,v.x-cx));
        var y=ore?cy+(v.y>cy?11:-11):cy+Math.min(10,Math.max(-10,v.y-cy));
        // Skip duplicate samples from a tight bend or one ore deposit.
        if (prev && v.strength>prev.strength && v.r===prev.r && v.c===prev.c &&
            (ore || Math.hypot(x-lastX,y-lastY)<5)) continue;
        // Each new branch resets strength. Skip diagonal corners.
        join=prev && !ore && !lastOre && v.strength>prev.strength &&
          Math.abs(v.r-prev.r)+Math.abs(v.c-prev.c)<=1;
      }
      if (prev && (join || !linked)) {
        var grain=(prev.phase*13.47)%1;
        var pulse=Math.pow(0.5+0.5*Math.cos(prev.phase-hollowTime*2.6),5);
        var w=(0.84+prev.strength*0.44)*(0.98+s.index*0.032);
        if (join) {
          var dx=x-lastX, dy=y-lastY, d=Math.hypot(dx,dy);
          hollowSeam(g,s,lastX+dx/2,lastY+dy/2,Math.atan2(dy,dx),d+1.8,w,grain,pulse);
        } else {
          // A single exposed sample fits inside its surviving tile.
          // On ore only the rim catches light, leaving the centre clear.
          var angle=lastOre?-0.16:Math.atan2((s.crown+1)*TILE-lastY,s.entryX-lastX);
          var px=(prev.c+0.5)*TILE, py=(prev.r+0.5)*TILE;
          hollowSeam(g,s,px+(lastX-px)*0.70,lastOre?lastY:py+(lastY-py)*0.70,
            angle+(grain-0.5)*0.52,lastOre?11:16,lastOre?w*0.79:w,grain,pulse);
        }
      }
      linked=join;prev=v;
      if (v) { lastX=x; lastY=y; lastOre=ore; }
    }
    g.restore();
  }

  function hollowSeamLight(g,s) {
    if (s.found || s.open || !lightArr) return;
    var x=player.x+PLAYER_W/2, y=player.y+PLAYER_H/2;
    var c=Math.floor(x/TILE), r=Math.floor(y/TILE);
    var k=Math.max(0,Math.min(2*s.w,c-s.c+s.w));
    var side=Math.abs(c-s.c)-s.w;
    var distance=Math.max(1,s.top[k]-r,r-s.bottom[k],side);
    if (distance>9) return;
    var dx=s.entryX-x, dy=(s.crown+s.base)*TILE/2-y;
    var len=Math.max(1,Math.hypot(dx,dy));
    dx/=len;dy/=len;
    var gain=Math.sqrt((10-distance)/9);
    for (var a=-2;a<=2;a++) for (var b=-2;b<=2;b++) {
      var facing=a*dx+b*dy;
      if (facing<0.51 || a*a+b*b>5) continue;
      var tile=tileAt(r+b,c+a);
      if (!tile || !litRingHit(r+b,c+a,1)) continue;
      var px=(c+a+0.5)*TILE, py=(r+b+0.5)*TILE;
      var phase=Math.sin(px*0.231+py*0.136)*6, grain=(phase+6)*3.83%1;
      var tx=s.entryX-px, ty=(s.crown+s.base)*TILE/2-py;
      var pulse=Math.pow(0.5+0.5*Math.cos(Math.hypot(tx,ty)*0.071+hollowTime*2.6),4);
      var ore=tile.type!=='dirt' && tile.type!=='stone';
      var angle=ore?0:Math.atan2(ty,tx)+phase*0.11;
      var strength=Math.pow(Math.min(1,facing/Math.hypot(a,b)),4);
      g.save();g.globalAlpha*=0.36+0.64*gain*strength;
      hollowSeam(g,s,px+3*Math.cos(phase*7),py+(ore?(phase>0?10:-10):phase*0.54),
        angle,ore?12:12+grain*5+strength*7,ore?0.77:0.84+strength*0.35,grain,pulse);
      g.restore();
    }
  }

  function hollowPearl(g,s) {
    var x=s.px, y=s.py;
    if (s.found) {
      if (s.bloom<=0) return;
      // A short pulse marks the collection point. The
      // halo decays without obscuring the next drill target.
      var t=1-s.bloom/1.9, r=12+Math.sqrt(t)*72;
      g.save();g.globalAlpha=(1-t)*(1-t);
      hollowGlow(g,x,y,70,s.pal[3],0.8);
      g.lineWidth=1.3;g.strokeStyle=s.pal[3];g.beginPath();g.arc(x,y,r,0,Math.PI*2);g.stroke();
      for (var i=0;i<28;i++) {
        var a=2.4*i, reach=r*(0.42+0.53*Math.abs(Math.sin(i*43)));
        var px=x+Math.cos(a)*reach, py=y+Math.sin(a)*reach-t*38;
        hollowLine(g,px,py,px+Math.cos(a)*6*(1-t),py+Math.sin(a)*6*(1-t),i%3===0?'#fffde8':s.pal[3],1.6);
      }
      g.font='bold 12px Menlo, monospace';g.textAlign='center';
      g.lineWidth=3.5;g.strokeStyle='#201a28';g.fillStyle='#ffea98';
      var text='+$'+s.reward+(s.shell?'   +1 shell':'');
      g.strokeText(text,x,y-20-t*50);g.fillText(text,x,y-20-t*50);
      g.restore();
      return;
    }
    var h=hollowTime*1.63;
    hollowGlow(g,x,y,40+Math.sin(h)*5,s.pal[3],0.60);
    hollowGlow(g,x,y,25,'#fff6b2',0.51);
    g.strokeStyle='#ffe7a7';g.lineWidth=1.1;
    g.beginPath();g.arc(x,y,13.4,h,h+1.82);g.stroke();
    g.beginPath();g.arc(x,y,13.4,h+Math.PI,h+Math.PI+1.82);g.stroke();
    var pearl=g.createRadialGradient(x-3.4,y-4,1,x,y,9.5);
    pearl.addColorStop(0,'#ffffff');pearl.addColorStop(0.28,'#fffaac');
    pearl.addColorStop(0.56,'#ffcc51');pearl.addColorStop(0.84,'#db6636');pearl.addColorStop(1,'#fff8a3');
    hollowDisk(g,x,y,9.5,pearl);
    for (i=0;i<5;i++) {
      var sx=x+Math.sin(2.51*i-h)*18;
      var sy=y+Math.cos(2.51*i-h)*18;
      var size=1.25+Math.sin(h*2+i*1.8);
      hollowPoly(g,[sx-size,sy,sx,sy-size*1.6,sx+size,sy,sx,sy+size*1.6],'#fffbd1');
    }
  }

  // An updraft of gold dust marks the open chimney. Find the live exit
  // each time so two adjoining shafts, a bomb, or a partly mined roof all
  // give the correct visual cue. No effect on rig velocity.
  function hollowUpdraft(g,s) {
    if (!s.visited || player.y<(s.crown-1)*TILE) return;
    var col=-1, ceiling=0, distance=Infinity;
    for (var k=0;k<s.top.length;k++) {
      var c=s.c-s.w+k, r=s.top[k]-1;
      var dx=Math.abs((c+0.5)*TILE-s.entryX);
      if (dx>=distance || tileAt(r,c) || tileAt(r-1,c) || tileAt(r-2,c)) continue;
      col=c; ceiling=(r+1)*TILE; distance=dx;
    }
    if (col<0) return;
    var center=(col+0.5)*TILE;
    g.save();
    hollowGlow(g,center,ceiling+2,25,'#ffc882',0.18);
    for (var j=0;j<17;j++) {
      var phase=(j*0.381966+hollowTime*(0.46+0.05*(j%4)))%1;
      var y=ceiling+40-phase*94;
      var x=center+(12-5*phase)*Math.sin(j*3.62+phase*2);
      g.globalAlpha=Math.pow(Math.sin(phase*Math.PI),0.8);
      hollowLine(g,x,y,x+0.28,y-1.5-(j%3),'#ffe8a7',0.85+j%2*0.6);
    }
    g.restore();
  }

  function hollowsDraw() {
    if (!player || bathMode) return;
    ctx.save();
    for (var i=0;i<hollowsSites.length;i++) {
      var s=hollowsSites[i];
      hollowVein(ctx,s);
      hollowSeamLight(ctx,s);
      if (!s.open || !hollowVisible(s)) continue;
      if (i===0 && s.head>0) {
        var sx=s.entryX-43,sy=s.crown*TILE;
        hollowGlow(ctx,sx,sy+2,26,s.pal[2],0.64);
        hollowLine(ctx,sx-4,sy,sx+6,sy+3,'#c7fff4',1.3);
      }
      for (var k=0;k<s.top.length;k++) {
        var col=s.c-s.w+k, x=col*TILE+TILE/2;
        if (x<cam.x-50 || x>cam.x+screenW+50) continue;
        if (tileAt(s.top[k]-1,col) && k%3===1 && i!==4 && Math.abs(k-s.w)>2) {
          var len=11+Math.abs(Math.sin(11.51*k))*26;
          var y=s.top[k]*TILE-3;
          var d=Math.hypot(player.x-x,player.y-y-len);
          var sw=0.11*Math.sin(hollowTime*1.38+k)+s.swing+
            Math.max(0,1-d/86)*Math.max(-0.6,Math.min(0.6,player.vx/360));
          var tx=x+Math.sin(sw)*len, ty=y+Math.cos(sw)*len;
          var tint=k%2?s.pal[2]:s.pal[3];
          if (i===3 || i===5) {
            hollowCrystal(ctx,x,y,len,5,Math.PI-sw,s.pal);
          } else {
            hollowLine(ctx,x,y,tx,ty,s.pal[0],1.8);
            hollowLine(ctx,x,y,tx,ty,s.pal[2]+'85',0.6);
            hollowDisk(ctx,tx,ty,2.5,tint);
            hollowDisk(ctx,tx-0.4,ty-0.8,1.1,'#ffffd3');
          }
          hollowGlow(ctx,tx,ty,20,tint,0.38+0.14*Math.cos(k+hollowTime));
        }
        var floor=s.bottom[k];
        if (tileAt(floor,col) && floor<=s.base && k%3===1 && Math.abs(x-s.x)>24)
          hollowOutcrop(ctx,s,x,floor*TILE,0.64+0.40*Math.abs(Math.cos(k*7.3)));
      }
      hollowUpdraft(ctx,s);
      hollowPearl(ctx,s);
    }
    ctx.restore();
  }
