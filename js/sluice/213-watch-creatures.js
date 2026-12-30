  // The little creatures inside the shells. Body geometry stays in world
  // pixels, including the dark keys between the metal and the living parts.
  // Distance drives the two opposing leg tripods. Time only drives breathing,
  // feelers and sparks, so a stopped crawler never runs on the spot.
  var watchFoePaths = Object.create(null);
  function watchPlate(path, fill, edge, width) {
    var p = watchFoePaths[path];
    if (!p) p = watchFoePaths[path] = new Path2D(path);
    if (fill) { ctx.fillStyle = fill; ctx.fill(p); }
    if (edge) { ctx.lineWidth = width || 1; ctx.strokeStyle = edge; ctx.stroke(p); }
  }

  function watchFoeLegs(near, phase, step, stance, fold, type, flash) {
    var stout = type === 2;
    var heel = type === 0 ? 8 : type === 1 ? 10 : 12;
    var reach = type === 0 ? 9.5 : type === 1 ? 12 : 13;
    var socket = type === 0 ? 4 : 5;
    var hue = type === 0 ? '#cc7b42' : type === 1 ? '#e35738' : '#b096bb';
    for (var l = -1; l <= 1; l++) {
      var wave = (l ? 1 : -1) * (near ? 1 : -1) * step;
      var sweep = Math.sin(phase) * wave;
      var lift = Math.max(0, Math.cos(phase) * wave);
      var x = socket * l - .6, y = stout ? 3.5 : 2.1;
      var foot = reach * l + (near ? -.9 : 1.7) + (l ? l * stance : -1) + sweep * 3.1;
      var floor = heel - lift * 2.7 - (near ? 0 : 1.2);
      var knee = (x + foot) * .5 + (near ? -2.3 : 1.9) + l * 1.25;
      var rise = (l ? -.7 : 1.1) + stance * 1.4 - lift * 1.5;
      if (l === 1 && near) {
        knee=Math.min(knee-1.85, 3.45 + type*.45); rise+=1.4;
        foot-=1.35;
      }
      if (fold) {
        foot += (x - foot) * fold; floor += (y - floor) * fold;
        knee += (x - knee) * fold * .65; rise += (y - rise) * fold * .65;
      }
      // Angular tibia and a backward-pointing spur, then just the sunward edge.
      ctx.beginPath(); ctx.moveTo(x,y); ctx.lineTo(knee,rise);
      ctx.lineTo(foot,floor-.45); ctx.lineTo(foot + (l === 1 ? 1.55 : -1.45),floor);
      ctx.lineWidth = near ? (stout ? 3.1 : 2.3) : (stout ? 2.5 : 1.8);
      ctx.strokeStyle = '#170f1a'; ctx.stroke();
      ctx.lineWidth = near ? (stout ? 1.65 : .95) : .7;
      ctx.strokeStyle = near ? (flash ? '#ffe2b1' : hue) : '#88413b'; ctx.stroke();
      if (near) {
        ctx.beginPath(); ctx.moveTo(knee-.35,rise-.23); ctx.lineTo(knee+(foot-knee)*.36-.35,rise+(floor-rise)*.36);
        ctx.lineWidth=stout?1.18:.85;
        ctx.strokeStyle=type===2?'#efcfaa':'#ffcb79'; ctx.stroke();
      }
    }
  }

  // Shallow roaches run almost flush to the rock. A low shield hides the
  // head. The long feelers probe ahead independently even at a standstill.
  function watchNymph(t, phase, step, wind, impact, broken) {
    var edge='#140f11', flash=impact>.42;
    ctx.save();
    ctx.translate(1.5*wind-1.6*impact,5.1+Math.cos(phase*2)*step*.22);
    for(var side=-1;side<=1;side+=2){
      // Three pairs of short, swept legs. The hind pair trails the abdomen.
      for(var i=0;i<3;i++){
        var stroke=phase+((i===1)===(side===1)?Math.PI:0);
        var x=-6+i*5, foot=x-7+i*4+Math.sin(stroke)*step*2.4;
        var y=(side===1?5.7:4.4)-Math.max(0,Math.cos(stroke))*step*1.7;
        ctx.beginPath();ctx.moveTo(x,1);
        ctx.lineTo(x-2+i,side===1?1.7:2.35);ctx.lineTo(foot,y);
        ctx.lineTo(foot+(i===2?2:-2),y-.15);
        ctx.lineWidth=2.2;ctx.strokeStyle=edge;ctx.stroke();
        ctx.lineWidth=.95;ctx.strokeStyle=side===1?'#ac7a54':'#654532';ctx.stroke();
      }
    }
    ctx.translate(0,-wind*1.25);
    ctx.rotate(-.11*wind+.06*impact);
    for(var a=0;a<2;a++){
      var tip=27-a*3+1.5*Math.sin(t*2.8+a*2);
      var lift=-3.5-a*6+2.4*Math.sin(t*4.2-a*1.6)-wind*3;
      ctx.beginPath();ctx.moveTo(10,1);
      ctx.bezierCurveTo(15,-2-a*3,tip-7,lift-3,tip,lift);
      ctx.lineWidth=1.9;ctx.strokeStyle=edge;ctx.stroke();
      ctx.lineWidth=1;ctx.strokeStyle=wind>.35?'#ffc073':'#b38762';ctx.stroke();
    }
    // Short paired tail spurs, folded wing covers and a thin dorsal seam.
    watchPlate('M-10 1L-16 -1L-12 2L-16 3.8L-9 3Z','#684534',edge,1);
    watchPlate('M-13 1Q-9 -5.4 3 -4L9 0L4 3Q-7 5 -13 1Z',flash?'#dca570':'#35201c',edge,1.45);
    watchPlate('M-12 1Q-8 -5 3 -4L5 -1L0 1.3L-8 1.6Z',flash?'#ffe1a1':'#5d3827');
    watchPlate('M-11 -.3Q-6 -4.8 2 -4L.6 -3.1Q-6 -2.7 -11 -.3Z','#ae8060');
    watchPlate('M-11 1L3 -.35M-7 1L-6 3M-4 .7L-3 3M-1 .4L0 3',null,edge,.85);
    if(broken)watchPlate('M-5 -3L-2 -2L-4 0L-2 2',null,edge,1);
    // The head peeks out below the edge of the shield.
    watchPlate('M5 -1L10 -.8L12 2.1L9 3.5L5 2.5Z','#291b18',edge,1);
    watchPlate('M1 -4Q7 -5 10 -.3L7 2.8L1 2Z',flash?'#ffe1a1':'#412920',edge,1.2);
    watchPlate('M2 -3.8Q7 -4.7 9 -.5L6 -2.2L2 -2.6Z','#9f7250');
    watchPlate('M8 .4L10.3 .5L10 1.8L8.3 2Z',wind>.3?'#fff7b7':'#ecb669');
    if(wind>0){
      ctx.globalAlpha*=wind;
      watchPlate('M10 1L15 -1L12 1.5L14 4L10 3Z','#ffad4e');
      watchPlate('M0 -4L1 2M-4 -2L-3 2',null,'#ffb35e',1.4);
    }
    ctx.restore();
  }

  function watchRoachShell(open, flash, broken) {
    var seam = '#2b1219';
    // Cerci, ridges under the wing cases, and a wrap-around thorax.
    watchPlate('M-6 1L-14 -3L-9 1L-14 2L-6 3Z','#995337',seam,.85);
    watchPlate('M-10 .5Q-6 7 2 4L6 1L1 -3L-7 -3Z','#73332b',seam,1.1);
    watchPlate('M-7 1L-4 4M-3 1L-1 4.3M1 1L3 3',null,seam,1.2);
    ctx.save(); ctx.translate(2,-1); ctx.rotate(open*.23); ctx.translate(-2,1);
    watchPlate('M-11 .7Q-10 -5 -3 -6.2Q3 -7.1 5 -2.5L4 .8Q-1 3.7 -11 .7Z',
      flash?'#ffdb99':'#a94520',seam,1.12);
    watchPlate('M-10.4 0Q-9 -4.4 -3 -5.7Q1.6 -6.5 3.2 -4.5L.8 -2.6L-5 -.45Z','#df8033');
    watchPlate('M-9 -.9Q-7 -5.3 -.5 -5.7L-1 -4.3L-5.9 -3.2Z','#ffb44b');
    watchPlate('M-5 -3.7Q-3.8 -5.5 -.6 -5.6L-1.7 -4.8Z','#ffe59c');
    watchPlate('M-8 1Q-1 .4 1 -2M-5 1.8L-5 -.2M-2 2L-2 -1',null,'#853425',.75);
    if (broken) watchPlate('M-4 -5L-3 -3L-4.2 -2.1L-2 1',null,seam,.95);
    ctx.restore();
    watchPlate('M-.3 -3.2Q.8 -8.5 5.9 -6L8 -2.7L6.2 .8L.3 2L1 -1Z',
      flash?'#ffe7ae':'#783121',seam,1.1);
    watchPlate('M.5 -3.3Q1.2 -7.7 5.5 -5.65L7.2 -3.6L3.3 -2.4L1.25 .7L1.8 -1.5Z','#e77d29');
    watchPlate('M1.25 -3.5Q1.8 -6.2 4.9 -5.6L3.3 -4.7Z','#ffe59b');
  }

  function watchSkitterShell(open, flash, broken) {
    var rim='#220f21';
    // Forked swept-back wing cases open around a bank of hot vents.
    watchPlate('M-10 -.2Q-6 -6 4 -5L8 1L4 5L-2 6L-8 4Z','#4b172b',rim,1.3);
    watchPlate('M-8 .2L-5 3.9L-6 3.5ZM-5 -.4L-1.6 5L-4 4ZM-1 -1L2 4L0 4.5Z',
      open>.55?'#fff6a8':'#ff7a35');
    ctx.save(); ctx.translate(5,-2); ctx.rotate(open*.32); ctx.translate(-5,2);
    watchPlate('M-2 -1L-10 -11L-3 -9L2 -6L1 -10L6 -7L7 -1Z', '#832238',rim,1.28);
    watchPlate('M-8.7 -10.1L-2.6 -8.2L2.8 -4.9L-3.3 -7.1Z','#ff9761');
    watchPlate('M-14 -5.5L-8 -4.4Q-2 -8 3.8 -6.7L7 -4L1 1.6L-4 .9L-11 2.6L-8 -.15Z',
      flash?'#ffe1c0':'#b22434',rim,1.3);
    watchPlate('M-13 -5L-7.7 -4.1Q-.8 -7.9 3.4 -6.2L1.5 -4.5L-1 -3.7L-5 -1.5Z','#f74c35');
    watchPlate('M-7.6 -4.1Q-2.1 -6.9 2.6 -6.25L1 -5.3L-4.3 -4Z','#ffbc7a');
    watchPlate('M-9 1.6L-3 -1.6L3 -3.4L-.7 .8L-4 -.1Z','#6a1833');
    watchPlate('M-.8 -4Q-4 -3 -4.2 -.8L-.55 -2.6Z','#fddb81');
    if (broken) watchPlate('M-4 -5L-1.5 -3L-3 -1L-.8 0', null, rim,1.1);
    ctx.restore();
    watchPlate('M1 .2L4.7 -6.3L3.3 -9.9Q11 -6 9 1.3L4.9 3.4Z',flash?'#ffcf8a':'#a52236',rim,1.25);
    watchPlate('M4.5 -8.5Q8 -6.6 8.2 -2L4.7 -.6L3.1 .3L5.55 -6.5Z','#ff5b36');
    watchPlate('M5 -7.8L7.6 -5.3L5.9 -4.1Z','#ffc98b');
  }

  function watchBruteShell(open, flash, broken) {
    var rim = '#160e1e';
    watchPlate('M-13 1L-10 -4L7 -6L9 4L1 8L-8 6Z','#622033',rim,1.5);
    watchPlate('M-12 1L-5 4L-9 4ZM-5 0L-.5 4L-3 6ZM1 0L6 3L3 6Z',open>.55?'#ffefaa':'#ff7133');
    ctx.save(); ctx.rotate(open*.14);
    // Thick interlocking basalt plates. The rear shield lifts first.
    watchPlate('M-15 1L-12 -3L-15 -9L-8 -7L-5 -13L-1 -9L6 -9L8 -.3L3 3L-4 1.4L-8 4Z',
      flash?'#ffd4ae':'#46364f',rim,1.5);
    watchPlate('M-14 -8L-8 -6L-5 -12L-1 -8L5 -8L1 -4L-5 -3.8L-11 .4L-9 -3.8Z','#806789');
    watchPlate('M-14 -8L-8 -6L-10 -5ZM-7.3 -6.8L-5 -12L-1 -8L-4.7 -9.3Z','#f1c3a0');
    watchPlate('M-12 1L-5 -3.8L1 -4.2L-3.1 -1.75L-7.1 2.6Z','#322538');
    watchPlate('M-10.2 .8L-5.2 -2.1L-4.4 -.6L-7.8 1.6Z','#ff7942');
    watchPlate('M-5 1L-2 -5L-4 -10L1 -8L5 -12L10 -7L11 -2L6 2L1 4Z',
      flash?'#ffe2b6':'#4a334e',rim,1.45);
    watchPlate('M-3 -9L1 -7L5 -11L9 -6L5.5 -3.8L1.7 -4.4L-3.8 .35L-1 -5Z','#9880a2');
    watchPlate('M-3 -9L1 -7L5 -11L7 -8.6L4.7 -9.2L1 -5.8L-.5 -6.2Z','#efbf99');
    watchPlate('M-2 .3L2 -3.6L6 -3L3 -.8L1 1.8Z','#231a2c');
    watchPlate('M-.4 .1L2.1 -2.4L4.7 -2.7L2.2 -.45Z','#ff8741');
    if (broken) watchPlate('M5 -10L3 -7L4 -4L1 -.5M3 -7L-.5 -6.4',null,'#231528',1.25);
    ctx.restore();
  }

  function watchFoeFace(type, t, open, flash, fold) {
    var rim='#140d19', heavy=type===2, pinch = .19 + open*.62 + Math.sin(t*7)*.07;
    ctx.save();
    ctx.translate((type ? 6.5 : 5.1) + open*1.08, heavy?.7:-.6);
    if (heavy) ctx.scale(1.3,1.3);
    else if (type) ctx.scale(1.12,1.14);
    if (!heavy && fold < .8) {
      // One high and one low antenna. Stagger the tips so the creature
      // tests a face with one side, then the other.
      for (var a=0;a<2;a++) {
        var ax=8.2 + 2.6*a + 1.8*Math.cos(t*4+a);
        var ay=-10.3 + 5*a + 2.8*Math.sin(t*4.5-1.7*a) - open*2.4;
        ctx.beginPath();ctx.moveTo(2,-1.6);
        ctx.quadraticCurveTo(ax*.67+2.2,ay-3.9,ax+4,ay);
        ctx.lineWidth=1.42;ctx.strokeStyle=rim;ctx.stroke();
        ctx.lineWidth=.64;ctx.strokeStyle=type?'#fa6d53':'#ffc47a';ctx.stroke();
        ctx.fillStyle=type?'#ffce8e':'#f4a157';ctx.fillRect(ax+3.4,ay-.45,1.12,1.12);
      }
    }
    var tusk = type ? '#ffd09a' : '#fb9036';
    for (var d=-1;d<=1;d+=2) {
      ctx.save();ctx.translate(3.1,2.1);ctx.scale(1,d);ctx.rotate(pinch*(d>0?.94:.7));
      watchPlate('M-1 -.2Q1.1 3.2 5.35 -.5L3.6 2.75L.4 3.1L-1.3 1.6Z',flash?'#fff4cd':tusk,rim,.85);
      if (type) watchPlate('M1.3 2.3L4.8 .1L3 2Z','#fff8d8');
      ctx.restore();
    }
    watchPlate('M-.9 -2.8L2.8 -2.3L5.4 -.5L5.1 2.9L3 3L1.7 5L-1.8 3.7Z',flash?'#ffa783':'#352028',rim,1.14);
    watchPlate('M-.6 -.1L4.8 -.2L4.3 2.2L2.2 2.8L-.1 1.8Z',rim);
    watchPlate('M-.7 -1.1L2.6 -.3L5.25 -.9L3.95 1.74L1.2 1.6Z',
      open>.15||flash?'#fffdc3':type?'#ff673e':'#ffd861');
    ctx.fillStyle=type?'#ffeeb5':'#ffffcd';ctx.fillRect(2.55,.05,1.23,1.1);
    if (type) {
      watchPlate('M-1.5 -1L-2 -5.6L1 -4L5 -5.4L4 -2L6.3 -1.1L1 -.6Z',heavy?'#84616c':'#da3c34',rim,.92);
      watchPlate('M-1 -4.3L.9 -3.4L4 -4.5L2.6 -2.8L.3 -2.2Z',heavy?'#eec5a4':'#ff9b63');
      ctx.fillStyle='#ff6639';ctx.fillRect(-.42,2,1.05,.85);
    } else {
      watchPlate('M-.8 -2.7Q1 -4.2 4.9 -1L2 -.5L-.9 -1Z','#b15621',rim,.65);
      watchPlate('M-.5 -2.6L1 -3L3 -2L.6 -2Z','#ffbc6b');
    }
    if (open>.05) {
      ctx.save();ctx.globalAlpha*=open;
      ctx.fillStyle='rgba(255,86,20,.22)';
      ctx.beginPath();ctx.arc(2.6,.5,3.6,0,Math.PI*2);ctx.fill();
      ctx.lineWidth=.64+open*.48;ctx.strokeStyle='#fffbb8';
      ctx.beginPath();ctx.moveTo(-1,.55);ctx.lineTo(2.6,.45);ctx.lineTo(5.8+4.5*open,-.3);ctx.stroke();
      ctx.restore();
    }
    ctx.restore();
  }

  // The bow shock always points against the actual fall, independent of
  // which way the occupant turns. Taper the flame into separate hot scraps.
  function watchFoeEntry(t, vx, vy, heavy) {
    ctx.save();ctx.rotate(Math.atan2(vy,vx));
    var size=(heavy ? 1.3 : 1)*(.95+.045*Math.sin(t*29));
    ctx.scale(size,size);
    var flicker=1+.13*Math.sin(t*13)+.1*Math.sin(t*23);
    ctx.scale(flicker,1);
    watchPlate('M12 -7Q18 2 10 10L-38 12L-26 7L-77 5L-48 .6L-79 -10L-33 -7L-53 -15Z','rgba(247,64,31,.24)');
    watchPlate('M-43 -11L4 -12Q20 0 5 12L-41 10L-27 6L-62 2L-36 -1L-52 -7L-21 -5Z','rgba(255,87,19,.75)');
    watchPlate('M-26 -8L4 -11Q21 0 6 11L-24 8L-15 5L-39 2L-22 0L-49 -5L-13 -4Z','#ffad36');
    watchPlate('M-9 -10L5 -10Q19 0 5 10L-10 7L-23 2L-6 2L-31 -4L-3 -5Z','#fff3aa');
    for (var i=0;i<13;i++) {
      var a=(t*(1.8+i%4*.33)+i*.645)%1;
      var y=(i%2?1:-1)*(6+i%7+a*7)+Math.sin(t*9+i*3)*1.8;
      ctx.fillStyle=a<.5?'#ffe694':'#ff7032';
      ctx.fillRect(-5-74*a,y,1+(1-a)*(i%5+2),1.3-a);
    }
    ctx.restore();
  }

  function watchDrawFoe(e,time) {
    var type=e.kind==='roach'?0:e.kind==='brute'?2:1;
    var phase=(e.stride||0)*(type===2?.28:.44)+(e.id%9)*.71;
    var t=time+(e.id%13)*.47;
    var step=Math.min(1,(Math.abs(e.vx)+Math.abs(e.vy))*.027);
    var fold=e.sky?1:0;
    var emerge=!fold&&e.spawn>0?Math.min(1,e.spawn/.9):0;
    var wind=e.wind>0?Math.max(0,1-e.wind/.55):0;
    var open=Math.max(wind,.08*(1+Math.sin(t*4)));
    var impact=Math.min(1,(e.hit||0)/.14), flash=impact>.42;
    var broken=e.hp*2<=e.maxHp;
    var ang=Number.isFinite(e.angle)?e.angle:(e.dir<0?Math.PI:0);
    if (ang===0 && e.dir<0) ang=Math.PI;
    var facing=Math.cos(ang);
    ctx.save();ctx.translate(e.x,e.y);
    if(e.nymph)ctx.scale(WATCH_NYMPH_SCALE,WATCH_NYMPH_SCALE);
    ctx.lineJoin='round';ctx.lineCap='round';
    if (e.sky) watchFoeEntry(t,e.vx,e.vy,type===2);
    ctx.rotate(ang);
    if (facing<-.001 || (Math.abs(facing)<=.001 && e.dir<0)) ctx.scale(1,-1);
    if (!fold && Math.abs(e.vy)<135) {
      var legEnd=type===0?11:type===1?12:14.5;
      ctx.fillStyle='rgba(10,5,16,.42)';
      ctx.beginPath();ctx.ellipse(0,legEnd,11+2*type,2.55,0,0,Math.PI*2);ctx.fill();
    }
    if (emerge) {
      var a = Math.max(0,1-emerge);
      // The gravel lifts and the eyes show first. No bright flash on spawn.
      ctx.fillStyle='rgba(16,7,18,.83)';
      ctx.beginPath();ctx.ellipse(-1,1,10+3*a,2.8+4.5*a,-.18,0,Math.PI*2);ctx.fill();
      for (var i=0;i<9;i++) {
        var f=(a*2+i*.65)%1;
        ctx.fillStyle=i%3?'#b4744a':'#ffc272';
        ctx.fillRect((i%2?1:-1)*(5+f*10),1-5*Math.sin(f*Math.PI)+i%4,2.4-f*2,2-f*1.6);
      }
      var rise=Math.min(1,.21+a*1.04);
      ctx.translate(-5*emerge,emerge);ctx.scale(.65+.35*rise,rise);
    }
    if(e.nymph){
      watchNymph(t,phase,step,wind,impact,broken);
      ctx.restore();
      return;
    }
    ctx.translate(0,fold ? 0 : (type===0?2.45:type===1?1.5:2)+wind*.45);
    var tuck=Math.max(fold,emerge*.5);
    watchFoeLegs(false,phase,step,wind,tuck,type,flash);
    ctx.save();
    ctx.translate(-wind*1.5-impact*1.55,Math.sin(t*4.3)*.25-Math.cos(phase*2)*step*.48);
    ctx.scale(1-impact*.13-wind*.065,1+impact*.13-wind*.06);
    ctx.rotate(-.18*wind+Math.sin(phase)*step*.032);
    if (type===0) watchRoachShell(open,flash,broken);
    else if (type===1) watchSkitterShell(open,flash,broken);
    else watchBruteShell(open,flash,broken);
    if (wind>0) {
      // Amber rings in the wing case open into hot seams before a bite.
      ctx.save();ctx.globalAlpha*=Math.min(1,wind*1.7);
      var span=3+6*wind;
      ctx.fillStyle='rgba(255,91,31,.24)';
      ctx.beginPath();ctx.ellipse(4,.2,span+1,span*.72,0,0,Math.PI*2);ctx.fill();
      ctx.fillStyle='#ffde77';
      for (var s=0;s<3;s++) {
        var dx=3.8-3*s, dy=1.8-.6*s;
        ctx.beginPath();ctx.moveTo(dx,dy);ctx.lineTo(dx+1.6,dy-1.3);
        ctx.lineTo(dx-1,dy+3*wind);ctx.fill();
      }
      ctx.restore();
    }
    watchFoeFace(type,t,open,flash,fold);
    ctx.restore();
    watchFoeLegs(true,phase,step,wind,tuck,type,flash);
    if (wind>.24) {
      ctx.save();ctx.globalAlpha*=Math.min(1,(wind-.24)*1.6);
      ctx.translate((type===0?8:11)-wind,wind);
      // The jaws mark the attacking side even when partially behind a drill.
      for (var n=-1;n<=1;n+=2) {
        ctx.beginPath();ctx.moveTo(1.2,2*n);ctx.lineTo(8.5*wind+2,6*n);
        ctx.lineTo(3.8*wind+1,2.4*n);ctx.closePath();
        ctx.fillStyle='#ff8838';ctx.fill();
      }
      ctx.restore();
    }
    ctx.restore();
  }
