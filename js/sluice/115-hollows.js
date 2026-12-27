  /* The old workings. Terrain, ore and springs enter the normal world grid.
     The same shaft you cut to get in can drain the entire pond. Only discoveries
     and unopened springs need their own save state, never a second copy of rock. */
  var hollowsSites = [], hollowTime = 0;
  function hollowsLayout() {
    hollowTime = 0;
    // Offsets from the deck. The depths are intentionally staggered around the
    // naturally generated mineral pockets. Each chamber is seven to nine tiles tall.
    hollowsSites = [
      // name, shaft, crown, floor, radius, pearl offset, cash, vein, water type, palette
      ['Lantern Spring',   -6,   4,   8,  8,  3,   45, 'copper',     0,  ['#072332','#137278','#65efce','#f7c369']],
      ['The Drowned Bell', 23,  16,  21,  9, -4,   95, 'malachite',  0,  ['#101b38','#295294','#6ee8ff','#ffb650']],
      ['The First Molt',   -8,  35,  41, 10,  4,  200, 'iron',      -1,  ['#271638','#8e3562','#ff9caf','#ffd88f']],
      ['Glass Cathedral',  22,  72,  78, 11, -5,  350, 'turquoise',  2,  ['#091c3b','#215d83','#7adffe','#feaeec']],
      ['Amber Orchard',    -9, 128, 134, 10,  4,  690, 'amber',      3,  ['#27121f','#934730','#ffae57','#ffed91']],
      ['The Sleeper',      23, 236, 243, 12, -5, 1200, 'gold',      -1,  ['#1e123c','#5b399f','#c2a3ff','#6bffea']]
    ].map(function (a, i) {
      var c = DECK_CENTER_COL + a[1], base = SKY_ROWS + a[3];
      var s = { name:a[0], c:c, crown:SKY_ROWS + a[2], base:base, w:a[4],
        x:(c + a[5] + 0.5) * TILE, y:base * TILE - 27,
        entryX:(c + 0.5) * TILE, entryY:SKY_ROWS * TILE,
        depth:a[3], reward:a[6], shell:i >= 2 ? 1 : 0, index:i, ore:a[7], water:a[8],
        pal:a[9], found:false, seeded:false, px:0, py:0, open:false, bloom:0, swing:0,
        speed:0, awake:0, top:[], bottom:[], wall:null, flow:0, head:i===0 ? 1600 : 0 };
      for (var d = -s.w; d <= s.w; d++) {
        var edge = Math.abs(d) / s.w;
        var teeth = Math.sin(2.7 * d + i * 7) * 0.65;
        var up = Math.max(0, Math.round((a[3]-a[2]-1) * 0.76 * Math.pow(edge, 3) + teeth));
        if (Math.abs(d) < 3) up = 0;
        s.top.push(s.crown + up);
        s.bottom.push(base - (edge > 0.87 ? 1 : 0));
      }
      return s;
    });
  }

  function hollowsGenerate() {
    hollowsLayout();
    for (var i = 0; i < hollowsSites.length; i++) {
      var s = hollowsSites[i];
      for (var k = 0; k < s.top.length; k++) {
        var c = s.c - s.w + k;
        // Preserve the ends of unusually deep optional lakes.
        for (var p = 0; p < surfacePonds.length; p++) {
          var pond = surfacePonds[p];
          if (c >= pond.cL - 1 && c <= pond.cR + 1 && SKY_ROWS + pond.d >= s.top[k]) {
            s.top[k] = Math.min(s.bottom[k], SKY_ROWS + pond.d + 1);
          }
        }
        var roof = s.top[k], floor = s.bottom[k];
        if (floor <= roof || c <= 0 || c >= COLS - 1) continue;
        for (var r = roof; r < floor; r++) world[r][c] = null;
        if (!world[roof - 1][c]) world[roof - 1][c] = DIRT_PROTO;
        if (!world[floor][c]) world[floor][c] = STONE_PROTO;
        if ((k === 1 || k === s.top.length - 3 || k === s.top.length - 2) && ORES[s.ore])
          world[floor][c] = { type:s.ore, hp:ORES[s.ore].hp };
      }
      if (s.water >= 0) {
        // Mineral deposits have an actual 4 x 2 fluid footprint. Wait to seed
        // it until a skylit connection reaches the cavern. This also avoids
        // running an invisible fluid solver in the player’s first frame.
        for (r = s.base; r <= s.base + 2; r++) for (c = s.c - 3; c <= s.c + 2; c++)
          world[r][c] = (r === s.base + 2 || c === s.c - 3 || c === s.c + 2) ? STONE_PROTO : null;
      }
    }
    // A visible coal seam runs through the starter shaft. The right bank
    // stays intact until dug, so a first load can reach the boiler.
    var first = hollowsSites[0];
    for (var dx = -2; dx <= 1; dx++) {
      c = first.c + dx;
      world[SKY_ROWS+1][c] = DIRT_PROTO;
      world[SKY_ROWS+2][c] = dx === -2 ? DIRT_PROTO : STONE_PROTO;
      world[SKY_ROWS+3][c] = {type:'coal', hp:ORES.coal.hp};
    }
    world[SKY_ROWS+1][first.c+1] = {type:'coal', hp:ORES.coal.hp};
    world[first.base][first.c+3] = STONE_PROTO;
    world[first.base][first.c+4] = {type:'coal', hp:ORES.coal.hp};
    world[first.base][first.c+5] = {type:'coal', hp:ORES.coal.hp};
  }

  function hollowsSave() {
    return hollowsSites.map(function (s) { return (s.found ? 1 : 0) | (s.seeded ? 2 : 0) | (s.head << 2); });
  }
  function hollowsRestore(a) {
    hollowsLayout();
    // Never regenerate terrain over an older player's excavations.
    if (!Array.isArray(a)) { hollowsSites.length = 0; return; }
    for (var i = 0; i < hollowsSites.length; i++) {
      var s = hollowsSites[i];
      s.found = !!(a[i] & 1); s.seeded = !!(a[i] & 2);
      s.head = i===0 ? Math.min(1600, a[i] >>> 2) : 0;
    }
  }
  function hollowsFound() {
    var n = 0;
    for (var i = 0; i < hollowsSites.length; i++) if (hollowsSites[i].found) n++;
    return n;
  }
  function hollowsNext() {
    for (var i = 0; i < hollowsSites.length; i++) if (!hollowsSites[i].found) return hollowsSites[i];
    return null;
  }

  function hollowVisible(s,pad) {
    pad = pad || 0;
    return s.entryX + (s.w+1)*TILE >= cam.x - pad && s.entryX - (s.w+1)*TILE <= cam.x + screenW + pad &&
      (s.base+2)*TILE >= cam.y - pad && s.crown*TILE <= cam.y + screenH + pad;
  }

  function hollowsTick(dt) {
    if (!player || !world || !lightArr || !dt || bathMode || gameOver || gameWon ||
        shopOpen || gamePaused || ledgerOpen || cargoManifestOpen) return;
    dt = Math.min(dt, 0.05);
    hollowTime += dt;
    var x = player.x + PLAYER_W/2, y = player.y + PLAYER_H/2;
    for (var i = 0; i < hollowsSites.length; i++) {
      var s = hollowsSites[i];
      if (!hollowVisible(s, 48)) continue;
      if (!s.open) {
        if (!lightArr[(s.base-1)*lightCols+s.c]) continue;
        s.open = true;
        if (!s.seeded && s.water >= 0) {
          mineralDeposits.push({ c:s.c-2, r:s.base, type:s.water, seeded:false });
          s.seeded = true;
          mineralLiquidClock = 0;
          mineralLiquidTick(0);
        }
      }
      // A newly opened seam briefly feeds the first pond. Emit into the
      // same particle journal as scooped water, so emptying it or diverting
      // the stream permanently depletes this small pressurized pocket.
      if (s.head && y > (s.crown-1)*TILE && Math.abs(x-s.entryX)<(s.w+2)*TILE) {
        var sx = s.entryX-81, sy = s.top[s.w-3]*TILE+5;
        s.flow = Math.min(22, s.flow + dt*410);
        var width = Math.max(2,Math.min(6,Math.ceil(s.head/48)));
        var jet = 48+Math.min(1,s.head/410)*41;
        while (s.flow >= 1 && liquidCount < LIQUID_MAX_PARTICLES && s.head > 0) {
          var f = s.head%width;
          var px = sx+f*1.42, py=sy+Math.floor(s.flow/width)*1.4;
          if (solidAt(px,py,1,1)) break;
          if (addLiquidParticle(0,px,py,jet+f*1.6,89,0)<0) break;
          s.head--; s.flow--;
        }
      }
      var inRoom = y >= s.crown*TILE - 10 && y < (s.base+2)*TILE && Math.abs(x-s.entryX) < s.w*TILE;
      if (inRoom && !s.visited) {
        s.visited = true;
        if (!s.found) {
          showMsg(s.name + '   ·   Touch the pearl', false, {tag:'FOUND', key:'hollow', dur:3.8});
          sfxPlay('discovery', {gain:0.53});
        }
      }
      s.bloom = Math.max(0, s.bloom - dt);
      s.awake += ((inRoom ? 1 : 0) - s.awake) * Math.min(1,dt * 2.4);
      var jx = x - s.entryX - (i===1 ? 56 : 0), jy = y - (s.base-2)*TILE;
      var wake = Math.max(0, 1 - Math.hypot(jx,jy)/194);
      var pressure = 0;
      // Let a directed spray and an airborne rig both swing the bell.
      if (i===1 && inRoom && typeof p3Jet!=='undefined' && p3Jet.armed && p3Jet.force>0.15) {
        var ux=Math.cos(p3Jet.angle), uy=Math.sin(p3Jet.angle);
        var along=-jx*ux-jy*uy, side=Math.abs(jx*uy-jy*ux);
        if (along>0 && along<210 && side<42) pressure=-ux*p3Jet.force*13*(1-side/42);
      }
      var past=s.swing;
      s.speed += (-s.swing*16 - s.speed*1.94 + pressure +
        (-player.vx*0.025 + (player.thrusting ? Math.sign(jx)*8 : 0)) * wake) * dt;
      s.swing = Math.max(-0.34, Math.min(0.34, s.swing + s.speed * dt));
      if (i===1 && Math.abs(s.swing)>=0.188 && Math.abs(past)<0.188 &&
          (!s.chime || hollowTime-s.chime>1.3)) {
        s.chime=hollowTime;
        sfxPlay('ring-collect',{gain:0.33});
      }
      if (s.found) continue;
      s.px = s.x + Math.cos(i + hollowTime*1.52)*2;
      s.py = s.y + Math.sin(i+hollowTime*2.43)*4;
      var dist = Math.hypot(x-s.px,y-s.py);
      if (!inRoom || dist > 35) continue;
      s.found = true;
      if(typeof p3WaterCredit==='function')p3WaterCredit(2000);
      s.bloom = 1.9;
      money += s.reward;
      if (s.shell && typeof p3GrantShell === 'function') p3GrantShell(1);
      sfxPlay('ring-collect', {gain:0.9});
      showMsg(s.name + '   +$' + s.reward + (s.shell ? '   +1 shell' : ''), false,
        {tag:'PEARL', key:'hollow', dur:4.3});
      if (typeof saveNow === 'function') saveNow('hollow');
    }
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

  // Cache the deep rock, dust, shafts of light, and mineral shelves once
  // per site. No canvas is allocated until the miner opens a way in.
  function hollowBackdrop(s) {
    var tex = document.createElement('canvas'), w = (s.w*2+1)*TILE, h = (s.base-s.crown+2)*TILE;
    tex.width = w*2; tex.height = h*2;
    var g = tex.getContext('2d');
    g.scale(2,2);
    var seed = hollowSeed(7303+s.index*99);
    var pal = s.pal, solid = '#071222', bottom = (s.base-s.crown)*TILE;
    var mid = w*0.5, z = bottom*0.54;
    var bg = g.createLinearGradient(0,0,0,h);
    bg.addColorStop(0,solid); bg.addColorStop(0.48,pal[0]); bg.addColorStop(0.70,pal[1]); bg.addColorStop(1,solid);
    g.fillStyle = bg; g.fillRect(0,0,w,h);
    hollowGlow(g,mid,z,w*0.43,pal[1],0.98);
    hollowGlow(g,mid-12,bottom*0.81,bottom*0.83,pal[2],0.38);
    // Layered stone needles, with angled facets that catch the spring's light.
    for (var row = 0; row < 3; row++) {
      var y0 = bottom*(0.75 + row*0.16), x = -20;
      while (x < w) {
        var extent = Math.abs(x-mid)/mid;
        var rise = (0.06+Math.pow(extent,2)*0.66) * bottom;
        var ht = rise + (0.13 + seed()*0.24)*bottom;
        var span = (8 + row*6)*(0.7+seed()*1.5);
        var ax = x + span * (seed()*0.62+0.54);
        var ay = y0 - ht;
        g.globalAlpha = [0.2,0.34,0.76][row];
        hollowPoly(g,[x,y0+5,x,ay+ht*0.3,ax,ay,ax+span*0.15,ay+ht*0.36,x+span*1.4,y0+5],pal[0]);
        hollowPoly(g,[ax,ay,ax+span*0.15,ay+ht*0.36,x+span*1.4,y0+5,ax+1,y0],solid);
        hollowLine(g,x,ay+ht*0.3,ax,ay,pal[2]+'72',0.8);
        x += span*0.65;
      }
      g.globalAlpha = 1;
    }
    // Broken light shafts have a common angle. Fade them toward the ground.
    var lit = g.createLinearGradient(0,0,0,bottom);
    lit.addColorStop(0,pal[2]+'04'); lit.addColorStop(0.38,pal[2]+'26'); lit.addColorStop(1,pal[2]+'02');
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
          hollowPoly(g,[cx-width,py,cx+width,py,cx+width*0.52,cy-height*dir*0.27,cx,cy],pal[0]);
          hollowPoly(g,[cx-width,py,cx-width*0.57,py,cx,cy],solid);
          if (seed()>0.54) hollowLine(g,cx,cy,cx+width*0.52,cy-height*dir*0.27,pal[2]+'62',0.84);
        }
      }
    }
    for (var dust = 0; dust < 1600; dust++) {
      g.fillStyle = seed() < 0.25 ? '#dfecf716' : '#0b0d1922';
      g.fillRect(seed()*w,seed()*bottom,1+seed()*2,1);
    }
    for (var i = 0; i < 8; i++) {
      var xp = seed()*w, yp = Math.floor(seed()*4);
      if (i%2) yp = bottom-yp;
      hollowGlow(g,xp,yp,22+seed()*55,pal[2],0.17);
    }
    // Fade the lower edge so a newly drilled escape below the pool
    // meets the original background without revealing a rectangle.
    g.globalCompositeOperation='destination-in';
    var fade=g.createLinearGradient(0,bottom-3,0,h);
    fade.addColorStop(0,'#000');fade.addColorStop(0.5,'#0009');fade.addColorStop(1,'#0000');
    g.fillStyle=fade;g.fillRect(0,0,w,h);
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
    g.rotate(-s.swing*1.5);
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
    var pal = s.pal, live = s.index === 5;
    if (!s.fossil) s.fossil=hollowFossil(s,live);
    g.save(); g.translate(x,y);
    var size=r*1.28;
    hollowGlow(g,0,0,r*1.3,pal[2],0.51);
    g.drawImage(s.fossil,-size,-size,size*2,size*2);
    if (live) {
      var blink=Math.max(0,1-Math.abs(5.15-((hollowTime+0.35)%7.15))*8);
      g.translate(-r*0.055,-r*0.08);
      g.scale(1,0.024+s.awake*(1-blink)*0.98);
      hollowGlow(g,0,0,r*0.81,pal[3],0.43);
      hollowDisk(g,0,1,r*0.424,'#170e26');
      var eye=g.createRadialGradient(-9,-9,r*0.1,0,0,r*0.40);
      eye.addColorStop(0,'#fffde1');eye.addColorStop(0.7,'#d7f5ef');eye.addColorStop(1,'#77bdbb');
      hollowDisk(g,0,0,r*0.40,eye);
      var look = Math.atan2(player.y-y,player.x-x);
      g.translate(r*0.16*Math.cos(look),r*0.16*Math.sin(look));
      hollowDisk(g,0,0,r*0.182,'#19102c');
      hollowDisk(g,-5,-5,r*0.038,'#f3ffff');
    }
    g.restore();
  }

  function hollowsBackground() {
    for (var i=0;i<hollowsSites.length;i++) {
      var s=hollowsSites[i];
      if (!s.open || !hollowVisible(s)) continue;
      if (!s.wall) s.wall = hollowBackdrop(s);
      var x0 = (s.c-s.w)*TILE, y0 = s.crown*TILE;
      var cx=s.entryX, cy=(s.crown+s.base)*TILE*0.5, ht=(s.base-s.crown)*TILE;
      ctx.save();
      // The chamber art never paints through ore, even while terrain chunks stream.
      ctx.beginPath();
      for (var v=0;v<s.top.length;v++) {
        var y1=s.bottom[v];
        if (s.water>=0 && v>=s.w-2 && v<=s.w+1) y1=s.base+2;
        ctx.rect(x0+v*TILE-0.6,s.top[v]*TILE-0.6,TILE+1.2,(y1-s.top[v])*TILE+1.2);
      }
      ctx.clip();
      ctx.drawImage(s.wall,x0,y0,s.wall.width/2,s.wall.height/2);
      if (i===1) hollowBell(ctx,s,cx+56,y0,1.03);
      if (i===2 || i===5) hollowShell(ctx,s,cx+(i===2?-68:44),cy,ht*0.46);
      if (i===3 || i===4) {
        for (var sp=0; sp<13;sp++) {
          var px = x0 + 72 + sp*(s.wall.width/2-144)/12;
          var k = Math.abs(Math.sin(2.41*sp));
          var py = y0 + 24 + k*100;
          if (i===3) {
            if (sp===5 || sp===6) continue;
            var h=20+Math.pow(k,2)*132, sway=Math.sin(sp*1.23)*0.34;
            ctx.globalAlpha=0.58;
            hollowCrystal(ctx,px-7,y0+ht+4,h*0.76,11,sway-0.22,s.pal);
            ctx.globalAlpha=0.78;
            hollowCrystal(ctx,px,y0+ht+4,h,9+k*8,sway,s.pal);
            ctx.globalAlpha=1;
            hollowCrystal(ctx,px+2,y0+ht+4,h*0.44,7,sway+0.47,s.pal);
            hollowGlow(ctx,px+Math.sin(sway)*h,y0+ht-Math.cos(sway)*h,28,s.pal[2],0.45);
          } else {
            hollowLine(ctx,px-6,y0,px,py,s.pal[0],3);
            hollowGlow(ctx,px,py,37,s.pal[3],0.34+0.18*Math.sin(hollowTime+sp));
            hollowCrystal(ctx,px,py-5,15,8,Math.PI,s.pal);
          }
        }
      }
      // Dust drifts behind live smoke, the rig, and the foreground rock.
      for (var j=0;j<41;j++) {
        var t=hollowTime*0.24+j*1.87;
        var v=(Math.sin(j*13.58+1)*0.41+0.5);
        var fx = cx + Math.sin(j*2.1)*(s.w-1)*TILE+Math.sin(t)*18;
        var fy = y0 + (0.1+v*0.82)*ht+Math.cos(t*2)*9;
        ctx.globalAlpha = 0.18 + Math.abs(Math.sin(t))*0.63;
        ctx.fillStyle = j%4 ? s.pal[2] : '#e2fcf6';
        ctx.fillRect(fx,fy,j%5===0?2:1,1);
      }
      ctx.restore();
    }
  }


  function hollowSprig(g,s,x,y,z) {
    g.save(); g.translate(x,y); g.scale(z,z);
    var pal = s.pal;
    hollowGlow(g,0,-8,27,pal[2],0.35);
    hollowCrystal(g,-2,0,15,4,-0.5,pal);
    hollowCrystal(g,3,0,19,4,0.39,pal);
    hollowCrystal(g,0,0,24,4,-0.06,pal);
    for (var k = -3; k <= 3; k++) {
      var len = 4 + Math.sin(k*4.5)*3;
      hollowPoly(g,[k*4-3,0,k*4+2,0,k*6,-len],k%2?pal[2]:pal[1]);
    }
    g.restore();
  }

  // A line of luminous flecks follows the two seams. The exploration fog
  // naturally limits visibility to the miner's reach, and each fleck is lost
  // as soon as its host tile breaks.
  function hollowVein(g,s) {
    var p=s.pal;
    var r0=Math.max(SKY_ROWS,Math.floor(cam.y/TILE));
    var prev=s.index>=2 ? hollowsSites[s.index-2] : null;
    if (prev) r0=Math.max(r0,prev.base+3);
    var r1=Math.min(s.crown,Math.ceil((cam.y+screenH)/TILE));
    if (r0>=r1 || s.entryX<cam.x-48 || s.entryX>cam.x+screenW+48) return;
    for (var r=r0;r<r1;r++) {
      var c=s.c, tile=tileAt(r,c);
      if (!tile || tile.type==='foundation' || tile.type==='bedrock') continue;
      if (r>SKY_ROWS && (!lightArr || (!litRingHit(r,c,1) && !litRingHit(r,c,2)))) continue;
      var rx=(c+0.5)*TILE, ry=r*TILE;
      if (r===SKY_ROWS) {
        hollowSprig(g,s,rx,ry,1.13);
        for (var j=0;j<6;j++) {
          var tt=hollowTime + j*2.5;
          var ax=rx+Math.sin(tt)*19, ay=ry-12-Math.abs(Math.sin(tt*0.36))*30;
          hollowGlow(g,ax,ay,5,p[3],0.62);
          hollowDisk(g,ax,ay,1.12,'#ffebae');
        }
      }
      // Newly exposed rock beside a bore carries increasingly vivid
      // fragments near the roof of a discovery, even if the bore misses it.
      var sweep = Math.pow(0.5+0.5*Math.cos(hollowTime*2.15-r*0.79),4);
      var xo = rx + Math.sin(r*3.26)*9;
      hollowGlow(g,xo,ry+16,21,p[2],0.11+sweep*0.17);
      for (j=0;j<7;j++) {
        var x=xo+Math.sin(j*2.24+r*5.7)*5;
        var y=ry+3+j*4.2;
        var w = 0.9+Math.sin(j*3.3+r)*0.54;
        if (tile.type!=='dirt' && tile.type!=='stone' && j%2) continue;
        hollowPoly(g,[x-w,y,x+w*0.5,y-2*w,x+w,y,x-w*0.5,y+2*w],j%2?p[2]:p[2]+'99');
      }
    }
  }

  function hollowSeamLight(g,s) {
    if (s.found || s.open || !lightArr) return;
    var c0 = Math.floor((player.x+PLAYER_W/2)/TILE);
    var r0 = Math.floor((player.y+PLAYER_H/2)/TILE);
    if (Math.abs(c0-s.c)>s.w+2 || r0<s.crown-10 || r0>s.base+7) return;
    var p=s.pal, t=hollowTime;
    // The glint travels across the wall toward one particular crack.
    var vx = s.entryX-player.x-PLAYER_W/2, vy = (s.crown+1)*TILE-player.y;
    var d = Math.max(1,Math.hypot(vx,vy)); vx/=d; vy/=d;
    for (var a=-2;a<=2;a++) for (var b=-2;b<=2;b++) {
      if (a*vx+b*vy < 0.42 || a*a+b*b>6) continue;
      var c=c0+a, r=r0+b;
      if (r<SKY_ROWS || !tileAt(r,c) || !litRingHit(r,c,1)) continue;
      var x = (c+0.5)*TILE, y=(r+0.5)*TILE;
      var strength = Math.max(0, Math.min(1,1-(s.crown-r)/9));
      var k = Math.sin(c*1.53+r*2.33)*5;
      var pulse = Math.pow(0.5+0.5*Math.sin(3.1*t + k),3);
      var scale=0.24 + 0.6*strength;
      hollowGlow(g,x,y,22,p[2],scale*(0.25+0.2*pulse));
      for (var f=0;f<5;f++) {
        var dx = (f-2)*4, dy=k+2*Math.sin(k+f);
        var px=x+dx*vx-dy*vy, py=y+dy*vx+dx*vy;
        g.save(); g.globalAlpha*=scale*(0.68+0.32*Math.sin(f-4.6*t));
        hollowLine(g,px,py,px+vx*2,py+vy*2,f%2 ? p[2] : '#fffbe0',1.3);g.restore();
      }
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
        var sx=s.entryX-78,sy=s.top[s.w-3]*TILE;
        hollowGlow(ctx,sx,sy+2,18,s.pal[2],0.52);
        hollowLine(ctx,sx-4,sy,sx+6,sy+3,'#c7fff4',1.3);
      }
      for (var k=0;k<s.top.length;k++) {
        var col=s.c-s.w+k;
        var x = col*TILE + TILE/2;
        if (x < cam.x-50 || x > cam.x+screenW+50 || s.top[k]===s.bottom[k]) continue;
        if (tileAt(s.top[k]-1,col) && (k+i)%4!==0) {
          var len = 11+Math.abs(Math.sin(11.51*k))*26;
          var y = s.top[k]*TILE-3;
          var d = Math.hypot(player.x-x,player.y-y-len);
          var sw = 0.11*Math.sin(hollowTime*1.38+k)+s.swing +
            Math.max(0, 1-d/86)*Math.max(-0.6,Math.min(0.6,player.vx/360));
          var tx = x+Math.sin(sw)*len, ty=y+Math.cos(sw)*len;
          hollowLine(ctx,x,y,tx,ty,s.pal[0],1.8);
          hollowLine(ctx,x,y,tx,ty,s.pal[2]+'85',0.6);
          var tint=k%3?s.pal[2]:s.pal[3];
          hollowGlow(ctx,tx,ty,20,tint,0.38+0.14*Math.cos(k+hollowTime));
          hollowDisk(ctx,tx,ty,2.5,tint);
          hollowDisk(ctx,tx-0.4,ty-0.8,1.1,'#ffffd3');
        }
        var floor=s.bottom[k];
        if (tileAt(floor,col) && k%3===1 && Math.abs(x-s.x)>24) {
          hollowSprig(ctx,s,x,floor*TILE,0.40+0.47*Math.abs(Math.cos(k*7.3)));
        }
      }
      hollowUpdraft(ctx,s);
      hollowPearl(ctx,s);
    }
    ctx.restore();
  }
