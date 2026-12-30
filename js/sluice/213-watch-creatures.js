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

  // Roaches run almost flush to the rock. A low shield hides the
  // head. The long feelers probe ahead independently even at a standstill.
  function watchRoach(t, phase, step, wind, impact, broken, curl, feel) {
    curl=curl||0;feel=feel||0;
    var edge='#140f11', flash=impact>.42;
    ctx.save();
    ctx.translate(1.5*wind-1.6*impact,5.1+Math.cos(phase*2)*step*.22);
    for(var side=-1;side<=1;side+=2){
      // Three pairs of short, swept legs. The hind pair trails the abdomen.
      for(var i=0;i<3;i++){
        var stroke=phase+((i===1)===(side===1)?Math.PI:0);
        var x=-6+i*5, foot=x-7+i*4+Math.sin(stroke)*step*2.4;
        var y=(side===1?5.7:4.4)-Math.max(0,Math.cos(stroke))*step*1.7;
        foot+=(x-3-foot)*curl;
        y-=curl*(i===1?6:4);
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
      tip-=curl*(9+a*4)+feel*(14-a*3);lift-=curl*(10-a*4)+feel*(10-a*3);
      ctx.beginPath();ctx.moveTo(10,1);
      ctx.bezierCurveTo(15+curl*6,-2-a*3,tip-7+curl*8+feel*9,lift-3+feel*7,tip,lift);
      ctx.lineWidth=1.9;ctx.strokeStyle=edge;ctx.stroke();
      ctx.lineWidth=1;ctx.strokeStyle=wind>.35?'#ffc073':'#b38762';ctx.stroke();
    }
    // The wing covers are fuller across the back. Keep the tips of
    // the feet and feelers in place as the shell rises.
    ctx.translate(0,-.5);
    ctx.scale(1,1.17);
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

  // The bow shock always points against the actual fall, independent of
  // which way the occupant turns. Taper the flame into separate hot scraps.
  function watchFoeEntry(t, vx, vy) {
    ctx.save();ctx.rotate(Math.atan2(vy,vx));
    var size=.95+.045*Math.sin(t*29);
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

  function watchEaseIn(a,b,t) {
    var u=Math.min(1,Math.max(0,(t-a)/(b-a)));
    return u*u*(3-2*u);
  }

  // Work from the lip of the actual tile. Local +X follows the tunnel, and
  // +Y is buried. Rotate the whole performance for walls and overhangs.
  function watchDrawBurrow(s,t,e,time) {
    if(!getTileObj(s.r,s.c))return;
    var pal=watchEarthPalette(s),quiet=combatReduceMotion;
    var stir=watchEaseIn(.02,.24,t),split=watchEaseIn(.25,.73,t);
    var shove=watchEaseIn(.68,.91,t),pull=watchEaseIn(.96,1.26,t);
    var land=watchEaseIn(1.24,1.47,t),clear=watchEaseIn(1.43,WATCH_EMERGE,t);
    var fade=1-watchEaseIn(1.64,2.4,t);
    var heave=(quiet?0:1)*(1-clear);
    var tremor=heave*(Math.sin(37*t)+.6*Math.sin(71*t))*stir;
    var gap=(.08*stir+.58*split+.34*shove)*(1-.76*land)*fade;
    var mound=(.42*stir+.46*split+.36*shove-.83*pull)*fade;
    ctx.save();
    ctx.transform(s.tx,s.ty,-s.nx,-s.ny,s.x,s.y);
    ctx.lineJoin=ctx.lineCap='round';
    ctx.globalAlpha*=fade;
    // A hairline fault spreads under the surface before it opens.
    ctx.save();
    ctx.scale(.015+.985*stir,stir+.01);
    ctx.globalAlpha*=.85*(1-.4*land);
    watchPlate('M-13 1L-8 2L-6 1L-3 3L2 .5L6 2L11 1L14 3M-6 1L-7 4L-5 6M6 2L8 4L7 7',null,pal.bot,.85);
    ctx.restore();
    ctx.save();
    ctx.scale(gap+.001,gap+.001);
    watchPlate('M-13 1L-9 -1L-4 -2L1 -1L6 -2L13 0L10 3L4 5L-6 4L-11 3Z','#190f0e',pal.bot,1.1);
    watchPlate('M-9 2L-4 3L2 3.5L9 2L6 4L-4 4Z',pal.mid);
    ctx.restore();
    // Two shoulders of earth prise apart. Keep their colour continuous with
    // the active stratum, including cold and deep rock.
    for(var j=-1;j<=1;j+=2) {
      ctx.save();
      ctx.translate(j*(3.2+5*gap+.13*tremor),1.3);
      ctx.scale(j*(.01+stir),.02+mound*(j===1?.78:1));
      ctx.rotate(.23*gap);
      watchPlate('M-5 0L-5 -3L-1 -6L3 -4L6 -3L8 0L3 2L-3 1Z',pal.mid,pal.bot,.7);
      watchPlate('M-5 -3L-1 -6L3 -4L6 -3L2 -3L-1 -4Z',pal.top);
      watchPlate('M-5 -2L-2 -3L-1 0L-4 1Z',pal.bot);
      ctx.restore();
    }
    if(e&&t>.19) {
      // The head rises first. The forelegs catch the rim, then the rear
      // pair kicks the abdomen free. Clip at the soil instead of scaling up.
      var probe=watchEaseIn(.17,.46,t),duck=watchEaseIn(.44,.57,t);
      var find=watchEaseIn(.54,.74,t);
      var lift=watchEaseIn(1.02,1.35,t);
      var up=20-11.5*probe+3*duck-4.9*find-7*shove-8.62*pull;
      var v=up+heave*(.23*tremor-2*lift+2.65*land);
      v+=(-watchFoeRadius()-v)*clear;
      var u=-6+2*probe-1.4*duck+1.4*shove+4*pull+.17*tremor;
      var pitch=-.64-.14*find+.18*shove+.36*pull+.29*land;
      var scrabble=shove*(1-clear);
      ctx.save();
      ctx.beginPath();ctx.moveTo(-44,-48);ctx.lineTo(44,-48);
      ctx.lineTo(44,0);ctx.lineTo(10,0);ctx.lineTo(4,1.6*gap);ctx.lineTo(-9,0);ctx.lineTo(-44,0);
      ctx.closePath();ctx.clip();
      ctx.translate(u*(1-clear),v);
      ctx.rotate((pitch+.032*tremor)*(1-clear));
      ctx.scale(WATCH_ROACH_SCALE,WATCH_ROACH_SCALE);
      watchRoach(time+(e.id%13)*.47+1.6*scrabble,t*32,quiet?0:scrabble,0,0,e.hp*2<=e.maxHp);
      ctx.restore();
    }
    // A few crumbs overlap the nearer feet and settle back into the cut.
    for(var i=0;i<7;i++){
      var side=i<3?-1:1, n=tileHash01(s.r,s.c,371+i);
      var rise=mound*(.7+.6*n);
      if(rise<.02)continue;
      ctx.save();
      ctx.translate((i-3)*3.1+side*(gap*3+n)+tremor*.16,1.1-rise*(.6+n));
      ctx.rotate(n-.45+side*gap*.5);ctx.scale(rise,rise);
      watchPlate('M-2.4 1L-2 -1L.3 -2L2.6 -.2L1.7 1.4L-.3 1.7Z',pal.mid,pal.bot,.6);
      watchPlate('M-2 -1L.3 -2L2.6 -.2L.2 -1Z',pal.top);
      ctx.restore();
    }
    ctx.restore();
  }

  function watchDrawFoe(e,time) {
    if(e.site&&e.spawn>0){watchDrawBurrow(e.site,WATCH_EMERGE-e.spawn,e,time);return;}
    var phase=(e.stride||0)*.44+(e.id%9)*.71;
    var t=time+(e.id%13)*.47;
    var step=Math.min(1,(Math.abs(e.vx)+Math.abs(e.vy))*.027);
    var fold=e.sky?1:0;
    var wind=e.wind>0?Math.max(0,1-e.wind/.55):0;
    var impact=Math.min(1,(e.hit||0)/.14);
    var broken=e.hp*2<=e.maxHp;
    var ang=Number.isFinite(e.angle)?e.angle:(e.dir<0?Math.PI:0);
    if (!e.clinging && ang===0 && e.dir<0) ang=Math.PI;
    var facing=Math.cos(ang);
    ctx.save();ctx.translate(e.x,e.y);
    if(e.clinging&&e.toeOffset)ctx.translate(e.nx*e.toeOffset,e.ny*e.toeOffset);
    ctx.scale(WATCH_ROACH_SCALE,WATCH_ROACH_SCALE);
    ctx.lineJoin='round';ctx.lineCap='round';
    if (e.sky) watchFoeEntry(t,e.vx,e.vy);
    ctx.rotate(ang);
    if (e.clinging) ctx.scale(1,e.dir);
    else if (facing<-.001 || (Math.abs(facing)<=.001 && e.dir<0)) ctx.scale(1,-1);
    if (!fold && e.clinging) {
      ctx.fillStyle='rgba(10,5,16,.42)';
      ctx.beginPath();ctx.ellipse(0,11,11,2.55,0,0,Math.PI*2);ctx.fill();
    }
    // The antennae reach the next wall first. Sweep up the rock, then
    // unbend as the hind legs finish turning onto the new surface.
    var feel=0;
    if(e.clinging&&e.rim){
      var u=e.dir*watchAlong(e.rim,e.x,e.y);
      if(watchTurn(e.rim,e.dir)<0)feel=watchEaseIn(-8,5,u);
      if(u<0&&watchTurn(e.rim,-e.dir)<0)feel=Math.max(feel,watchEaseIn(0,6.9,-u));
    }
    watchRoach(t,phase,e.clinging===false?0:step,wind,impact,broken,0,feel);
    if(e.wet>.08){
      ctx.save();ctx.translate(1.5*wind-1.6*impact,5.1-wind*1.25);
      ctx.rotate(-.11*wind+.06*impact);
      ctx.globalAlpha*=e.wet;
      watchPlate('M-13 .5Q-9 -6 2 -5L1 -3Q-6 -3 -13 .5Z','#90cbd2');
      watchPlate('M-11 -1L-7 -3.5M-5 -4L.2 -4.8M3 -4.8Q7 -5 9 -1',null,'#f8ffff',1.55);
      watchPlate('M-11 .9L-4 .5M10 -.2L10.5 1.4',null,'#ffd387',1.25);
      if(e.submerged){
        var air=Math.max(0,1-e.soak/3.2);
        ctx.translate(-3,-5);ctx.scale(air+.01,.65*air+.01);
        watchPlate('M-4 0Q-2 -4 2 -3Q5 -3 5 0Z','#afdfe7','#fff',1);
      }
      ctx.restore();
    }
    ctx.restore();
  }
